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
  final langs = <String?>[];
  Function()? done;
  @override
  Future<void> init() async {}
  @override
  Future<void> speak(String text, {String? languageCode}) async {
    spoken.add(text);
    langs.add(languageCode);
    done?.call();
  }

  @override
  Future<void> stop() async {}
  @override
  void setOnCompletionCallback(Function()? callback) => done = callback;
  @override
  void setOnProgressCallback(Function(String, int, int, String)? callback) {}
}

/// Records nothing; hands back [next] (or null = silence) when stopped.
class FakeRecorder implements VoiceRecorder {
  final bool allowed;
  RecordedAudio? next;
  int starts = 0;
  bool _on = false;
  void Function()? autoStop;
  FakeRecorder({this.allowed = true, this.next});
  @override
  bool get isRecording => _on;
  @override
  Future<bool> start({required void Function() onAutoStop}) async {
    if (!allowed) return false;
    starts++;
    _on = true;
    autoStop = onAutoStop;
    return true;
  }

  @override
  Future<RecordedAudio?> stop() async {
    _on = false;
    final r = next;
    next = null;
    return r;
  }

  @override
  Future<void> cancel() async => _on = false;
}

class FakePlayer implements SpeechPlayer {
  final played = <Uint8List>[];
  @override
  Future<void> play(Uint8List wav, {required void Function() onDone}) async {
    played.add(wav);
    onDone();
  }

  @override
  Future<void> stop() async {}
}

class FakeOrchestrator implements AIOrchestrator {
  final calls = <Map<String, Object?>>[];
  final List<Object> script; // AIReply or an error to throw
  final List<Object> heard; // Transcript or an error
  final bool voiceWorks;
  final spoken = <Map<String, String?>>[];
  FakeOrchestrator(this.script, {this.heard = const [], this.voiceWorks = true});
  @override
  Future<AIReply> send({required String text, required String languageCode, String? sessionId, String? imageBase64}) async {
    calls.add({'text': text, 'lang': languageCode, 'session': sessionId, 'image': imageBase64});
    final next = script.removeAt(0);
    if (next is AIReply) return next;
    throw next;
  }

  final transcribed = <RecordedAudio>[];
  @override
  Future<Transcript> transcribe({required RecordedAudio audio, required String languageCode}) async {
    transcribed.add(audio);
    final next = (heard as List<Object>).removeAt(0);
    if (next is Transcript) return next;
    throw next;
  }

  @override
  Future<Uint8List> speak({required String text, String? languageCode}) async {
    spoken.add({'text': text, 'lang': languageCode});
    if (!voiceWorks) throw Exception('voice busy');
    return Uint8List.fromList([82, 73, 70, 70]);
  }
}

final voice = RecordedAudio(Uint8List.fromList(List.filled(4000, 1)), 'audio/m4a');

Future<AIAssistantNotifier> build(
  FakeOrchestrator orch, {
  FakeRecorder? rec,
  FakePlayer? player,
  AppLanguage lang = AppLanguage.english,
  FakeTts? tts,
}) async {
  final n = AIAssistantNotifier(tts ?? FakeTts(), rec ?? FakeRecorder(), player ?? FakePlayer(), orch, currentLanguage: lang);
  await Future<void>.delayed(Duration.zero); // let init + greeting finish
  return n;
}

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 1));

