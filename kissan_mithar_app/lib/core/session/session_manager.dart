import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'session_store.dart';

enum SessionEndReason {
  /// The farmer logged out on this phone.
  loggedOut,

  /// The server ended the session (logged out elsewhere, unused for a year, or revoked).
  serverEnded,
}

/// Keeps a farmer logged in until they log out.
///
/// The access token is short-lived; it is renewed with the refresh token before it runs out,
/// or when a request comes back 401. Many requests failing together share one renewal.
/// The farmer is logged out only when the server says the session is over — never because
/// the network failed.
class SessionManager {
  SessionManager({
    required SessionStore store,
    required Dio refreshDio,
    String? deviceLabel,
  })  : _store = store,
        _refreshDio = refreshDio,
        _deviceLabel = deviceLabel ?? defaultDeviceLabel();

  /// Plain-storage token kept by app builds before sessions (often a shared demo account).
  static const legacyTokenKey = 'kissan_auth_token';
  static const _installMarkerKey = 'km_installed_v1';

  /// Renew this long before the access token runs out.
  static const renewBefore = Duration(minutes: 2);

  /// After a failed renewal, wait this long before trying again ahead of time.
  static const retryPause = Duration(seconds: 30);

  /// Refresh replies that mean "this session is over" — any other failure keeps the farmer logged in.
  static const _sessionOverStatus = {400, 401, 403};

  final SessionStore _store;
  final Dio _refreshDio;
  final String _deviceLabel;

  SessionTokens? _tokens;
  int _generation = 0;
  Future<bool>? _refreshing;
  DateTime? _lastFailedRefresh;
  final _ended = StreamController<SessionEndReason>.broadcast();

  String? get accessToken => _tokens?.accessToken;
  String? get refreshToken => _tokens?.refreshToken;
  bool get hasSession => _tokens != null;
  String get deviceLabel => _deviceLabel;

  /// Fires when the session ends (logout here, or ended by the server).
  Stream<SessionEndReason> get ended => _ended.stream;

  static String defaultDeviceLabel() => kIsWeb ? 'web' : '${defaultTargetPlatform.name} app';

  /// Reads the saved session. Local only, so the splash screen never waits for the network.
  Future<void> restore() async {
    final generation = _generation;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.containsKey(legacyTokenKey)) await prefs.remove(legacyTokenKey);
      // iOS keeps the Keychain after the app is deleted; a new install must not reuse it.
      if (prefs.getBool(_installMarkerKey) != true) {
        await _store.clear();
        await prefs.setBool(_installMarkerKey, true);
      }
    } catch (e) {
      debugPrint('[Session] Could not check install state: $e');
    }
    final tokens = await _store.read();
    if (generation == _generation) _tokens = tokens; // a login during restore wins
  }

  /// After a successful login.
  Future<void> start(SessionTokens tokens) async {
    _generation++;
    _tokens = tokens;
    _lastFailedRefresh = null;
    await _store.write(tokens);
  }

  /// Forgets the session on this phone. (Telling the server is the caller's job.)
  Future<void> end(SessionEndReason reason) async {
    final hadSession = _tokens != null;
    _generation++;
    _tokens = null;
    _refreshing = null;
    await _store.clear();
    if (hadSession) _ended.add(reason);
  }

  /// True when the access token is about to run out and a renewal is worth trying first.
  bool get shouldRenewSoon {
    final tokens = _tokens;
    final expiresAt = tokens?.accessExpiresAt;
    if (tokens?.refreshToken == null || expiresAt == null) return false;
    final failed = _lastFailedRefresh;
    if (failed != null && DateTime.now().difference(failed) < retryPause) return false;
    return expiresAt.difference(DateTime.now()) < renewBefore;
  }

  /// Renews the access token. Returns true when a new one is ready.
  Future<bool> refresh() {
    if (_tokens?.refreshToken == null) return Future.value(false);
    final inFlight = _refreshing;
    if (inFlight != null) return inFlight;
    late final Future<bool> attempt;
    attempt = _refresh().whenComplete(() {
      if (identical(_refreshing, attempt)) _refreshing = null;
    });
    _refreshing = attempt;
    return attempt;
  }

  Future<bool> _refresh() async {
    final generation = _generation;
    final refreshToken = _tokens?.refreshToken;
    if (refreshToken == null) return false;
    try {
      final response = await _refreshDio.post<dynamic>(
        '/auth/refresh',
        data: {'refreshToken': refreshToken, 'deviceLabel': _deviceLabel},
      );
      final body = response.data;
      final next = SessionTokens.fromServer(body is Map ? body['data'] : null);
      if (next == null || next.refreshToken == null) {
        _lastFailedRefresh = DateTime.now();
        return false;
      }
      if (generation != _generation) return _tokens != null;
      // Saved before use: if the app is closed now, the server issues a new one on the next try.
      await _store.write(next);
      if (generation != _generation) return _keepLatest();
      _tokens = next;
      _lastFailedRefresh = null;
      return true;
    } on DioException catch (e) {
      if (generation != _generation) return _tokens != null;
      final status = e.response?.statusCode;
      final code = errorCodeOf(e.response?.data);
      if (status != null && _sessionOverStatus.contains(status) && code != 'REFRESH_STALE') {
        debugPrint('[Session] The server ended this session ($status ${code ?? ''})');
        await end(SessionEndReason.serverEnded);
        return false;
      }
      // REFRESH_STALE, too many requests, server or network trouble: stay logged in.
      _lastFailedRefresh = DateTime.now();
      return false;
    } catch (e) {
      debugPrint('[Session] Renewal failed: $e');
      _lastFailedRefresh = DateTime.now();
      return false;
    }
  }

  /// A login or logout happened while a renewal was saving: storage must match memory.
  Future<bool> _keepLatest() async {
    final latest = _tokens;
    if (latest == null) {
      await _store.clear();
    } else {
      await _store.write(latest);
    }
    return latest != null;
  }

  /// `error.details.code` from an API error body, e.g. "SESSION_EXPIRED".
  static String? errorCodeOf(Object? body) {
    if (body is! Map) return null;
    final error = body['error'];
    final details = error is Map ? error['details'] : null;
    final code = details is Map ? details['code'] : null;
    return code is String ? code : null;
  }
}
