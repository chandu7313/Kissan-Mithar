import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/features/home/presentation/screens/home_screen.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';

/// The home screen's service names, hero subtitle and AI assistant labels must follow the selected language.
/// (They used to be hardcoded English strings, so switching to Telugu/Hindi/Kannada changed nothing.)
List<String> _labels(AppLocalizations l) => [
      l.orchardPlanning,
      l.serviceExpertConsultancy,
      l.serviceFertilizerGuide,
      l.serviceDiseaseHelp,
      l.serviceWeather,
      l.serviceFarmLabour,
      l.serviceFarmMachinery,
      l.serviceAgriBazaar,
      l.homeHeroSubtitle,
      l.homeAskAssistant,
      l.homeAssistantCardTitle,
    ];

void main() {
  final english = lookupAppLocalizations(const Locale('en'));

  for (final code in ['en', 'te', 'hi', 'kn']) {
    testWidgets('HomeScreen shows its service names and assistant labels in "$code"', (tester) async {
      tester.view.physicalSize = const Size(1080, 6000);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            locale: Locale(code),
            localizationsDelegates: const [
              AppLocalizations.delegate,
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            supportedLocales: AppLocalizations.supportedLocales,
            home: const HomeScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final expected = _labels(lookupAppLocalizations(Locale(code)));
      for (final label in expected) {
        expect(find.text(label), findsWidgets, reason: 'missing "$label" for $code');
      }

      if (code != 'en') {
        // Nothing may fall back to the English wording.
        for (final label in _labels(english)) {
          expect(find.text(label), findsNothing, reason: 'English "$label" still shown for $code');
        }
        // The eight service names must also be genuinely translated, not copies of English.
        final translated = expected.take(8).toList();
        final englishNames = _labels(english).take(8).toList();
        for (var i = 0; i < 8; i++) {
          expect(translated[i], isNot(englishNames[i]), reason: 'service $i not translated for $code');
        }
        expect(translated.toSet().length, 8, reason: 'duplicate service names in $code');
      }
    });
  }
}
