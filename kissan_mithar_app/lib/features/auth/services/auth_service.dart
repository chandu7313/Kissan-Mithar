import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import '../../../core/network/network_client.dart';
import '../../../core/session/session_store.dart';

class AuthResult {
  final String token;
  final String userId;
  final String phoneNumber;
  final String name;
  final String? photoUrl;
  final String role;

  /// The first-run step the farmer still has to do (e.g. 'NAME'), or null when there is none.
  final String? onboardingStep;

  const AuthResult({
    required this.token,
    required this.userId,
    required this.phoneNumber,
    required this.name,
    this.photoUrl,
    required this.role,
    this.onboardingStep,
  });

  factory AuthResult.fromJson(Map<String, dynamic> json) {
    final user = json['user'] as Map<String, dynamic>? ?? {};
    return AuthResult(
      token: json['token'] as String? ?? '',
      userId: user['userId'] as String? ?? '',
      phoneNumber: user['phoneNumber'] as String? ?? '',
      name: user['name'] as String? ?? 'Farmer',
      photoUrl: user['photoUrl'] as String?,
      role: user['role'] as String? ?? 'FARMER',
      onboardingStep: onboardingStepOf(json['onboarding']),
    );
  }
}

/// The next first-run step in the server's onboarding status, or null when it is complete
/// (or the server does not report one, as before this step existed).
String? onboardingStepOf(Object? onboarding) {
  if (onboarding is! Map || onboarding['completed'] == true) return null;
  final step = onboarding['nextStep'];
  return step is String && step.isNotEmpty ? step : null;
}

/// An SMS code is on its way.
class OtpSent {
  /// The farmer may ask for another code after this many seconds.
  final int resendAfterSeconds;

  /// The code works for this many seconds.
  final int expiresInSeconds;

  const OtpSent({this.resendAfterSeconds = 30, this.expiresInSeconds = 300});
}

class AuthService {
  final NetworkClient _networkClient;

  AuthService({NetworkClient? networkClient})
      : _networkClient = networkClient ?? NetworkClient();

  /// Sending a code or checking it must happen once per tap: never retried automatically.
  static Options get _once => Options(extra: {NetworkClient.noRetry: true});

  /// Asks the server to send a login code by SMS. Throws a [Failure] when it cannot.
  Future<OtpSent> sendPhoneOtp({required String phoneNumber}) async {
    final response = await _networkClient.post<dynamic>(
      '/auth/send-phone-otp',
      data: {'phoneNumber': phoneNumber},
      options: _once,
    );
    final body = response.data;
    final data = body is Map ? body['data'] : null;
    debugPrint('[AuthService] Login code sent');
    return OtpSent(
      resendAfterSeconds: _seconds(data, 'resendAfterSeconds', 30),
      expiresInSeconds: _seconds(data, 'expiresInSeconds', 300),
    );
  }

  /// Checks the code. On success the farmer is logged in on this phone until they log out.
  Future<AuthResult> verifyPhoneOtp({
    required String phoneNumber,
    required String otp,
    String? name,
    String? languageCode,
  }) async {
    final response = await _networkClient.post<dynamic>(
      '/auth/verify-phone-otp',
      data: {
        'phoneNumber': phoneNumber,
        'otp': otp,
        if (name != null && name.isNotEmpty) 'name': name,
        if (languageCode != null && languageCode.isNotEmpty) 'languageCode': languageCode,
        'session': true,
        'deviceLabel': _networkClient.session.deviceLabel,
      },
      options: _once,
    );

    final body = response.data;
    final data = body is Map<String, dynamic> && body['success'] == true ? body['data'] : null;
    final tokens = SessionTokens.fromServer(data);
    if (data is! Map<String, dynamic> || tokens == null) {
      throw Exception('Unexpected response format from verify-phone-otp');
    }
    final authResult = AuthResult.fromJson(data);
    await _networkClient.session.start(tokens);
    debugPrint('[AuthService] Login successful: ${authResult.userId}');
    return authResult;
  }

  /// Ends the session on the server (best effort: the phone forgets it either way).
  Future<void> logout({String? userId, String? refreshToken}) async {
    try {
      await _networkClient.post<dynamic>(
        '/auth/logout',
        data: {
          'userId': ?userId,
          'refreshToken': ?refreshToken,
          'role': 'FARMER',
        },
      );
    } catch (e) {
      debugPrint('[AuthService] Logout API call failed (non-blocking): $e');
    }
  }

  static int _seconds(Object? data, String key, int fallback) {
    final value = data is Map ? data[key] : null;
    return value is num && value > 0 ? value.toInt() : fallback;
  }
}
