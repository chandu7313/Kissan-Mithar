import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/error/failures.dart';
import '../../../core/localization/app_language.dart';
import '../../../core/network/network_client.dart';
import '../../../core/session/auth_status.dart';
import '../../../core/voice/greeting_voice.dart';
import '../../../core/session/session_manager.dart';
import '../../notifications/services/notification_service.dart';
import '../services/auth_service.dart';

class AuthState {
  final bool isAuthenticated;
  final bool isLoading;
  final String? userId;
  final String? phoneNumber;
  final String? userName;
  final String? photoUrl;
  final String? role;
  final String? token;
  final String? languageCode;
  final String? errorMessage;

  const AuthState({
    this.isAuthenticated = false,
    this.isLoading = false,
    this.userId,
    this.phoneNumber,
    this.userName,
    this.photoUrl,
    this.role,
    this.token,
    this.languageCode = 'en',
    this.errorMessage,
  });

  AuthState copyWith({
    bool? isAuthenticated,
    bool? isLoading,
    String? userId,
    String? phoneNumber,
    String? userName,
    String? photoUrl,
    String? role,
    String? token,
    String? languageCode,
    String? errorMessage,
  }) {
    return AuthState(
      isAuthenticated: isAuthenticated ?? this.isAuthenticated,
      isLoading: isLoading ?? this.isLoading,
      userId: userId ?? this.userId,
      phoneNumber: phoneNumber ?? this.phoneNumber,
      userName: userName ?? this.userName,
      photoUrl: photoUrl ?? this.photoUrl,
      role: role ?? this.role,
      token: token ?? this.token,
      languageCode: languageCode ?? this.languageCode,
      errorMessage: errorMessage,
    );
  }
}

/// Why sending or checking a login code did not work — each has its own message on screen.
enum LoginProblem {
  offline,
  phoneInvalid,
  smsFailed,
  waitBeforeResend,
  codeWrong,
  codeExpired,
  codeLocked,
  tooManyTries,
  unknown,
}

class LoginOutcome {
  final LoginProblem? problem;

  /// After a wrong code: how many tries are left.
  final int? attemptsLeft;

  /// When a new code can be asked for (after sending, or when asked too soon).
  final int? waitSeconds;

  const LoginOutcome.success({this.waitSeconds})
      : problem = null,
        attemptsLeft = null;

  const LoginOutcome.failed(LoginProblem this.problem, {this.attemptsLeft, this.waitSeconds});

  bool get ok => problem == null;

  factory LoginOutcome.fromError(Object error) {
    if (error is NetworkFailure) return const LoginOutcome.failed(LoginProblem.offline);
    if (error is! Failure) return const LoginOutcome.failed(LoginProblem.unknown);
    final details = error.details ?? const {};
    int? number(String key) => details[key] is num ? (details[key] as num).toInt() : null;
    switch (error.code) {
      case 'PHONE_INVALID':
        return const LoginOutcome.failed(LoginProblem.phoneInvalid);
      case 'SMS_FAILED':
        return const LoginOutcome.failed(LoginProblem.smsFailed);
      case 'OTP_COOLDOWN':
        return LoginOutcome.failed(LoginProblem.waitBeforeResend, waitSeconds: number('retryAfterSeconds'));
      case 'OTP_INVALID':
        return LoginOutcome.failed(LoginProblem.codeWrong, attemptsLeft: number('attemptsLeft'));
      case 'OTP_EXPIRED':
        return const LoginOutcome.failed(LoginProblem.codeExpired);
      case 'OTP_LOCKED':
        return const LoginOutcome.failed(LoginProblem.codeLocked);
    }
    if (error.statusCode == 429) return const LoginOutcome.failed(LoginProblem.tooManyTries);
    return const LoginOutcome.failed(LoginProblem.unknown);
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  static const String _prefUserIdKey = 'kissan_auth_user_id';
  static const String _prefPhoneKey = 'kissan_auth_phone';
  static const String _prefNameKey = 'kissan_auth_name';
  static const String _prefPhotoKey = 'kissan_auth_photo';
  static const String _prefRoleKey = 'kissan_auth_role';
  static const String _prefLanguageKey = 'kissan_auth_language';
  /// The first-run step still to do ('NAME'), kept so the app resumes there even offline.
  static const String _prefOnboardingKey = 'kissan_onboarding_next';
  /// Written by app builds that logged everyone in as a demo farmer; no longer used.
  static const String _legacyLoggedOutKey = 'kissan_auth_logged_out';

  final AuthService _authService;
  final NetworkClient _networkClient;
  StreamSubscription<SessionEndReason>? _sessionEnded;

  AuthNotifier({
    AuthService? authService,
    NetworkClient? networkClient,
  })  : _authService = authService ?? AuthService(networkClient: networkClient),
        _networkClient = networkClient ?? NetworkClient(),
        super(const AuthState()) {
    _sessionEnded = _networkClient.session.ended.listen((reason) {
      // The server ended the session (logged out elsewhere, or unused for a year).
      if (reason == SessionEndReason.serverEnded) _forgetUser();
    });
    _restore();
  }

  SessionManager get _session => _networkClient.session;

  /// Reads the saved login (on the phone only, so the splash never waits for the network).
  Future<void> _restore() async {
    state = state.copyWith(isLoading: true);
    try {
      await _session.restore();
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_legacyLoggedOutKey);
      languageChosen.value = (prefs.getString(_prefLanguageKey) ?? '').isNotEmpty;
      if (!_session.hasSession) {
        await _clearCachedUser(prefs);
        state = state.copyWith(isAuthenticated: false, isLoading: false);
        authStatus.value = AuthStatus.signedOut;
        return;
      }

      final name = prefs.getString(_prefNameKey);
      final phone = prefs.getString(_prefPhoneKey);
      final photo = prefs.getString(_prefPhotoKey);
      final role = prefs.getString(_prefRoleKey) ?? 'FARMER';
      final languageCode = prefs.getString(_prefLanguageKey) ?? state.languageCode;
      state = state.copyWith(
        isAuthenticated: true,
        isLoading: false,
        userId: prefs.getString(_prefUserIdKey),
        phoneNumber: phone,
        userName: name ?? 'farmer',
        photoUrl: photo,
        role: role,
        languageCode: languageCode,
        token: _session.accessToken,
      );
      final savedStep = prefs.getString(_prefOnboardingKey);
      onboardingStart = onboardingPathFor(savedStep);
      authStatus.value = savedStep == null ? AuthStatus.signedIn : AuthStatus.onboarding;
      debugPrint('[AuthNotifier] Session restored');

      // Fetch the latest profile in the background so staff edits show up.
      unawaited(_syncProfile(prefs, name: name, phone: phone, photo: photo, languageCode: languageCode));
    } catch (e) {
      debugPrint('[AuthNotifier] Restoring the session failed: $e');
      state = state.copyWith(isAuthenticated: false, isLoading: false);
      authStatus.value = AuthStatus.signedOut;
    }
  }