void main() {
  test('greets once, in the app language, with the natural voice', () async {
    final orch = FakeOrchestrator([]);
    final player = FakePlayer();
    final n = await build(orch, lang: AppLanguage.telugu, player: player);
    expect(n.state.messages.length, 1);
    expect(n.state.messages.first.text, contains('KM 360'));
    expect(n.state.messages.first.text, contains('నమస్కారం'));
    expect(orch.spoken.single['lang'], 'te');
    expect(player.played, hasLength(1));
  });

  test('typed question goes to the server; the reply is shown and spoken in the natural voice', () async {
    final tts = FakeTts();
    final player = FakePlayer();
    final orch = FakeOrchestrator([const AIReply(reply: 'The KM 360 crop model suggests Rice.', sessionId: 'abc', languageCode: 'en')]);
    final n = await build(orch, tts: tts, player: player);
    await n.sendText('Which crop should I grow?');
    expect(orch.calls.single['text'], 'Which crop should I grow?');
    expect(orch.calls.single['lang'], 'en');
    expect(n.state.messages.last.text, 'The KM 360 crop model suggests Rice.');
    expect(orch.spoken.last['text'], 'The KM 360 crop model suggests Rice.');
    expect(player.played, hasLength(2)); // greeting + reply
    expect(tts.spoken, isEmpty, reason: 'the robotic phone voice is only a fallback');
  });

  test('when the natural voice is busy, the phone voice speaks in the reply language', () async {
    final tts = FakeTts();
    final orch = FakeOrchestrator([const AIReply(reply: 'ನೀರು ಹಾಯಿಸಿ.', languageCode: 'kn')], voiceWorks: false);
    final n = await build(orch, tts: tts);
    await n.sendText('ನನ್ನ ಬೆಳೆಗೆ ಯಾವಾಗ ನೀರು?');
    expect(tts.spoken.last, 'ನೀರು ಹಾಯಿಸಿ.');
    expect(tts.langs.last, 'kn-IN');
  });

  test('the reply language follows the farmer, not the app setting', () async {
    final orch = FakeOrchestrator([
      const AIReply(reply: 'పత్తికి నీళ్ళు పెట్టండి.', languageCode: 'te'),
      Exception('offline'),
    ]);
    final n = await build(orch, lang: AppLanguage.english);
    await n.sendText('నా పత్తికి నీళ్ళు ఎప్పుడు?');
    expect(n.talkLanguage, AppLanguage.telugu);
    expect(orch.spoken.last['lang'], 'te');
    await n.sendText('ఇంకా?');
    expect(orch.calls.last['lang'], 'te');
    expect(n.state.messages.last.text, contains('కనెక్ట్'), reason: 'notices are in the language being spoken');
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
  });

  test('voice: the recording is transcribed, sent as the farmer said it, and KM 360 listens again', () async {
    final rec = FakeRecorder(next: voice);
    final orch = FakeOrchestrator(
      [const AIReply(reply: 'ಎರಡು ದಿನಕ್ಕೊಮ್ಮೆ ನೀರು ಕೊಡಿ.', languageCode: 'kn')],
      heard: [const Transcript('ಮೆಣಸಿನಕಾಯಿಗೆ ಯಾವಾಗ ನೀರು ಕೊಡಬೇಕು', languageCode: 'kn')],
    );
    final n = await build(orch, rec: rec, lang: AppLanguage.telugu);
    await n.startListening();
    expect(n.state.state, AIAssistantState.listening);
    await n.stopListening();
    await settle();
    expect(orch.transcribed.single.mimeType, 'audio/m4a');
    expect(orch.calls.single['text'], 'ಮೆಣಸಿನಕಾಯಿಗೆ ಯಾವಾಗ ನೀರು ಕೊಡಬೇಕು');
    expect(orch.calls.single['lang'], 'kn', reason: 'a Kannada speaker is answered in Kannada even with the app in Telugu');
    expect(orch.spoken.last['lang'], 'kn');
    expect(rec.starts, 2, reason: 'after answering a spoken question KM 360 listens again, like a phone call');
    expect(n.state.state, AIAssistantState.listening);
  });

  test('voice: when the farmer stays quiet after the answer, the conversation rests', () async {
    final rec = FakeRecorder(next: voice);
    final orch = FakeOrchestrator([const AIReply(reply: 'ok')], heard: [const Transcript('hello there friend', languageCode: 'en')]);
    final n = await build(orch, rec: rec);
    await n.startListening();
    await n.stopListening();
    await settle();
    expect(n.state.state, AIAssistantState.listening);
    await n.stopListening(); // auto-stop with no speech
    expect(n.state.state, AIAssistantState.readyToListen);
    expect(n.state.messages.where((m) => m.isNotice), isEmpty, reason: 'no "could not hear you" nag after a natural pause');
    expect(rec.starts, 2);
  });

  test('without the microphone the farmer is asked to allow it or type, and nothing is sent', () async {
    final orch = FakeOrchestrator([]);
    final n = await build(orch, rec: FakeRecorder(allowed: false));
    await n.startListening();
    expect(orch.calls, isEmpty);
    expect(n.state.messages.last.text, contains('type your question'));
  });

  test('a mic tap with no speech asks the farmer to speak again; nothing is sent', () async {
    final orch = FakeOrchestrator([]);
    final n = await build(orch, rec: FakeRecorder(next: null));
    await n.startListening();
    await n.stopListening();
    expect(orch.calls, isEmpty);
    expect(n.state.messages.last.text, contains('could not hear'));
    expect(n.state.state, AIAssistantState.readyToListen);
  });

  test('when voice cannot be understood right now, the farmer is asked to type', () async {
    final orch = FakeOrchestrator([], heard: [Exception('busy')]);
    final n = await build(orch, rec: FakeRecorder(next: voice));
    await n.startListening();
    await n.stopListening();
    expect(orch.calls, isEmpty);
    expect(n.state.messages.last.text, contains('type your question'));
  });

  testWidgets('screen: typing and tapping send shows the KM 360 reply', (tester) async {
    final orch = FakeOrchestrator([const AIReply(reply: 'For 2 acres of Cotton (Vegetative): Urea 275 kg.')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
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

  testWidgets('screen: the Crop tile asks the crop model in the app language', (tester) async {
    final orch = FakeOrchestrator([const AIReply(reply: 'I need a few details first: soil nitrogen…')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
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
    expect(find.byKey(const Key('km360_status')), findsOneWidget);
  });
}
