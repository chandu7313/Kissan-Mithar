import 'package:dio/dio.dart';
import 'failures.dart';

class ErrorHandler {
  ErrorHandler._();

  static Failure handleDioError(DioException error) {
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return const NetworkFailure('Connection timed out. Please check your signal.');
      case DioExceptionType.connectionError:
        return const NetworkFailure('No internet connection. Please verify mobile data / Wi-Fi.');
      case DioExceptionType.badResponse:
        final statusCode = error.response?.statusCode;
        final body = error.response?.data;
        final details = _details(body);
        final code = details?['code'] is String ? details!['code'] as String : null;
        if (statusCode == 401 || statusCode == 403) {
          return AuthFailure('Session expired. Please log in again.', statusCode, code, details);
        }
        final message = _message(body) ?? 'Server returned error ($statusCode)';
        return ServerFailure(message, statusCode, code, details);
      case DioExceptionType.cancel:
        return const ServerFailure('Request was cancelled.');
      default:
        return const ServerFailure('An unexpected error occurred. Please try again.');
    }
  }

  /// `{success:false, error:{message, details}}` from our services; older shapes use `message`.
  static String? _message(Object? body) {
    if (body is! Map) return null;
    final error = body['error'];
    final message = error is Map ? error['message'] : body['message'];
    return message?.toString();
  }

  static Map<String, dynamic>? _details(Object? body) {
    if (body is! Map) return null;
    final error = body['error'];
    final details = error is Map ? error['details'] : null;
    return details is Map ? Map<String, dynamic>.from(details) : null;
  }

  static String getFarmerFriendlyMessage(Failure failure) {
    return failure.message;
  }
}