  Future<void> _syncProfile(
    SharedPreferences prefs, {
    String? name,
    String? phone,
    String? photo,
    String? languageCode,
  }) async {
    try {
      final response = await _networkClient.get<dynamic>('/farmers/me');
      final raw = response.data;
      final data = raw is Map<String, dynamic> && raw['data'] is Map<String, dynamic>
          ? raw['data'] as Map<String, dynamic>
          : raw;
      if (data is! Map<String, dynamic> || !mounted || !state.isAuthenticated) return;
      final newName = data['name'] as String? ?? name;
      final newPhoto = (data['photoUrl'] ?? data['photo_url']) as String? ?? photo;
      final newPhone = (data['phoneNumber'] ?? data['phone_number']) as String? ?? phone;
      final newRole = data['role']?.toString() ?? state.role;
      final remoteLang = (data['languageCode'] ?? data['language_code']) as String?;

      await prefs.setString(_prefNameKey, newName ?? 'farmer');
      if (newPhoto != null) await prefs.setString(_prefPhotoKey, newPhoto);
      if (newRole != null) await prefs.setString(_prefRoleKey, newRole);
      if (data.containsKey('onboarding')) {
        final step = onboardingStepOf(data['onboarding']);
        if (step == null) {
          await prefs.remove(_prefOnboardingKey);
          // Finished elsewhere (another phone, or staff filled it in): nothing to resume here.
          if (authStatus.value == AuthStatus.onboarding) authStatus.value = AuthStatus.signedIn;
        } else {
          // Asked at the next app start, never in the middle of what the farmer is doing now.
          await prefs.setString(_prefOnboardingKey, step);
          onboardingStart = onboardingPathFor(step);
        }
      }
      if (mounted && state.isAuthenticated) {
        state = state.copyWith(
          userName: newName ?? 'farmer',
          photoUrl: newPhoto,
          phoneNumber: newPhone,
          role: newRole,
          languageCode: remoteLang ?? languageCode,
        );
      }
    } catch (e) {
      debugPrint('[AuthNotifier] Failed to sync profile after restoring the session: $e');
    }
  }

  void setLanguage(String langCode) {
    state = state.copyWith(languageCode: langCode);
    // Persist language so user is not asked again on next app launch
    SharedPreferences.getInstance().then((prefs) {
      prefs.setString(_prefLanguageKey, langCode);
    });
  }

