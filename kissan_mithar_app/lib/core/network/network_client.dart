import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import '../constants/app_constants.dart';
import '../error/error_handler.dart';
import '../error/failures.dart';
import '../session/session_manager.dart';
import '../session/session_store.dart';
import 'connection_status.dart';

class NetworkClient {
  static NetworkClient? _instance;

  final Dio _dio;

  /// The farmer's login on this phone: adds the access token to requests and renews it.
  late final SessionManager session;

  // Retry configuration
  static const int _maxRetries = 3;
  static const Duration _initialRetryDelay = Duration(milliseconds: 500);

  /// Marks a request already re-sent after renewing the session (so it is re-sent only once).
  static const _renewedKey = 'sessionRenewed';

  factory NetworkClient({Dio? dio, SessionStore? sessionStore}) {
    _instance ??= NetworkClient._internal(dio: dio, sessionStore: sessionStore);
    return _instance!;
  }

  NetworkClient._internal({Dio? dio, SessionStore? sessionStore})
      : _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: AppConstants.baseUrl,
                connectTimeout: const Duration(milliseconds: AppConstants.connectTimeoutMs),
                receiveTimeout: const Duration(milliseconds: AppConstants.receiveTimeoutMs),
                sendTimeout: const Duration(milliseconds: AppConstants.sendTimeoutMs),
                headers: {
                  'Content-Type': 'application/json',
                  'Accept': 'application/json',
                },
              ),
            ) {
    session = SessionManager(
      store: sessionStore ?? SecureSessionStore(),
      // Renewals go out without the access token and never trigger another renewal.
      refreshDio: Dio(
        BaseOptions(
          baseUrl: _dio.options.baseUrl,
          connectTimeout: _dio.options.connectTimeout,
          receiveTimeout: _dio.options.receiveTimeout,
          sendTimeout: _dio.options.sendTimeout,
          headers: const {'Content-Type': 'application/json', 'Accept': 'application/json'},
        ),
      )..httpClientAdapter = _dio.httpClientAdapter,
    );
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          if (session.shouldRenewSoon) await session.refresh();
          final token = session.accessToken;
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          } else {
            options.headers.remove('Authorization');
          }
          return handler.next(options);
        },
        onResponse: (response, handler) {
          ConnectionMonitor.requestSucceeded();
          return handler.next(response);
        },
        onError: (DioException error, handler) async {
          if (error.response != null) {
            ConnectionMonitor.requestSucceeded();
          } else if (error.type == DioExceptionType.connectionError ||
              error.type == DioExceptionType.connectionTimeout) {
            ConnectionMonitor.connectionFailed();
          }
          if (error.response?.statusCode == 401 && await _renewFor(error.requestOptions)) {
            final options = error.requestOptions..extra[_renewedKey] = true;
            try {
              return handler.resolve(await _dio.fetch<dynamic>(options));
            } on DioException catch (retryError) {
              return handler.next(retryError);
            }
          }
          return handler.next(error);
        },
      ),
    );
  }

  /// After a 401: renew the session once (shared by every request that failed together).
  /// True when the request should be sent again with the new access token.
  Future<bool> _renewFor(RequestOptions options) async {
    if (options.extra[_renewedKey] == true) return false;
    final sent = options.headers['Authorization'];
    final current = session.accessToken;
    if (sent is! String || current == null) return false; // no token was sent: renewing cannot help
    if (sent != 'Bearer $current') return true; // another request already renewed it
    if (session.refreshToken == null) {
      // A session that cannot be renewed is over once its token is refused.
      debugPrint('[NetworkClient] Access token refused and no refresh token — logging out');
      await session.end(SessionEndReason.serverEnded);
      return false;
    }
    return session.refresh();
  }

  /// Returns true if the farmer is logged in on this phone
  bool get hasToken => session.hasSession;

  /// Returns the current access token
  String? get authToken => session.accessToken;

  /// Put `{NetworkClient.noRetry: true}` in a request's `Options.extra` to fail at once.
  static const noRetry = 'noRetry';

  /// Determines if a request should be retried based on the error
  bool _shouldRetry(DioException error) {
    // A caller with its own fallback (KM 360's voice -> the phone's voice) asks for no retries.
    if (error.requestOptions.extra[noRetry] == true) return false;
    // Retry on connection timeout, receive timeout, or connection errors
    if (error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.sendTimeout ||
        error.type == DioExceptionType.connectionError) {
      return true;
    }
    // Retry on server errors (5xx) but not client errors (4xx)
    final statusCode = error.response?.statusCode;
    if (statusCode != null && statusCode >= 500 && statusCode < 600) {
      return true;
    }
    return false;
  }

  /// Executes a request with exponential backoff retry logic
  Future<Response<T>> _executeWithRetry<T>(
    Future<Response<T>> Function() requestFn,
  ) async {
    DioException? lastError;

    for (int attempt = 0; attempt <= _maxRetries; attempt++) {
      try {
        return await requestFn();
      } on DioException catch (e) {
        lastError = e;
        if (attempt < _maxRetries && _shouldRetry(e)) {
          final delay = _initialRetryDelay * (1 << attempt); // Exponential backoff
          debugPrint('[NetworkClient] Retry ${attempt + 1}/$_maxRetries after ${delay.inMilliseconds}ms');
          await Future.delayed(delay);
        } else {
          throw ErrorHandler.handleDioError(e);
        }
      } catch (e) {
        throw ServerFailure(e.toString());
      }
    }

    throw ErrorHandler.handleDioError(lastError!);
  }

  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return _executeWithRetry(() => _dio.get<T>(
      path,
      queryParameters: queryParameters,
      options: options,
      cancelToken: cancelToken,
    ));
  }

  Future<Response<T>> post<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return _executeWithRetry(() => _dio.post<T>(
      path,
      data: data,
      queryParameters: queryParameters,
      options: options,
      cancelToken: cancelToken,
    ));
  }

  Future<Response<T>> put<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return _executeWithRetry(() => _dio.put<T>(
      path,
      data: data,
      queryParameters: queryParameters,
      options: options,
      cancelToken: cancelToken,
    ));
  }

  Future<Response<T>> patch<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return _executeWithRetry(() => _dio.patch<T>(
      path,
      data: data,
      queryParameters: queryParameters,
      options: options,
      cancelToken: cancelToken,
    ));
  }

  Future<Response<T>> delete<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return _executeWithRetry(() => _dio.delete<T>(
      path,
      data: data,
      queryParameters: queryParameters,
      options: options,
      cancelToken: cancelToken,
    ));
  }
}
