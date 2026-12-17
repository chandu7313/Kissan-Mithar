import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The tokens that keep a farmer logged in: a short-lived access token (sent with every
/// request) and a refresh token that renews it.
@immutable
class SessionTokens {
  final String accessToken;

  /// Null only when a server without app sessions answered the login.
  final String? refreshToken;

  /// When the access token runs out, by this phone's clock (from the server's `expiresIn`,
  /// so a phone set to the wrong date still renews on time).
  final DateTime? accessExpiresAt;

  const SessionTokens({required this.accessToken, this.refreshToken, this.accessExpiresAt});

  /// From a login or refresh reply: `{token, refreshToken, expiresIn}`.
  static SessionTokens? fromServer(Object? data, {DateTime? now}) {
    if (data is! Map) return null;
    final token = data['token'];
    if (token is! String || token.isEmpty) return null;
    final refresh = data['refreshToken'];
    final expiresIn = data['expiresIn'];
    return SessionTokens(
      accessToken: token,
      refreshToken: refresh is String && refresh.isNotEmpty ? refresh : null,
      accessExpiresAt: expiresIn is num
          ? (now ?? DateTime.now()).add(Duration(seconds: expiresIn.toInt()))
          : null,
    );
  }

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        if (refreshToken != null) 'refreshToken': refreshToken,
        if (accessExpiresAt != null) 'accessExpiresAt': accessExpiresAt!.toIso8601String(),
      };

  static SessionTokens? fromJson(Object? json) {
    if (json is! Map) return null;
    final access = json['accessToken'];
    if (access is! String || access.isEmpty) return null;
    final refresh = json['refreshToken'];
    final expires = json['accessExpiresAt'];
    return SessionTokens(
      accessToken: access,
      refreshToken: refresh is String && refresh.isNotEmpty ? refresh : null,
      accessExpiresAt: expires is String ? DateTime.tryParse(expires) : null,
    );
  }
}

/// Where the session is kept between app launches.
abstract class SessionStore {
  Future<SessionTokens?> read();
  Future<void> write(SessionTokens tokens);
  Future<void> clear();
}

/// Android Keystore / iOS Keychain (encrypted browser storage on web).
class SecureSessionStore implements SessionStore {
  static const _key = 'km_session_v1';
  final FlutterSecureStorage _storage;

  SecureSessionStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  @override
  Future<SessionTokens?> read() async {
    try {
      final raw = await _storage.read(key: _key);
      if (raw == null) return null;
      return SessionTokens.fromJson(jsonDecode(raw));
    } catch (e) {
      // Unreadable (e.g. the device key changed): start over with a fresh login.
      debugPrint('[SessionStore] Stored session unreadable, clearing: $e');
      await clear();
      return null;
    }
  }

  @override
  Future<void> write(SessionTokens tokens) =>
      _storage.write(key: _key, value: jsonEncode(tokens.toJson()));

  @override
  Future<void> clear() async {
    try {
      await _storage.delete(key: _key);
    } catch (e) {
      debugPrint('[SessionStore] Could not clear the stored session: $e');
    }
  }
}

/// For tests.
class MemorySessionStore implements SessionStore {
  SessionTokens? tokens;
  MemorySessionStore([this.tokens]);

  @override
  Future<SessionTokens?> read() async => tokens;

  @override
  Future<void> write(SessionTokens tokens) async => this.tokens = tokens;

  @override
  Future<void> clear() async => tokens = null;
}
