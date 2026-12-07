import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/features/ai_assistant/domain/models/ai_state.dart';
import 'package:kissan_mithar/features/ai_assistant/domain/services/voice_service_interface.dart';
import 'package:kissan_mithar/features/ai_assistant/presentation/providers/ai_assistant_provider.dart';
import 'package:kissan_mithar/features/ai_assistant/presentation/screens/ai_assistant_screen.dart';

class FakeTts implements TTSProvider {
  final spoken = <String>[];
  Function()? done;
  @override
  Future<void> init() async {}
  @override
  Future<void> speak(String text, {String? languageCode}) async {
    spoken.add(text);
    done?.call();
  }
  @override
  Future<void> stop() async {}
  @override
  void setOnCompletionCallback(Function()? callback) => done = callback;
  @override
  void setOnProgressCallback(Function(String, int, int, String)? callback) {}
}

class FakeStt implements STTProvider {
  final bool available;
  String willHear;
  bool started = false;
  FakeStt({this.available = true, this.willHear = ''});
  @override
  bool get isListening => false;
  @override
  Future<bool> init() async => available;
  @override
  Future<void> startListening({required Function(String text) onResult, String? languageCode}) async {
    started = true;
    onResult(willHear);
  }
  @override
  Future<void> stopListening() async {}
}

class FakeOrchestrator implements AIOrchestrator {
  final calls = <Map<String, Object?>>[];
  final List<Object> script; // AIReply or an error to throw
  FakeOrchestrator(this.script);
  @override
  Future<AIReply> send({required String text, required String languageCode, String? sessionId, String? imageBase64}) async {
    calls.add({'text': text, 'lang': languageCode, 'session': sessionId, 'image': imageBase64});
    final next = script.removeAt(0);
    if (next is AIReply) return next;
    throw next;
  }
}

Future<AIAssistantNotifier> build(FakeOrchestrator orch, {FakeStt? stt, AppLanguage lang = AppLanguage.english, FakeTts? tts}) async {
  final n = AIAssistantNotifier(tts ?? FakeTts(), stt ?? FakeStt(), orch, currentLanguage: lang);
  await Future<void>.delayed(Duration.zero); // let init + greeting finish
  return n;
}

void main() {
  test('greets once, in the app language', () async {
    final n = await build(FakeOrchestrator([]), lang: AppLanguage.telugu);
    expect(n.state.messages.length, 1);
    expect(n.state.messages.first.text, contains('KM 360'));
    expect(n.state.messages.first.text, contains('నమస్కారం'));
  });

  test('typed question goes to the server and the server reply is shown and spoken', () async {
    final tts = FakeTts();
    final orch = FakeOrchestrator([const AIReply(reply: 'The KM 360 crop model suggests Rice.', sessionId: 'abc')]);
    final n = await build(orch, tts: tts);
    await n.sendText('Which crop should I grow?');
    expect(orch.calls.single['text'], 'Which crop should I grow?');
    expect(orch.calls.single['lang'], 'en');
    expect(n.state.messages.last.text, 'The KM 360 crop model suggests Rice.');
    expect(tts.spoken.last, 'The KM 360 crop model suggests Rice.');
  });

  test('the conversation id is sent back so the follow-up keeps its context', () async {
    final orch = FakeOrchestrator([
      const AIReply(reply: 'I need soil N, P, K…', sessionId: 'sess-1'),
      const AIReply(reply: 'Rice', sessionId: 'sess-1'),
    ]);
    final n = await build(orch);
    await n.sendText('Which crop should I grow?');
    await n.sendText('N 90 P 42 K 43 pH 6.5 temperature 21 humidity 82 rainfall 203');
    expect(orch.calls[0]['session'], isNull);
    expect(orch.calls[1]['session'], 'sess-1');
  });

  test('a photo is sent as base64 with a default message when nothing was typed', () async {
    final orch = FakeOrchestrator([const AIReply(reply: 'Possible problem: …')]);
    final n = await build(orch);
    await n.sendText('', photo: Uint8List.fromList([1, 2, 3]));
    expect(orch.calls.single['image'], 'AQID');
    expect(orch.calls.single['text'], 'Please check this photo of my crop.');
    expect(n.state.messages[1].hasPhoto, isTrue);
  });

  test('when the server cannot be reached it says so instead of inventing an answer', () async {
    final orch = FakeOrchestrator([Exception('offline')]);
    final n = await build(orch);
    await n.sendText('There are insects on my cotton');
    final last = n.state.messages.last;
    expect(last.isNotice, isTrue);
    expect(last.text, contains('could not reach KM 360'));
    expect(n.state.state, AIAssistantState.error);
    expect(n.state.messages.any((m) => m.text.contains('photo of the leaf so we can check')), isFalse,
        reason: 'the old canned offline answers are gone');
  });

  test('voice sends exactly what the farmer said', () async {
    final orch = FakeOrchestrator([const AIReply(reply: 'ok')]);
    final stt = FakeStt(willHear: 'when should I water my chilli');
    final n = await build(orch, stt: stt);
    n.startListening();
    await Future<void>.delayed(Duration.zero);
    expect(stt.started, isTrue);
    expect(orch.calls.single['text'], 'when should I water my chilli');
  });

  test('without speech recognition the mic asks the farmer to type, and nothing is sent', () async {
    final orch = FakeOrchestrator([]);
    final stt = FakeStt(available: false);
    final n = await build(orch, stt: stt);
    n.startListening();
    await Future<void>.delayed(Duration.zero);
    expect(stt.started, isFalse);
    expect(orch.calls, isEmpty);
    expect(n.state.messages.last.text, contains('type your question'));
  });

  test('silence sends nothing', () async {
    final orch = FakeOrchestrator([]);
    final n = await build(orch, stt: FakeStt(willHear: ''));
    n.startListening();
    await Future<void>.delayed(Duration.zero);
    expect(orch.calls, isEmpty);
    expect(n.state.state, AIAssistantState.readyToListen);
  });

  testWidgets('screen: typing and tapping send shows the KM 360 reply', (tester) async {
    final orch = FakeOrchestrator([const AIReply(reply: 'For 2 acres of Cotton (Vegetative): Urea 275 kg.')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        sttProvider.overrideWithValue(FakeStt()),
        aiOrchestratorProvider.overrideWithValue(orch),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Crop'), findsOneWidget); // shortcut tiles before the first question

    await tester.enterText(find.byKey(const Key('km360_input')), 'Which fertilizer for 2 acres of cotton at vegetative stage?');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();

    expect(orch.calls.single['text'], 'Which fertilizer for 2 acres of cotton at vegetative stage?');
    expect(find.text('For 2 acres of Cotton (Vegetative): Urea 275 kg.'), findsOneWidget);
    expect(find.text('Crop'), findsNothing);
  });

  testWidgets('screen: the Crop tile asks the crop model', (tester) async {
    final orch = FakeOrchestrator([const AIReply(reply: 'I need a few details first: soil nitrogen…')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        sttProvider.overrideWithValue(FakeStt()),
        aiOrchestratorProvider.overrideWithValue(orch),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Crop'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Crop'));
    await tester.pumpAndSettle();
    expect(orch.calls.single['text'], 'Which crop should I grow?');
  });
}
