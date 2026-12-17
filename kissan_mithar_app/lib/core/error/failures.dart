abstract class Failure {
  final String message;
  final int? statusCode;

  /// The server's error code (`error.details.code`), e.g. OTP_INVALID or SMS_FAILED.
  final String? code;

  /// The server's error details, e.g. `{attemptsLeft: 3}`.
  final Map<String, dynamic>? details;

  const Failure(this.message, [this.statusCode, this.code, this.details]);

  @override
  String toString() => 'Failure(message: $message, statusCode: $statusCode, code: $code)';
}

class ServerFailure extends Failure {
  const ServerFailure([
    super.message = 'Server error occurred',
    super.statusCode,
    super.code,
    super.details,
  ]);
}

class NetworkFailure extends Failure {
  const NetworkFailure([super.message = 'No internet connection. Please check your network.']);
}

class AuthFailure extends Failure {
  const AuthFailure([
    super.message = 'Authentication failed. Please login again.',
    super.statusCode,
    super.code,
    super.details,
  ]);
}

class ValidationFailure extends Failure {
  const ValidationFailure([super.message = 'Invalid input provided.']);
}
