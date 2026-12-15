import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../constants/app_constants.dart';
import '../error/error_handler.dart';
import '../error/failures.dart';
import 'connection_status.dart';

class NetworkClient {
  static const String _tokenKey = 'kissan_auth_token';
  static NetworkClient? _instance;

  final Dio _dio;
  String? _authToken;

  // Retry configuration
  static const int _maxRetries = 3;
  static const Duration _initialRetryDelay = Duration(milliseconds: 500);

  factory NetworkClient({Dio? dio}) {
    _instance ??= NetworkClient._internal(dio: dio);
    return _instance!;
  }

  NetworkClient._internal({Dio? dio})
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
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (_authToken != null && _authToken!.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $_authToken';
          }
          return handler.next(options);
        },
        onResponse: (response, handler) {
          ConnectionMonitor.requestSucceeded();
          return handler.next(response);
        },
        onError: (DioException error, handler) {
          if (error.response != null) {
            ConnectionMonitor.requestSucceeded();
          } else if (error.type == DioExceptionType.connectionError ||
              error.type == DioExceptionType.connectionTimeout) {
            ConnectionMonitor.connectionFailed();
          }
          if (error.response?.statusCode == 401) {
            debugPrint('[NetworkClient] 401 Unauthorized — clearing token');
            clearAuthToken();
          }
          return handler.next(error);
        },
      ),
    );
  }

  /// Loads persisted JWT token from SharedPreferences on app startup
  Future<void> loadPersistedToken() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final token = prefs.getString(_tokenKey);
      if (token != null && token.isNotEmpty) {
        _authToken = token;
        debugPrint('[NetworkClient] Restored persisted auth token');
      }
    } catch (e) {
      debugPrint('[NetworkClient] Failed to load persisted token: $e');
    }
  }

  /// Sets and persists the JWT auth token
  Future<void> setAuthToken(String? token) async {
    _authToken = token;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (token != null && token.isNotEmpty) {
        await prefs.setString(_tokenKey, token);
      } else {
        await prefs.remove(_tokenKey);
      }
    } catch (e) {
      debugPrint('[NetworkClient] Failed to persist token: $e');
    }
  }

  /// Clears the auth token from memory and storage
  Future<void> clearAuthToken() async {
    _authToken = null;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_tokenKey);
    } catch (e) {
      debugPrint('[NetworkClient] Failed to clear token: $e');
    }
  }

  /// Returns true if a token is currently set
  bool get hasToken => _authToken != null && _authToken!.isNotEmpty;

  /// Returns the current auth token
  String? get authToken => _authToken;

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
