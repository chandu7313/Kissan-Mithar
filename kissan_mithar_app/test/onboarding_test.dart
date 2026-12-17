import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:kissan_mithar/core/error/failures.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/core/session/auth_status.dart';
import 'package:kissan_mithar/core/voice/voice_guide.dart';
import 'package:kissan_mithar/core/voice/voice_say_api.dart';
import 'package:kissan_mithar/features/language_selection/presentation/screens/language_select_screen.dart';
import 'package:kissan_mithar/features/onboarding/data/onboarding_api.dart';
import 'package:kissan_mithar/features/onboarding/presentation/name_onboarding_screen.dart';
import 'package:kissan_mithar/features/onboarding/presentation/name_step_controller.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers/voice_fakes.dart';

/// A phone-sized screen with the app's languages, starting at [start].
Future<void> showApp(
  WidgetTester tester, {
  required String start,
  required Map<String, Widget> screens,
  List<Override> overrides = const [],
}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: start,
    routes: [for (final e in screens.entries) GoRoute(path: e.key, builder: (_, _) => e.value)],
  );
  await tester.pumpWidget(
    ProviderScope(
      overrides: overrides,
      child: Consumer(
        builder: (context, ref, _) => MaterialApp.router(
          routerConfig: router,
          locale: ref.watch(languageNotifierProvider).locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
        ),
      ),
    ),
  );
  await tester.pump();
}

ElevatedButton buttonWith(WidgetTester tester, String label) =>
    tester.widget<ElevatedButton>(find.ancestor(of: find.text(label), matching: find.byType(ElevatedButton)));

