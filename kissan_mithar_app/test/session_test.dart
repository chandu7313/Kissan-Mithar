import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:kissan_mithar/core/error/failures.dart';
import 'package:kissan_mithar/core/network/network_client.dart';
import 'package:kissan_mithar/core/session/auth_status.dart';
import 'package:kissan_mithar/core/session/session_manager.dart';
import 'package:kissan_mithar/core/session/session_store.dart';
import 'package:kissan_mithar/features/auth/presentation/screens/otp_verify_screen.dart';
import 'package:kissan_mithar/features/auth/presentation/screens/phone_auth_screen.dart';
import 'package:kissan_mithar/features/auth/providers/auth_provider.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// What the app sent, as it was at that moment (a request sent again reuses its options).
class Sent {
  final String path;
  final String? authorization;
  final Object? data;
  Sent(RequestOptions r)
      : path = r.path,
        authorization = r.headers['Authorization'] as String?,
        data = r.data;
}

/// A pretend API: each test decides the replies; every request is recorded.
class FakeServer implements HttpClientAdapter {
  final requests = <Sent>[];
  Future<ResponseBody> Function(RequestOptions request) reply = (_) async => json(200, {'success': true});

  List<String> get paths => requests.map((r) => r.path).toList();
  int count(String path) => requests.where((r) => r.path == path).length;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) {
    requests.add(Sent(options));
    return reply(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody json(int status, Object body) => ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );

ResponseBody apiError(int status, String code, [Map<String, Object> more = const {}]) => json(status, {
      'success': false,
      'error': {
        'message': code,
        'statusCode': status,
        'details': {'code': code, ...more},
      },
    });

ResponseBody tokens(String access, String refresh, {int expiresIn = 86400}) => json(200, {
      'success': true,
      'data': {'token': access, 'refreshToken': refresh, 'expiresIn': expiresIn},
    });

Never offline(RequestOptions r) => throw DioException.connectionError(requestOptions: r, reason: 'offline');

String? bearer(RequestOptions r) => r.headers['Authorization'] as String?;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  // The app has one network client; every group below that uses it talks to this server.
  final api = FakeServer();
  final client = NetworkClient(
    dio: Dio(BaseOptions(baseUrl: 'http://km.test/api'))..httpClientAdapter = api,
    sessionStore: MemorySessionStore(),
  );

  group('Session on the phone', () {
    late FakeServer server;
    late MemorySessionStore store;
    late SessionManager session;

    setUp(() {
      SharedPreferences.setMockInitialValues({'km_installed_v1': true});
      server = FakeServer();
      store = MemorySessionStore(const SessionTokens(accessToken: 'A1', refreshToken: 'R1'));
      session = SessionManager(
        store: store,
        refreshDio: Dio(BaseOptions(baseUrl: 'http://km.test/api'))..httpClientAdapter = server,
        deviceLabel: 'test phone',
      );
    });

    test('a saved session is restored without the network', () async {
      await session.restore();
      expect(session.hasSession, isTrue);
      expect(session.accessToken, 'A1');
      expect(server.requests, isEmpty);
    });

    test('the old plain-storage token (often the shared demo account) is dropped, not used', () async {
      SharedPreferences.setMockInitialValues({'km_installed_v1': true, 'kissan_auth_token': 'old-30-day-token'});
      store.tokens = null;
      await session.restore();
      expect(session.hasSession, isFalse);
      expect((await SharedPreferences.getInstance()).containsKey('kissan_auth_token'), isFalse);
    });

    test('a new install does not reuse a session left behind (iOS Keychain survives deleting the app)', () async {
      SharedPreferences.setMockInitialValues({});
      await session.restore();
      expect(session.hasSession, isFalse);
      expect(store.tokens, isNull);
      expect((await SharedPreferences.getInstance()).getBool('km_installed_v1'), isTrue);
    });

    test('renewals at the same moment share one request', () async {
      await session.restore();
      server.reply = (_) async {
        await Future<void>.delayed(const Duration(milliseconds: 30));
        return tokens('A2', 'R2');
      };
      final results = await Future.wait([session.refresh(), session.refresh(), session.refresh()]);
      expect(results, [true, true, true]);
      expect(server.count('/auth/refresh'), 1);
      expect(server.requests.single.data, {'refreshToken': 'R1', 'deviceLabel': 'test phone'});
      expect(server.requests.single.authorization, isNull, reason: 'renewal sends no access token');
      expect(session.accessToken, 'A2');
      expect(store.tokens?.refreshToken, 'R2', reason: 'saved for the next launch');
      expect(store.tokens?.accessExpiresAt?.isAfter(DateTime.now().add(const Duration(hours: 23))), isTrue);
    });

    test('the server ending the session logs the farmer out, once', () async {
      await session.restore();
      final ended = <SessionEndReason>[];
      session.ended.listen(ended.add);
      server.reply = (_) async => apiError(401, 'SESSION_REVOKED');
      expect(await session.refresh(), isFalse);
      expect(session.hasSession, isFalse);
      expect(store.tokens, isNull);
      await Future<void>.delayed(Duration.zero);
      expect(ended, [SessionEndReason.serverEnded]);
    });

    for (final (label, failure) in [
      ('no network', offline),
      ('a server error', (RequestOptions _) async => json(503, {'success': false})),
      ('a refresh race (REFRESH_STALE)', (RequestOptions _) async => apiError(401, 'REFRESH_STALE')),
      ('too many requests', (RequestOptions _) async => json(429, {'success': false})),
    ]) {
      test('$label keeps the farmer logged in', () async {
        await session.restore();
        server.reply = failure;
        expect(await session.refresh(), isFalse);
        expect(session.hasSession, isTrue);
        expect(store.tokens?.refreshToken, 'R1');
      });
    }

    test('logging out while a renewal is on its way: the logout wins', () async {
      await session.restore();
      final reply = Completer<ResponseBody>();
      server.reply = (_) => reply.future;
      final renewal = session.refresh();
      await Future<void>.delayed(Duration.zero);
      await session.end(SessionEndReason.loggedOut);
      reply.complete(tokens('A2', 'R2'));
      expect(await renewal, isFalse);
      expect(session.hasSession, isFalse);
      expect(store.tokens, isNull);
    });

    test('renews ahead of time by the server expiry, and pauses after a failed try', () async {
      await session.start(SessionTokens(
        accessToken: 'A1',
        refreshToken: 'R1',
        accessExpiresAt: DateTime.now().add(const Duration(minutes: 1)),
      ));
      expect(session.shouldRenewSoon, isTrue);
      server.reply = offline;
      await session.refresh();
      expect(session.shouldRenewSoon, isFalse, reason: 'no renewal storm while offline');

      await session.start(SessionTokens(
        accessToken: 'A1',
        refreshToken: 'R1',
        accessExpiresAt: DateTime.now().add(const Duration(hours: 5)),
      ));
      expect(session.shouldRenewSoon, isFalse);
    });
  });

  group('Requests through the network client', () {
    final server = api;

    setUp(() async {
      SharedPreferences.setMockInitialValues({'km_installed_v1': true});
      server.requests.clear();
      await client.session.start(const SessionTokens(accessToken: 'A1', refreshToken: 'R1'));
    });

    Future<ResponseBody> profileServer(RequestOptions r, {required Future<ResponseBody> Function() refresh}) {
      if (r.path == '/auth/refresh') return refresh();
      if (bearer(r) == 'Bearer A2') return Future.value(json(200, {'success': true, 'data': {'name': 'Ramu'}}));
      return Future.value(apiError(401, 'TOKEN_EXPIRED'));
    }

    test('an expired token is renewed once and every waiting request is sent again', () async {
      server.reply = (r) => profileServer(r, refresh: () async {
            await Future<void>.delayed(const Duration(milliseconds: 20));
            return tokens('A2', 'R2');
          });
      final replies = await Future.wait(List.generate(5, (_) => client.get<dynamic>('/farmers/me')));
      expect(replies.map((r) => r.statusCode), everyElement(200));
      expect(server.count('/auth/refresh'), 1);
      expect(server.requests.where((r) => r.path == '/farmers/me').map((r) => r.authorization).toSet(),
          {'Bearer A1', 'Bearer A2'});
      expect(client.session.accessToken, 'A2');
    });

    test('renewal failing because of the network: the request fails, the farmer stays logged in', () async {
      server.reply = (r) => profileServer(r, refresh: () async => offline(r));
      await expectLater(client.get<dynamic>('/farmers/me'), throwsA(isA<AuthFailure>()));
      expect(client.session.hasSession, isTrue);
    });

    test('the server ended the session: logged out', () async {
      server.reply = (r) => profileServer(r, refresh: () async => apiError(401, 'SESSION_EXPIRED'));
      await expectLater(client.get<dynamic>('/farmers/me'), throwsA(isA<AuthFailure>()));
      expect(client.session.hasSession, isFalse);
    });

    test('a token about to run out is renewed before the request (no failed round trip)', () async {
      await client.session.start(SessionTokens(
        accessToken: 'A1',
        refreshToken: 'R1',
        accessExpiresAt: DateTime.now().add(const Duration(seconds: 30)),
      ));
      server.reply = (r) => profileServer(r, refresh: () async => tokens('A2', 'R2'));
      await client.get<dynamic>('/farmers/me');
      expect(server.paths, ['/auth/refresh', '/farmers/me']);
      expect(server.requests.last.authorization, 'Bearer A2');
    });

    test('after logout requests carry no token', () async {
      await client.session.end(SessionEndReason.loggedOut);
      server.reply = (_) async => json(200, {'success': true});
      await client.get<dynamic>('/mandi-prices');
      expect(server.requests.single.authorization, isNull);
    });

    test('API error codes reach the app', () async {
      server.reply = (_) async => apiError(400, 'OTP_INVALID', {'attemptsLeft': 3});
      try {
        await client.post<dynamic>('/auth/verify-phone-otp', data: {});
        fail('expected a failure');
      } on Failure catch (f) {
        expect(f.code, 'OTP_INVALID');
        expect(f.details?['attemptsLeft'], 3);
        expect(f.message, 'OTP_INVALID');
      }
    });
  });

  group('Login problems', () {
    test('each server code becomes its own message', () {
      LoginOutcome of(Object e) => LoginOutcome.fromError(e);
      expect(of(const NetworkFailure()).problem, LoginProblem.offline);
      final wrong = of(const ServerFailure('x', 400, 'OTP_INVALID', {'attemptsLeft': 2}));
      expect((wrong.problem, wrong.attemptsLeft), (LoginProblem.codeWrong, 2));
      final wait = of(const ServerFailure('x', 429, 'OTP_COOLDOWN', {'retryAfterSeconds': 12}));
      expect((wait.problem, wait.waitSeconds), (LoginProblem.waitBeforeResend, 12));
      expect(of(const ServerFailure('x', 429, 'OTP_LOCKED')).problem, LoginProblem.codeLocked);
      expect(of(const ServerFailure('x', 400, 'OTP_EXPIRED')).problem, LoginProblem.codeExpired);
      expect(of(const ServerFailure('x', 502, 'SMS_FAILED')).problem, LoginProblem.smsFailed);
      expect(of(const ServerFailure('Too many OTP requests', 429)).problem, LoginProblem.tooManyTries);
      expect(of(Exception('?')).problem, LoginProblem.unknown);
    });
  });

  group('Which screen opens', () {
    test('until the saved login is read, only the splash', () {
      expect(authRedirect(AuthStatus.unknown, '/'), isNull);
      expect(authRedirect(AuthStatus.unknown, '/home'), '/');
    });
    test('logged out: only the login steps', () {
      expect(authRedirect(AuthStatus.signedOut, '/home'), '/language');
      expect(authRedirect(AuthStatus.signedOut, '/farm-records'), '/language');
      expect(authRedirect(AuthStatus.signedOut, '/language'), isNull);
      expect(authRedirect(AuthStatus.signedOut, '/auth/otp'), isNull);
    });
    test('logged in: straight past the login steps', () {
      expect(authRedirect(AuthStatus.signedIn, '/language'), '/home');
      expect(authRedirect(AuthStatus.signedIn, '/auth/phone'), '/home');
      expect(authRedirect(AuthStatus.signedIn, '/home'), isNull);
      expect(authRedirect(AuthStatus.signedIn, '/notification-permission'), isNull);
      expect(authRedirect(AuthStatus.signedIn, '/onboarding/name'), isNull, reason: 'the step moves on by itself');
      expect(startLocation(AuthStatus.signedIn, languageChosen: true), '/home');
    });
    test('logged out: always starts at Choose your language even if a language was chosen before', () {
      expect(authRedirect(AuthStatus.signedOut, '/home', languageChosen: true), '/language');
      expect(authRedirect(AuthStatus.signedOut, '/language', languageChosen: true), isNull);
      expect(authRedirect(AuthStatus.signedOut, '/auth/phone', languageChosen: true), isNull);
      expect(startLocation(AuthStatus.signedOut, languageChosen: true), '/language');
      expect(startLocation(AuthStatus.signedOut, languageChosen: false), '/language');
    });
    test('logged in with the name still to give: only that step', () {
      expect(authRedirect(AuthStatus.onboarding, '/home'), '/onboarding/name');
      expect(authRedirect(AuthStatus.onboarding, '/notification-permission'), '/onboarding/name');
      expect(authRedirect(AuthStatus.onboarding, '/onboarding/name'), isNull);
      expect(authRedirect(AuthStatus.onboarding, '/auth/otp'), isNull);
      expect(startLocation(AuthStatus.onboarding, languageChosen: true), '/onboarding/name');
    });
  });

  group('Login screens', () {
    final server = api;

    setUp(() async {
      SharedPreferences.setMockInitialValues({'km_installed_v1': true});
      server.requests.clear();
      await client.session.end(SessionEndReason.loggedOut);
    });

    Future<void> show(WidgetTester tester, Widget screen) async {
      // A phone-sized screen.
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final router = GoRouter(
        initialLocation: '/screen',
        routes: [
          GoRoute(path: '/screen', builder: (_, _) => screen),
          GoRoute(path: '/auth/otp', name: 'otpVerify', builder: (_, _) => const Text('code screen')),
          GoRoute(path: '/notification-permission', builder: (_, _) => const Text('logged in')),
          GoRoute(path: '/onboarding/name', builder: (_, _) => const Text('name step')),
        ],
      );
      await tester.pumpWidget(ProviderScope(
        child: MaterialApp.router(
          routerConfig: router,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
        ),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('phone screen: no demo login, and a number that is not a mobile is refused', (tester) async {
      await show(tester, const PhoneAuthScreen());
      expect(find.textContaining('RAM'), findsNothing);
      await tester.enterText(find.byType(TextField), '1234567890');
      await tester.ensureVisible(find.text('Send OTP'));
      await tester.tap(find.text('Send OTP'));
      await tester.pumpAndSettle();
      expect(find.text('Please enter a valid 10-digit mobile number'), findsOneWidget);
      expect(server.count('/auth/send-phone-otp'), 0);
    });

    testWidgets('phone screen: the SMS not going out is explained', (tester) async {
      server.reply = (_) async => apiError(502, 'SMS_FAILED');
      await show(tester, const PhoneAuthScreen());
      await tester.enterText(find.byType(TextField), '9876543210');
      await tester.ensureVisible(find.text('Send OTP'));
      await tester.tap(find.text('Send OTP'));
      await tester.pumpAndSettle();
      expect(find.text('We could not send the SMS. Please try again in a minute.'), findsOneWidget);
      expect(server.count('/auth/send-phone-otp'), 1, reason: 'an SMS is never re-sent automatically');
    });

    testWidgets('code screen: a wrong code says how many tries are left, no code is shown', (tester) async {
      server.reply = (_) async => apiError(400, 'OTP_INVALID', {'attemptsLeft': 3});
      await show(tester, const OtpVerifyScreen(phoneNumber: '+919876543210'));
      expect(find.textContaining('Dev OTP'), findsNothing);
      final boxes = find.byType(TextField);
      for (var i = 0; i < 6; i++) {
        await tester.enterText(boxes.at(i), '1');
      }
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      expect(find.text('Wrong code. 3 tries left.'), findsOneWidget);
      final sent = server.requests.singleWhere((r) => r.path == '/auth/verify-phone-otp').data as Map;
      expect(sent['session'], isTrue);
      expect(sent['otp'], '111111');
    });

    testWidgets('code screen: the right code logs in and keeps the session', (tester) async {
      server.reply = (r) async => r.path == '/auth/verify-phone-otp'
          ? json(200, {
              'success': true,
              'data': {
                'token': 'A9',
                'refreshToken': 'R9',
                'expiresIn': 86400,
                'user': {'userId': 'f1', 'phoneNumber': '+919876543210', 'name': 'Ramu'},
              },
            })
          : json(200, {'success': true});
      await show(tester, const OtpVerifyScreen(phoneNumber: '+919876543210'));
      final boxes = find.byType(TextField);
      for (var i = 0; i < 6; i++) {
        await tester.enterText(boxes.at(i), '${i + 1}');
      }
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      expect(find.text('logged in'), findsOneWidget);
      expect(client.session.refreshToken, 'R9');
      expect(authStatus.value, AuthStatus.signedIn);
    });

    testWidgets('code screen: a new account goes on to give its name', (tester) async {
      server.reply = (r) async => r.path == '/auth/verify-phone-otp'
          ? json(200, {
              'success': true,
              'data': {
                'token': 'A8',
                'refreshToken': 'R8',
                'expiresIn': 86400,
                'onboarding': {
                  'completed': false,
                  'nextStep': 'NAME',
                  'steps': {'name': false},
                },
                'user': {'userId': 'f2', 'phoneNumber': '+919876543211', 'name': 'farmer'},
              },
            })
          : json(200, {'success': true});
      await show(tester, const OtpVerifyScreen(phoneNumber: '+919876543211'));
      final boxes = find.byType(TextField);
      for (var i = 0; i < 6; i++) {
        await tester.enterText(boxes.at(i), '${i + 1}');
      }
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      expect(find.text('name step'), findsOneWidget);
      expect(authStatus.value, AuthStatus.onboarding);
      expect((await SharedPreferences.getInstance()).getString('kissan_onboarding_next'), 'NAME',
          reason: 'resumed there after a restart, even offline');
    });

    testWidgets('code screen: a code filled in from the SMS fills every box and is checked', (tester) async {
      server.reply = (r) async => r.path == '/auth/verify-phone-otp'
          ? json(200, {
              'success': true,
              'data': {
                'token': 'A7',
                'refreshToken': 'R7',
                'expiresIn': 86400,
                'onboarding': {'completed': true, 'nextStep': null},
                'user': {'userId': 'f1', 'phoneNumber': '+919876543210', 'name': 'Ramu'},
              },
            })
          : json(200, {'success': true});
      await show(tester, const OtpVerifyScreen(phoneNumber: '+919876543210'));
      await tester.enterText(find.byType(TextField).first, '482915');
      await tester.pumpAndSettle();
      expect(find.text('logged in'), findsOneWidget);
      final sent = server.requests.singleWhere((r) => r.path == '/auth/verify-phone-otp').data as Map;
      expect(sent['otp'], '482915');
      expect(authStatus.value, AuthStatus.signedIn);
    });

    test('logging out clears onboarding state and opens login from language selection', () async {
      SharedPreferences.setMockInitialValues({
        'km_installed_v1': true,
        'kissan_auth_language': 'te',
        'kissan_onboarding_next': 'NAME',
      });
      final auth = AuthNotifier(networkClient: client);
      await pumpEventQueue();
      expect(languageChosen.value, isTrue);
      await auth.logout();
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('kissan_auth_language'), 'te');
      expect(prefs.getString('kissan_onboarding_next'), isNull);
      expect(authStatus.value, AuthStatus.signedOut);
      expect(startLocation(authStatus.value, languageChosen: languageChosen.value), '/language');
      auth.dispose();
    });
  });
}
