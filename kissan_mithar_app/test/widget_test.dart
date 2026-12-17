import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:kissan_mithar/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('App smoke test - splash to language select', (WidgetTester tester) async {
    // A new phone: nothing saved yet (the plugins answer from memory in tests).
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    // Build our app
    await tester.pumpWidget(
      const ProviderScope(
        child: KissanMitharApp(),
      ),
    );
    await tester.pump();

    // Verify tagline on splash
    expect(find.text('Your Farming Companion'), findsOneWidget);

    // Let the splash timer finish and transition to LanguageSelectScreen
    await tester.pump(const Duration(milliseconds: 2300));
    await tester.pumpAndSettle();

    // Verify Language selection screen rendered: nothing chosen yet, so Continue cannot be tapped
    expect(find.text('Choose your language'), findsOneWidget);
    expect(find.text('Continue'), findsOneWidget);
    final continueButton = tester.widget<ElevatedButton>(
      find.ancestor(of: find.text('Continue'), matching: find.byType(ElevatedButton)),
    );
    expect(continueButton.onPressed, isNull);
  });
}