Finder litCard(String code) =>
    find.descendant(of: find.byKey(ValueKey('language-$code')), matching: find.byIcon(Icons.volume_up_rounded));

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({'km_installed_v1': true});
    FlutterSecureStorage.setMockInitialValues({});
    languageChosen.value = false;
    LanguageProvider().setLanguage(AppLanguage.english);
  });

  group('Language screen', () {
    late ScriptedPlayer player;

    Future<void> show(WidgetTester tester) async {
      player = ScriptedPlayer();
      await showApp(
        tester,
        start: '/language',
        screens: {'/language': const LanguageSelectScreen(), '/auth/phone': const Text('phone step')},
        overrides: [voiceGuideProvider.overrideWith((ref) => VoiceGuide(player: player))],
      );
    }

    Future<void> playLine(WidgetTester tester) async {
      player.start();
      await tester.pump();
    }

    Future<void> endLine(WidgetTester tester) async {
      player.end();
      await tester.pump();
      await tester.pump();
    }

    testWidgets('nothing is chosen at first and Continue cannot be tapped', (tester) async {
      await show(tester);
      expect(find.byKey(const ValueKey('language-check')), findsNothing);
      expect(buttonWith(tester, 'Continue').onPressed, isNull);
      for (final name in ['English', 'తెలుగు', 'हिंदी', 'ಕನ್ನಡ']) {
        expect(find.text(name), findsOneWidget);
      }
    });

    testWidgets('the voice names each language while its card lights up; lighting up never chooses', (tester) async {
      await show(tester);
      // "Choose your language" in each language first, lighting nothing.
      for (final lang in ['en', 'te', 'hi', 'kn']) {
        expect(player.played.last, 'lang.intro.$lang');
        await playLine(tester);
        for (final code in ['en', 'te', 'hi', 'kn']) {
          expect(litCard(code), findsNothing);
        }
        await endLine(tester);
      }
      // Then each name, in card order, with only its own card lit while it is heard.
      for (final lang in ['en', 'te', 'hi', 'kn']) {
        expect(player.played.last, 'lang.name.$lang');
        expect(litCard(lang), findsNothing, reason: 'lit only once its sound starts');
        await playLine(tester);
        for (final code in ['en', 'te', 'hi', 'kn']) {
          expect(litCard(code), code == lang ? findsOneWidget : findsNothing, reason: 'while $lang is said');
        }
        await endLine(tester);
      }
      for (final code in ['en', 'te', 'hi', 'kn']) {
        expect(litCard(code), findsNothing, reason: 'all cleared at the end');
      }
      expect(find.byKey(const ValueKey('language-check')), findsNothing);
      expect(buttonWith(tester, 'Continue').onPressed, isNull);
    });

    testWidgets('tapping a card chooses it; Continue saves it and goes on', (tester) async {
      await show(tester);
      await tester.tap(find.byKey(const ValueKey('language-te')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('language-te')),
          matching: find.byKey(const ValueKey('language-check')),
        ),
        findsOneWidget,
      );
      expect(player.played.last, 'lang.selected.te', reason: 'a short greeting in Telugu');
      expect(buttonWith(tester, 'కొనసాగించండి').onPressed, isNotNull, reason: 'the screen speaks Telugu now');
      expect(
        (await SharedPreferences.getInstance()).getString('kissan_auth_language'),
        isNull,
        reason: 'not saved until Continue',
      );

      await tester.tap(find.text('కొనసాగించండి'));
      await tester.pumpAndSettle();
      expect(find.text('phone step'), findsOneWidget);
      expect((await SharedPreferences.getInstance()).getString('kissan_auth_language'), 'te');
      expect(languageChosen.value, isTrue);
      expect(player.busy, isFalse, reason: 'the voice stops when the screen is left');
    });

    testWidgets('"Listen again" plays the whole question again', (tester) async {
      await show(tester);
      final before = player.played.length;
      await tester.tap(find.byKey(const ValueKey('voice-replay')));
      await tester.pump();
      expect(player.played.length, before + 1);
      expect(player.played.last, 'lang.intro.en');
    });
  });

  group('Name step', () {
    late InstantPlayer player;
    late VoiceGuide guide;
    late FakeRecorder recorder;
    late FakeOnboardingApi api;
    late FakeSayApi sayApi;
    late FakeMic mic;
    late List<String> savedNames;
    late NameStepController step;

    setUp(() {
      player = InstantPlayer();
      guide = VoiceGuide(player: player);
      recorder = FakeRecorder();
      api = FakeOnboardingApi();
      sayApi = FakeSayApi();
      mic = FakeMic();
      savedNames = [];
      step = NameStepController(
        lang: 'te',
        guide: guide,
        recorder: recorder,
        api: api,
        sayApi: sayApi,
        mic: mic,
        onSaved: (name) async => savedNames.add(name),
      );
    });

    tearDown(() {
      step.dispose();
      guide.dispose();
    });

    Future<void> speak(Object reply) async {
      api.replies.add(reply);
      recorder.autoStop!();
      await pumpEventQueue();
    }

    const ramulu = HeardName(HeardNameStatus.ok, name: 'రాములు గౌడ్', nameLatin: 'Ramulu Goud', confidence: 0.9);
    const unclear = HeardName(HeardNameStatus.unclear);

    test('microphone allowed: asks, then listens by itself (never during its own words)', () async {
      await step.start();
      expect(player.played, ['name.prompt.te']);
      expect(recorder.starts, 1);
      expect(step.phase, NamePhase.listening);
      expect(step.level, greaterThan(0));
    });

    test('microphone not allowed yet: explains and waits for the tap', () async {
      mic.access = MicAccess.askable;
      await step.start();
      expect(recorder.starts, 0);
      expect((step.phase, step.problem), (NamePhase.ready, NameProblem.micNeeded));
      expect(player.played, ['name.prompt.te', 'name.mic_needed.te']);
      await step.listen();
      expect(recorder.starts, 1);
      expect(step.phase, NamePhase.listening);
    });

    test('the name is read back and saved only after "yes"', () async {
      await step.start();
      await speak(ramulu);
      expect(step.phase, NamePhase.confirm);
      expect(step.heard?.name, 'రాములు గౌడ్');
      expect(step.voiceText, 'మీ పేరు రాములు గౌడ్ గారేనా?');
      expect(sayApi.asked, [
        {'name': 'రాములు గౌడ్'},
      ]);
      expect(player.played.last, 'audio.te', reason: 'the name in the server voice');
      expect(api.saved, isEmpty, reason: 'nothing saved before the farmer says yes');

      await step.confirm();
      expect(api.saved, [
        {'value': 'రాములు గౌడ్', 'latin': 'Ramulu Goud', 'source': 'VOICE'},
      ]);
      expect(savedNames, ['రాములు గౌడ్']);
      expect(step.phase, NamePhase.done);
    });

    test('"Say again" throws the name away and listens again', () async {
      await step.start();
      await speak(ramulu);
      await step.sayAgain();
      expect(step.heard, isNull);
      expect(step.failures, 1);
      expect(recorder.starts, 2);
      expect(step.phase, NamePhase.listening);
      expect(api.saved, isEmpty);
    });

    test('not understood: asks again once by itself; after two, typing is offered', () async {
      await step.start();
      await speak(unclear);
      expect(player.played.last, 'name.not_understood.te');
      expect(recorder.starts, 2, reason: 'listening again by itself');
      expect(step.canType, isFalse);

      await speak(unclear);
      expect(recorder.starts, 2, reason: 'now the farmer decides');
      expect((step.phase, step.problem), (NamePhase.ready, NameProblem.notUnderstood));
      expect(step.canType, isTrue);
    });

    test('silence is not sent to the server', () async {
      await step.start();
      recorder.next = null;
      recorder.autoStop!();
      await pumpEventQueue();
      expect(api.heardCalls, 0);
      expect(step.failures, 1);
      expect(player.played.last, 'name.not_understood.te');
      expect(recorder.starts, 2, reason: 'asked again and listening');
    });

    test('no internet: says so and does not listen again by itself', () async {
      await step.start();
      await speak(const NetworkFailure());
      expect((step.phase, step.problem), (NamePhase.ready, NameProblem.offline));
      expect(player.played.last, 'network.offline.te');
      expect(recorder.starts, 1);
    });

    test('the confirmation falls back to the bundled question when the server voice is not there', () async {
      sayApi.audio = null;
      await step.start();
      await speak(ramulu);
      expect(player.played.last, 'name.confirm_generic.te');
      expect(step.phase, NamePhase.confirm);
    });

    test('saving offline keeps the name for another try; trying again saves it once', () async {
      await step.start();
      await speak(ramulu);
      api.saveError = const NetworkFailure();
      await step.confirm();
      expect((step.phase, step.problem), (NamePhase.confirm, NameProblem.offline));
      expect(savedNames, isEmpty);
      await step.confirm();
      expect(api.saved.length, 1);
      expect(savedNames, ['రాములు గౌడ్']);
    });

    test('typing: letters only, saved as typed', () async {
      await step.start();
      await step.typeInstead();
      expect(recorder.recording, isFalse, reason: 'the microphone is off while typing');
      expect(player.played.last, 'name.type_prompt.te');
      await step.submitTyped('Ram123');
      expect(step.problem, NameProblem.invalidTyped);
      expect(api.saved, isEmpty);
      await step.submitTyped('  Ram   Reddy ');
      expect(api.saved.single, {'value': 'Ram Reddy', 'latin': null, 'source': 'TYPED'});
      expect(step.phase, NamePhase.done);
    });

    test('the app going to the background stops the recording', () async {
      await step.start();
      await step.pause();
      expect(recorder.cancels, 1);
      expect(step.phase, NamePhase.ready);
      recorder.autoStop!(); // a late "quiet" signal changes nothing
      await pumpEventQueue();
      expect(api.heardCalls, 0);
    });

    test('microphone blocked for good: the button opens Settings, and typing is offered', () async {
      mic.access = MicAccess.blocked;
      await step.start();
      expect(step.problem, NameProblem.micBlocked);
      expect(step.canType, isTrue);
      await step.listen();
      expect(mic.settingsOpened, 1);
      expect(recorder.starts, 0);
    });

    test('names the server accepts', () {
      for (final ok in ['Ram Reddy', 'రాములు గౌడ్', 'राम कुमार', 'ರಾಮಪ್ಪ', 'K. Ramulu', 'కె. రాములు']) {
        expect(looksLikeName(ok), isTrue, reason: ok);
      }
      for (final bad in ['R', 'Ram123', 'my name is ram and i live in gadwal', '']) {
        expect(looksLikeName(bad), isFalse, reason: bad);
      }
    });
  });

  group('Name screen', () {
    testWidgets('say the name, see it, say yes: saved and on to the next step', (tester) async {
      final player = InstantPlayer();
      final recorder = FakeRecorder();
      final api = FakeOnboardingApi()
        ..replies.add(const HeardName(HeardNameStatus.ok, name: 'Ram Reddy', nameLatin: 'Ram Reddy', confidence: 0.9));
      await showApp(
        tester,
        start: '/onboarding/name',
        screens: {
          '/onboarding/name': const NameOnboardingScreen(),
          '/notification-permission': const Text('next step'),
        },
        overrides: [
          voiceGuideProvider.overrideWith((ref) => VoiceGuide(player: player)),
          nameRecorderProvider.overrideWithValue(recorder),
          onboardingApiProvider.overrideWithValue(api),
          voiceSayApiProvider.overrideWithValue(FakeSayApi()),
          micPermissionProvider.overrideWithValue(FakeMic()),
        ],
      );
      await tester.pumpAndSettle();
      expect(find.text('Listening… say your name'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('name-stop')));
      await tester.pumpAndSettle();
      final heard = tester.widget<Text>(find.byKey(const ValueKey('name-heard')));
      expect(heard.textSpan!.toPlainText(), 'Is your name Ram Reddy?');
      expect(find.text('Yes'), findsOneWidget);
      expect(find.text('Say again'), findsOneWidget);

      await tester.tap(find.text('Yes'));
      await tester.pumpAndSettle();
      expect(find.text('next step'), findsOneWidget);
      expect(api.saved.single['source'], 'VOICE');
      expect((await SharedPreferences.getInstance()).getString('kissan_auth_name'), 'Ram Reddy');
    });
  });
}
