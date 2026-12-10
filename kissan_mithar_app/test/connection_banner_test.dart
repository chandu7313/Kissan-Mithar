import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/network/connection_status.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';
import 'package:kissan_mithar/shared/widgets/connection_banner.dart';

/// A phone whose network and internet we control.
class FakePhone {
  final changes = StreamController<List<ConnectivityResult>>.broadcast();
  List<ConnectivityResult> network = [ConnectivityResult.wifi];
  bool internet = true;
  Completer<bool>? slowCheck;
  int checks = 0;

  ConnectionMonitor monitor() => ConnectionMonitor(
        changes: changes.stream,
        current: () async => network,
        reachable: () {
          checks++;
          return slowCheck?.future ?? Future.value(internet);
        },
      );

  void switchTo(List<ConnectivityResult> next) {
    network = next;
    changes.add(next);
  }
}

class Counter extends StatefulWidget {
  const Counter({super.key});
  @override
  State<Counter> createState() => _CounterState();
}

class _CounterState extends State<Counter> {
  int taps = 0;
  @override
  Widget build(BuildContext context) => Scaffold(
        body: TextButton(
          onPressed: () => setState(() => taps++),
          child: Text('taps $taps'),
        ),
      );
}

/// Lets a change land and the screen redraw (two frames).
Future<void> settle(WidgetTester tester) async {
  await tester.pump();
  await tester.pump();
}

Future<void> startApp(
  WidgetTester tester,
  FakePhone phone, {
  Locale locale = const Locale('en'),
  Widget home = const Counter(),
}) async {
  final monitor = phone.monitor();
  await tester.pumpWidget(ProviderScope(
    overrides: [connectionStatusProvider.overrideWith((ref) => monitor)],
    child: MaterialApp(
      locale: locale,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      builder: (context, child) => ConnectionBanner(child: child!),
      home: home,
    ),
  ));
  await settle(tester);
}

final offline = find.text('No internet connection');
final hint = find.text('Check your mobile data or Wi-Fi');
final backOnline = find.text('Back online');

void main() {
  testWidgets('online: no message', (tester) async {
    await startApp(tester, FakePhone());
    expect(offline, findsNothing);
    expect(backOnline, findsNothing);
  });

  testWidgets('mobile data and Wi-Fi off: message shows at once, without waiting for a check',
      (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone);
    final checksBefore = phone.checks;

    phone.switchTo([ConnectivityResult.none]);
    await settle(tester);

    expect(offline, findsOneWidget);
    expect(hint, findsOneWidget);
    expect(phone.checks, checksBefore);
  });

  testWidgets('on Wi-Fi with no internet behind it: message shows', (tester) async {
    final phone = FakePhone()..internet = false;
    await startApp(tester, phone);
    expect(offline, findsOneWidget);
  });

  testWidgets('internet comes back: "Back online" for a moment, then nothing', (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone);
    phone.switchTo([ConnectivityResult.none]);
    await settle(tester);
    expect(offline, findsOneWidget);

    phone.switchTo([ConnectivityResult.mobile]);
    await settle(tester);
    expect(offline, findsNothing);
    expect(backOnline, findsOneWidget);

    await tester.pump(ConnectionBanner.backOnlineFor);
    await settle(tester);
    expect(backOnline, findsNothing);
    expect(offline, findsNothing);
  });

  testWidgets('same network, internet returns: message clears by itself', (tester) async {
    final phone = FakePhone()..internet = false;
    await startApp(tester, phone);
    expect(offline, findsOneWidget);

    phone.internet = true;
    await tester.pump(const Duration(seconds: 5));
    await settle(tester);
    expect(offline, findsNothing);
    expect(backOnline, findsOneWidget);
    await tester.pump(ConnectionBanner.backOnlineFor);
  });

  testWidgets('a request that cannot connect makes it check again; a reply clears it',
      (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone);

    phone.internet = false;
    ConnectionMonitor.connectionFailed();
    await settle(tester);
    expect(offline, findsOneWidget);

    ConnectionMonitor.requestSucceeded();
    await settle(tester);
    expect(offline, findsNothing);
    expect(backOnline, findsOneWidget);
    await tester.pump(ConnectionBanner.backOnlineFor);
  });

  testWidgets('a slow check that finishes after going offline does not hide the message',
      (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone);

    phone.slowCheck = Completer<bool>();
    phone.switchTo([ConnectivityResult.wifi]);
    phone.switchTo([ConnectivityResult.none]);
    await settle(tester);
    expect(offline, findsOneWidget);

    phone.slowCheck!.complete(true);
    await settle(tester);
    expect(offline, findsOneWidget);
  });

  testWidgets('message is in the farmer\'s language', (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone, locale: const Locale('te'));
    phone.switchTo([ConnectivityResult.none]);
    await settle(tester);
    expect(find.text('ఇంటర్నెట్ కనెక్షన్ లేదు'), findsOneWidget);
    expect(find.text('మొబైల్ డేటా లేదా Wi-Fi తనిఖీ చేయండి'), findsOneWidget);
  });

  testWidgets('the screen below keeps what the farmer did', (tester) async {
    final phone = FakePhone();
    await startApp(tester, phone);
    await tester.tap(find.text('taps 0'));
    await settle(tester);
    await tester.tap(find.text('taps 1'));
    await settle(tester);

    phone.switchTo([ConnectivityResult.none]);
    await settle(tester);
    expect(offline, findsOneWidget);
    expect(find.text('taps 2'), findsOneWidget);

    phone.switchTo([ConnectivityResult.wifi]);
    await settle(tester);
    await tester.pump(ConnectionBanner.backOnlineFor);
    await settle(tester);
    expect(find.text('taps 2'), findsOneWidget);
  });
}