  /// Asks the server to send a login code by SMS to [phoneNumber] (+91XXXXXXXXXX).
  Future<LoginOutcome> sendOtp(String phoneNumber) async {
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final sent = await _authService.sendPhoneOtp(phoneNumber: phoneNumber);
      state = state.copyWith(isLoading: false);
      return LoginOutcome.success(waitSeconds: sent.resendAfterSeconds);
    } catch (e) {
      debugPrint('[AuthNotifier] Sending the login code failed: $e');
      state = state.copyWith(isLoading: false, errorMessage: 'Failed to send OTP. Please try again.');
      return LoginOutcome.fromError(e);
    }
  }

  Future<void> _persistAuthResult(AuthResult result) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefUserIdKey, result.userId);
    await prefs.setString(_prefPhoneKey, result.phoneNumber);
    await prefs.setString(_prefNameKey, result.name);
    await prefs.setString(_prefRoleKey, result.role);
    await prefs.setString(_prefLanguageKey, state.languageCode ?? 'en');
    languageChosen.value = true;
    if (result.photoUrl != null) {
      await prefs.setString(_prefPhotoKey, result.photoUrl!);
    }
    final step = result.onboardingStep;
    onboardingStart = onboardingPathFor(step);
    if (step == null) {
      await prefs.remove(_prefOnboardingKey);
    } else {
      await prefs.setString(_prefOnboardingKey, step);
    }

    state = state.copyWith(
      isAuthenticated: true,
      isLoading: false,
      userId: result.userId,
      phoneNumber: result.phoneNumber,
      userName: result.name,
      photoUrl: result.photoUrl,
      role: result.role,
      token: result.token,
    );
    authStatus.value = step == null ? AuthStatus.signedIn : AuthStatus.onboarding;

    NotificationService().registerDeviceToken(
      userId: result.userId,
      language: state.languageCode,
    );
  }

  /// Checks the SMS code; on success the farmer stays logged in until they log out.
  Future<LoginOutcome> verifyOtpAndLogin({
    required String phoneNumber,
    required String otp,
    String? name,
  }) async {
    // The language the farmer chose at the start of the app (saved on their account).
    final languageCode = LanguageProvider().currentLanguage.code;
    state = state.copyWith(isLoading: true, errorMessage: null, languageCode: languageCode);
    try {
      final result = await _authService.verifyPhoneOtp(
        phoneNumber: phoneNumber,
        otp: otp,
        name: name,
        languageCode: languageCode,
      );
      await _persistAuthResult(result);
      debugPrint('[AuthNotifier] Login successful');
      return const LoginOutcome.success();
    } catch (e) {
      debugPrint('[AuthNotifier] Login failed: $e');
      state = state.copyWith(isLoading: false, errorMessage: 'Invalid OTP. Please try again.');
      return LoginOutcome.fromError(e);
    }
  }

  /// Logs out on this phone at once, and tells the server in the background.
  Future<void> logout() async {
    final userId = state.userId;
    final refreshToken = _session.refreshToken;
    await _session.end(SessionEndReason.loggedOut);
    // The language stays: logging in again starts at the mobile number, in that language.
    await _forgetUser();
    debugPrint('[AuthNotifier] Logged out');
    unawaited(_authService.logout(userId: userId, refreshToken: refreshToken));
  }

  /// Clears the farmer's details on this phone and shows the start of the app.
  Future<void> _forgetUser() async {
    try {
      await _clearCachedUser(await SharedPreferences.getInstance());
    } catch (_) {}
    if (mounted) state = AuthState(isAuthenticated: false, languageCode: state.languageCode);
    authStatus.value = AuthStatus.signedOut;
  }

  Future<void> _clearCachedUser(SharedPreferences prefs) async {
    await prefs.remove(_prefUserIdKey);
    await prefs.remove(_prefPhoneKey);
    await prefs.remove(_prefNameKey);
    await prefs.remove(_prefPhotoKey);
    await prefs.remove(_prefRoleKey);
    await prefs.remove(_prefOnboardingKey);
    // The farmer's spoken name greeting is personal: it goes with the rest.
    unawaited(GreetingVoice.forgetOnThisPhone());
  }

  /// The farmer confirmed their name (saved on the server): onboarding is done on this phone.
  Future<void> nameConfirmed(String name) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefNameKey, name);
      await prefs.remove(_prefOnboardingKey);
    } catch (_) {}
    if (mounted) state = state.copyWith(userName: name);
    if (authStatus.value == AuthStatus.onboarding) authStatus.value = AuthStatus.signedIn;
  }

  /// The name is saved and another first-run step follows (the village).
  Future<void> continueOnboarding(String step) async {
    onboardingStart = onboardingPathFor(step);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefOnboardingKey, step);
    } catch (_) {}
    authStatus.value = AuthStatus.onboarding;
  }

  /// The farmer confirmed their village (saved on the server).
  Future<void> locationConfirmed(String? nextStep) async {
    if (nextStep != null) return continueOnboarding(nextStep);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_prefOnboardingKey);
    } catch (_) {}
    if (authStatus.value == AuthStatus.onboarding) authStatus.value = AuthStatus.signedIn;
    unawaited(refreshProfile());
  }

  /// Reads the profile again (after the farmer changed it on another screen).
  Future<void> refreshProfile() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await _syncProfile(prefs,
          name: prefs.getString(_prefNameKey), phone: prefs.getString(_prefPhoneKey), photo: prefs.getString(_prefPhotoKey), languageCode: state.languageCode);
    } catch (_) {}
  }

  @override
  void dispose() {
    _sessionEnded?.cancel();
    super.dispose();
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier();
});
