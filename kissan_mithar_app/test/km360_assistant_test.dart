import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/features/ai_assistant/data/services/voice_metrics.dart';
import 'package:kissan_mithar/features/ai_assistant/domain/models/ai_message.dart';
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
  void Function(double level)? level;
  FakeRecorder({this.allowed = true, this.next});
  @override
  bool get isRecording => _on;
  @override
  Future<bool> start({required void Function() onAutoStop, void Function(double level)? onLevel}) async {
    if (!allowed) return false;
    starts++;
    _on = true;
    autoStop = onAutoStop;
    level = onLevel;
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

/// The phone's speech recognition, driven by the test: [say] sends words as the farmer talks.
class FakeLive implements LiveSpeech {
  final bool available;
  @override
  final bool reportsLevel;
  final locales = <String>[];
  int stops = 0;
  void Function(String words, bool done)? _words;
  void Function(double level)? level;
  String _last = '';
  FakeLive({this.available = true, this.reportsLevel = true});
  bool get on => _words != null;
  @override
  Future<bool> start({required String localeId, required void Function(String, bool) onWords, void Function(double)? onLevel}) async {
    if (!available) return false;
    locales.add(localeId);
    _words = onWords;
    level = onLevel;
    _last = '';
    return true;
  }

  void say(String words, {bool done = false}) {
    _last = words;
    final cb = _words;
    if (done) _words = null;
    cb?.call(words, done);
  }

  @override
  Future<void> stop() async {
    stops++;
    say(_last, done: true); // the last words come with done, as the real plugin does
  }

  @override
  Future<void> cancel() async => _words = null;
}

class FakePlayer implements SpeechPlayer {
  final played = <Uint8List>[];
  bool holdUntilStopped = false; // a long answer: it plays until stopped
  void Function()? _playing;
  @override
  Future<void> play(Uint8List wav, {required void Function() onDone}) async {
    played.add(wav);
    if (holdUntilStopped) {
      _playing = onDone;
    } else {
      onDone();
    }
  }

  @override
  Future<void> stop() async {
    final done = _playing;
    _playing = null;
    done?.call();
  }
}

class FakeOrchestrator implements AIOrchestrator {
  final calls = <Map<String, Object?>>[];
  final List<Object> script; // AIReply or an error to throw
  final List<Object> heard; // Transcript or an error
  final bool voiceWorks;
  final Set<String> voiceFailsFor; // pieces the natural voice cannot say
  Completer<void>? gate; // when set, replies wait for it (a slow connection)
  final spoken = <Map<String, String?>>[];
  FakeOrchestrator(this.script, {this.heard = const [], this.voiceWorks = true, this.voiceFailsFor = const {}});
  @override
  Future<AIReply> send({required String text, required String languageCode, String? sessionId, String? imageBase64, bool byVoice = false, Map<String, dynamic>? state}) async {
    calls.add({'text': text, 'lang': languageCode, 'session': sessionId, 'image': imageBase64, 'voice': byVoice, 'state': state});
    if (gate != null) await gate!.future;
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

  Completer<void>? voiceGate; // when set, the natural voice waits for it (a slow voice)
  @override
  Future<Uint8List> speak({required String text, String? languageCode}) async {
    spoken.add({'text': text, 'lang': languageCode});
    if (voiceGate != null) await voiceGate!.future;
    if (!voiceWorks || voiceFailsFor.contains(text)) throw Exception('voice busy');
    return Uint8List.fromList(utf8.encode(text)); // the 'audio' says which piece it is

  }

  final submitted = <Map<String, Object?>>[];
  final List<Object> submitScript = []; // reference string or an error
  @override
  Future<String> submitAction(KmAction action, {List<String> photoUrls = const []}) async {
    submitted.add({'path': action.path, 'body': action.body, 'photos': photoUrls});
    final next = submitScript.isEmpty ? 'KM-1001' : submitScript.removeAt(0);
    if (next is String) return next;
    throw next;
  }
}

class FakePhotos implements PhotoUploader {
  final uploads = <Uint8List>[];
  @override
  Future<String?> upload(Uint8List jpeg) async {
    uploads.add(jpeg);
    return 'https://res.cloudinary.com/x/leaf.jpg';
  }
}

KmAction labourCard({String id = 'a1', int workers = 4}) => KmAction(
  id: id,
  kind: 'submit',
  service: 'LABOUR',
  details: [const MapEntry('task', 'WEEDING'), MapEntry('workers', '$workers'), const MapEntry('startDate', '2026-12-10')],
  path: '/labour-requests',
  body: {'taskType': 'WEEDING', 'labourersRequired': workers, 'preferredStartDate': '2026-12-10'},
);

final voice = RecordedAudio(Uint8List.fromList(List.filled(4000, 1)), 'audio/m4a');

Future<AIAssistantNotifier> build(
  FakeOrchestrator orch, {
  FakeRecorder? rec,
  FakePlayer? player,
  AppLanguage lang = AppLanguage.english,
  FakeTts? tts,
  FakePhotos? photos,
  FakeLive? live,
  Duration voiceWait = const Duration(seconds: 8),
}) async {
  final n = AIAssistantNotifier(tts ?? FakeTts(), rec ?? FakeRecorder(), player ?? FakePlayer(), orch, photos ?? FakePhotos(),
      currentLanguage: lang, live: live, voiceWait: voiceWait);
  await Future<void>.delayed(Duration.zero); // let init + greeting finish
  return n;
}

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 1));

/// The colour an icon button's icon is actually drawn in.
Color? iconColor(WidgetTester tester, String key) => tester
    .widget<RichText>(find.descendant(of: find.byKey(Key(key)), matching: find.byType(RichText)))
    .text
    .style
    ?.color;

/// A common phone screen (360 x 780 points), instead of the short 800 x 600 test default.
void phoneScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(1080, 2340);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

/// Scrolls the KM 360 chat until [text] is on screen.
Future<void> scrollToText(WidgetTester tester, String text) => tester.scrollUntilVisible(
      find.text(text),
      200,
      scrollable: find.descendant(of: find.byType(ListView), matching: find.byType(Scrollable)).first,
    );

/// The farmer taps the keyboard button to type.
Future<void> openKeyboard(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('km360_keyboard')));
  await tester.pumpAndSettle();
}

/// Long enough to be voiced in three pieces.
const longReply = 'Apply 2.5 kg urea per acre. Water the field twice a week, in the early morning. '
    'Spray neem oil in the evening when the wind is low. Check the leaves daily for spots. '
    'Pull out the weeds by hand before the rain.';

void main() {
  test('greets once, in the app language, with the natural voice', () async {
    final orch = FakeOrchestrator([]);
    final player = FakePlayer();
    final n = await build(orch, lang: AppLanguage.telugu, player: player);
    expect(n.state.messages.length, 1);
    expect(n.state.messages.first.text, contains('KM 360'));
    expect(n.state.messages.first.text, contains('నమస్కారం'));
    final pieces = speechChunks(n.state.messages.first.text);
    expect(orch.spoken.map((m) => m['lang']).toSet(), {'te'});
    expect(player.played.map(utf8.decode).toList(), pieces, reason: 'the greeting is said once, piece by piece');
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
    final greetingPieces = speechChunks(n.state.messages.first.text).length;
    expect(player.played, hasLength(greetingPieces + 1)); // greeting + reply
    expect(tts.spoken, isEmpty, reason: 'the robotic phone voice is only a fallback');
  });

  test('a reply is voiced in up to three pieces: a short first one, then the rest', () {
    expect(speechChunks('Water the field.'), ['Water the field.']);
    expect(speechChunks('Apply 2.5 kg urea per acre. Water twice a week. Spray neem oil in the evening. Check the leaves daily.'),
        ['Apply 2.5 kg urea per acre.', 'Water twice a week. Spray neem oil in the evening. Check the leaves daily.'],
        reason: '"2.5" is not a sentence end; the rest is short enough for one piece');
    expect(speechChunks(longReply), [
      'Apply 2.5 kg urea per acre.',
      'Water the field twice a week, in the early morning. Spray neem oil in the evening when the wind is low.',
      'Check the leaves daily for spots. Pull out the weeds by hand before the rain.',
    ]);
    expect(speechChunks('Namaste! I am KM 360. Ask me anything.'), ['Namaste! I am KM 360.', 'Ask me anything.'],
        reason: 'a greeting word alone is joined to the next sentence');
    // A short greeting is said on its own: the farmer hears KM 360 about 2-4 seconds sooner.
    expect(speechChunks('నమస్కారం రామ్ గారు. మీ వరి పంట ఆకులు పసుపు రంగులోకి మారడానికి పోషకాల లోపం ఉండవచ్చు.').first,
        'నమస్కారం రామ్ గారు.');
    // A long first sentence: its first phrase goes first, and nothing is lost.
    const longFirst = 'My dear farmer friend, the leaves turn yellow because the soil lacks nitrogen after the heavy rain. Apply urea.';
    expect(speechChunks(longFirst), [
      'My dear farmer friend,',
      'the leaves turn yellow because the soil lacks nitrogen after the heavy rain. Apply urea.',
    ]);
    expect(speechChunks('This one long sentence, with no other sentence after it at all, should start with its first phrase'),
        ['This one long sentence,', 'with no other sentence after it at all, should start with its first phrase']);
    final long = List.generate(9, (i) => 'Sentence number ${i + 1} is here.').join(' ');
    final pieces = speechChunks(long);
    expect(pieces, hasLength(3));
    expect(pieces.first, 'Sentence number 1 is here.');
    expect(pieces.join(' '), long, reason: 'nothing is lost or reordered');
    expect(speechChunks('మీ పత్తికి యూరియా వేయండి. రెండు రోజుల తర్వాత నీరు పెట్టండి.'),
        ['మీ పత్తికి యూరియా వేయండి.', 'రెండు రోజుల తర్వాత నీరు పెట్టండి.']);
    expect(speechChunks('कपास के खेत में आज पानी दीजिए। फिर दो दिन बाद खाद डालिए।'), ['कपास के खेत में आज पानी दीजिए।', 'फिर दो दिन बाद खाद डालिए।'],
        reason: 'the Hindi danda ends a sentence');
  });

  test('all pieces are asked for at once and played in order', () async {
    const reply = longReply;
    final player = FakePlayer();
    final tts = FakeTts();
    final orch = FakeOrchestrator([const AIReply(reply: reply, languageCode: 'en')]);
    final n = await build(orch, player: player, tts: tts);
    final before = orch.spoken.length;
    await n.sendText('What should I do for my cotton?');
    final asked = orch.spoken.sublist(before).map((m) => m['text']).toList();
    expect(asked, speechChunks(reply));
    expect(speechChunks(reply), hasLength(3));
    expect(player.played.skip(player.played.length - 3).map(utf8.decode).toList(), speechChunks(reply));
    expect(tts.spoken, isEmpty);
    expect(n.state.state, AIAssistantState.readyToListen);
  });

  test('if the natural voice fails part way, the phone voice says the rest', () async {
    const reply = longReply;
    final pieces = speechChunks(reply);
    final player = FakePlayer();
    final tts = FakeTts();
    final orch = FakeOrchestrator([const AIReply(reply: reply, languageCode: 'en')], voiceFailsFor: {pieces[1]});
    final n = await build(orch, player: player, tts: tts);
    final playedBefore = player.played.length;
    await n.sendText('What should I do for my cotton?');
    expect(player.played.skip(playedBefore).map(utf8.decode).toList(), [pieces[0]]);
    expect(tts.spoken.single, '${pieces[1]} ${pieces[2]}', reason: 'nothing is skipped and nothing is said twice');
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

  test('a guest has no saved conversation, so the crop and stage are sent back each turn', () async {
    const st = {'activeCrop': 'Cotton', 'stage': 'flowering', 'updatedAt': '2026-12-16T06:00:00.000Z'};
    final orch = FakeOrchestrator([
      const AIReply(reply: 'మీ పత్తి ఏ దశలో ఉంది?', state: {'activeCrop': 'Cotton', 'updatedAt': '2026-12-16T05:59:00.000Z'}),
      const AIReply(reply: 'సరే.', state: st),
      const AIReply(reply: 'పూత దశలో…', state: st),
    ]);
    final n = await build(orch);
    await n.sendText('నా పత్తి పంట గురించి చెప్పు');
    await n.sendText('ఇప్పుడు పూలు వస్తున్నాయి');
    await n.sendText('ఇప్పుడు ఏ ఎరువు వేయాలి?');
    expect(orch.calls[0]['state'], isNull);
    expect((orch.calls[1]['state'] as Map)['activeCrop'], 'Cotton');
    expect(orch.calls[2]['state'], st);
  });

  test('a saved conversation keeps its state on the server: the app sends none', () async {
    final orch = FakeOrchestrator([
      const AIReply(reply: 'ఏ దశ?', sessionId: 'sess-1', state: {'activeCrop': 'Cotton'}),
      const AIReply(reply: 'సరే.', sessionId: 'sess-1'),
    ]);
    final n = await build(orch);
    await n.sendText('నా పత్తి పంట గురించి చెప్పు');
    await n.sendText('ఇప్పుడు పూలు వస్తున్నాయి');
    expect(orch.calls[1]['session'], 'sess-1');
    expect(orch.calls[1]['state'], isNull);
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

  test('voice: the recording is transcribed, sent as the farmer said it, and the mic stays off after the answer', () async {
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
    expect(rec.starts, 1, reason: 'KM 360 does not start listening by itself after it answers');
    expect(n.state.state, AIAssistantState.readyToListen);
  });

  test('speed: the answer shows when its voice is ready, so text and voice come together', () async {
    final orch = FakeOrchestrator([const AIReply(reply: 'Give water every two days.')]);
    final player = FakePlayer();
    final n = await build(orch, player: player);
    final greetingClips = player.played.length;
    orch.voiceGate = Completer<void>();
    unawaited(n.sendText('When should I water chilli?'));
    await settle();
    expect(n.state.messages.any((m) => m.text == 'Give water every two days.'), isFalse, reason: 'held back until its voice is ready');
    expect(n.state.state, AIAssistantState.processing, reason: 'KM 360 still shows it is thinking');
    orch.voiceGate!.complete();
    await settle();
    expect(n.state.messages.last.text, 'Give water every two days.');
    expect(player.played.length, greetingClips + 1, reason: 'the voice starts as the text appears');
  });

  test('speed: a slow voice does not hold the answer back for long', () async {
    final orch = FakeOrchestrator([const AIReply(reply: 'Give water every two days.')]);
    final n = await build(orch, voiceWait: const Duration(milliseconds: 30));
    orch.voiceGate = Completer<void>(); // the voice never comes
    unawaited(n.sendText('When should I water chilli?'));
    await Future<void>.delayed(const Duration(milliseconds: 80));
    expect(n.state.messages.last.text, 'Give water every two days.');
  });

  test('credits: "Hear again" replays the voice already made instead of asking the server again', () async {
    final orch = FakeOrchestrator([const AIReply(reply: 'Give water every two days.')]);
    final player = FakePlayer();
    final n = await build(orch, player: player);
    await n.sendText('When should I water chilli?');
    await settle();
    final asked = orch.spoken.length;
    final played = player.played.length;
    await n.sayAgain('Give water every two days.');
    await settle();
    expect(orch.spoken.length, asked, reason: 'no new voice request');
    expect(player.played.length, played + 1, reason: 'the same clip is played again');
  });

  test('language: English words do not switch KM 360 out of Telugu; Kannada does', () async {
    final orch = FakeOrchestrator(
      [const AIReply(reply: 'Yes I can.', languageCode: 'en'), const AIReply(reply: 'ಹೌದು', languageCode: 'kn')],
      heard: [const Transcript('Can you talk in Telugu?', languageCode: 'en')],
    );
    final n = await build(orch, rec: FakeRecorder(next: voice), lang: AppLanguage.telugu);
    await n.startListening();
    await n.stopListening();
    await settle();
    expect(orch.calls.single['lang'], 'te', reason: 'asked for a Telugu answer');
    expect(n.talkLanguage, AppLanguage.telugu, reason: 'labels and the next question stay in Telugu');
    await n.sendText('ನನ್ನ ಟೊಮೇಟೊ ಗಿಡದ ಎಲೆಗಳು');
    await settle();
    expect(n.talkLanguage, AppLanguage.kannada, reason: 'a Kannada speaker is still followed into Kannada');

    // With the app set to English, English answers stay English.
    final en = FakeOrchestrator([const AIReply(reply: 'ok', languageCode: 'en')]);
    final m = await build(en, lang: AppLanguage.english);
    await m.sendText('How much urea for cotton?');
    await settle();
    expect(m.talkLanguage, AppLanguage.english);
  });

  test('voice: the phone hears the words as they are spoken and KM 360 answers without uploading the audio', () async {
    final rec = FakeRecorder(next: voice);
    final live = FakeLive(); // a phone: it gives the voice level itself
    final orch = FakeOrchestrator([const AIReply(reply: 'నీళ్ళు రెండు రోజులకు ఒకసారి ఇవ్వండి.')]);
    final n = await build(orch, rec: rec, live: live, lang: AppLanguage.telugu);
    await n.startListening();
    expect(rec.starts, 0, reason: 'the phone listens itself; the recorder would fight it for the mic');
    expect(live.locales.single, 'te-IN');
    final levels = <double>[];
    n.voiceLevel.addListener(() => levels.add(n.voiceLevel.value));
    live.level!(0.7);
    expect(levels, [0.7], reason: 'the voice level drives the waves');
    live.say('మిరపకు ఎప్పుడు');
    expect(n.state.partialTranscript, 'మిరపకు ఎప్పుడు');
    expect(n.state.state, AIAssistantState.listening);
    live.say('మిరపకు ఎప్పుడు నీళ్ళు పెట్టాలి', done: true); // the farmer paused
    await settle();
    expect(orch.transcribed, isEmpty);
    expect(orch.calls.single['text'], 'మిరపకు ఎప్పుడు నీళ్ళు పెట్టాలి');
    expect(n.state.messages.firstWhere((m) => m.isUser).byVoice, isTrue);
    expect(live.locales.length, 1, reason: 'the mic stays off after the answer until the farmer taps it');
    expect(n.state.state, AIAssistantState.readyToListen);
  });

  test('voice: tapping stop sends the words heard so far', () async {
    final live = FakeLive();
    final orch = FakeOrchestrator([const AIReply(reply: 'ok')]);
    final n = await build(orch, live: live);
    await n.startListening();
    live.say('how much urea for paddy');
    await n.stopListening();
    await settle();
    expect(live.stops, 1);
    expect(orch.calls.single['text'], 'how much urea for paddy');
  });

  test('voice: when the phone cannot make out the words, the recording goes to the server', () async {
    final rec = FakeRecorder(next: voice);
    final live = FakeLive(reportsLevel: false); // a browser: the recorder runs alongside
    final orch = FakeOrchestrator([const AIReply(reply: 'ok')], heard: [const Transcript('ಮಳೆ ಯಾವಾಗ', languageCode: 'kn')]);
    final n = await build(orch, rec: rec, live: live);
    await n.startListening();
    expect(rec.starts, 1);
    live.say('', done: true); // the browser gave up early
    expect(n.state.state, AIAssistantState.listening, reason: 'the recorder is still listening');
    rec.autoStop!();
    await settle();
    expect(orch.transcribed, hasLength(1));
    expect(orch.calls.single['text'], 'ಮಳೆ ಯಾವಾಗ');
  });

  test('voice: a phone without speech recognition records instead', () async {
    final rec = FakeRecorder(next: voice);
    final orch = FakeOrchestrator([const AIReply(reply: 'ok')], heard: [const Transcript('hello there', languageCode: 'en')]);
    final n = await build(orch, rec: rec, live: FakeLive(available: false));
    await n.startListening();
    expect(rec.starts, 1);
    await n.stopListening();
    await settle();
    expect(orch.calls.single['text'], 'hello there');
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
    phoneScreen(tester);
    final orch = FakeOrchestrator([const AIReply(reply: 'For 2 acres of Cotton (Vegetative): Urea 275 kg.')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await scrollToText(tester, 'Crop');
    expect(find.text('Crop'), findsOneWidget); // shortcut tiles before the first question

    await openKeyboard(tester);
    await tester.enterText(find.byKey(const Key('km360_input')), 'Which fertilizer for 2 acres of cotton at vegetative stage?');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();

    expect(orch.calls.single['text'], 'Which fertilizer for 2 acres of cotton at vegetative stage?');
    expect(find.text('For 2 acres of Cotton (Vegetative): Urea 275 kg.'), findsOneWidget);
    expect(find.text('Crop'), findsNothing);
  });

  testWidgets('screen: voice first - camera left, the big mic in the middle, keyboard right', (tester) async {
    phoneScreen(tester);
    final recorder = FakeRecorder();
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(recorder),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(FakeOrchestrator([])),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('km360_input')), findsNothing, reason: 'no text box until the farmer asks to type');
    double x(String key) => tester.getCenter(find.byKey(Key(key))).dx;
    final screenMiddle = tester.getSize(find.byType(AIAssistantScreen)).width / 2;
    expect(x('km360_voice'), closeTo(screenMiddle, 1), reason: 'the mic is in the middle');
    expect(x('km360_photo'), lessThan(x('km360_voice')), reason: 'camera on the left');
    expect(x('km360_keyboard'), greaterThan(x('km360_voice')), reason: 'keyboard on the right');
    expect(tester.getSize(find.byKey(const Key('km360_voice'))).width,
        greaterThan(tester.getSize(find.byKey(const Key('km360_photo'))).width), reason: 'the mic is the big button');
    final photoColor = iconColor(tester, 'km360_photo');

    await tester.tap(find.byKey(const Key('km360_voice')));
    // The mic ripples while listening, so wait a moment instead of for stillness.
    await tester.pump(const Duration(seconds: 1));
    expect(recorder.starts, 1, reason: 'the mic starts listening in one tap');
    expect(find.byIcon(Icons.stop_rounded), findsOneWidget);
    expect(find.byKey(const Key('km360_waves')), findsOneWidget, reason: 'voice waves while listening');
    expect(find.text('Listening… speak now'), findsWidgets);
    expect(tester.widget<IconButton>(find.byKey(const Key('km360_photo'))).onPressed, isNull);
    expect(iconColor(tester, 'km360_photo'), isNot(photoColor), reason: 'the camera looks disabled while KM 360 listens');
    await tester.tap(find.byKey(const Key('km360_voice'))); // stop: nothing was said
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('km360_waves')), findsNothing);

    await openKeyboard(tester);
    expect(tester.widget<TextField>(find.byKey(const Key('km360_input'))).focusNode!.hasFocus, isTrue,
        reason: 'the keyboard button opens the text box, ready to type in');
    expect(find.byKey(const Key('km360_send')), findsOneWidget);
    // The mic in the text box goes back to speaking.
    await tester.tap(find.byKey(const Key('km360_voice')));
    await tester.pump(const Duration(seconds: 1));
    expect(recorder.starts, 2);
    expect(find.byKey(const Key('km360_input')), findsNothing);
    expect(find.byKey(const Key('km360_waves')), findsOneWidget);
  });

  testWidgets('screen: the farmer\'s words and voice waves show while they talk, and are answered at once', (tester) async {
    phoneScreen(tester);
    final live = FakeLive(reportsLevel: false); // like a browser: the recorder gives the waves
    final recorder = FakeRecorder();
    final orch = FakeOrchestrator([const AIReply(reply: 'పత్తికి యూరియా వేయండి.')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(recorder),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        liveSpeechProvider.overrideWithValue(live),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('AI వ్యవసాయ సహాయకుడు'), findsOneWidget, reason: 'KM 360 starts in Telugu');

    await tester.tap(find.byKey(const Key('km360_voice')));
    await tester.pump(const Duration(milliseconds: 300));
    expect(live.locales.single, 'te-IN', reason: 'it listens for Telugu');
    expect(recorder.starts, 1, reason: 'a browser gives no voice level, so the recorder runs alongside');
    recorder.level!(0.8);
    live.say('పత్తికి ఏ');
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.descendant(of: find.byType(ListView), matching: find.text('పత్తికి ఏ')), findsOneWidget,
        reason: 'words appear in the chat as the farmer talks');
    expect(tester.getCenter(find.byKey(const Key('km360_waves'))), tester.getCenter(find.byKey(const Key('km360_voice'))),
        reason: 'the voice waves ring the mic');
    live.say('పత్తికి ఏ ఎరువు వేయాలి');
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('పత్తికి ఏ ఎరువు వేయాలి'), findsOneWidget);

    recorder.autoStop!(); // the farmer paused
    await tester.pumpAndSettle();
    expect(orch.transcribed, isEmpty, reason: 'no upload and server transcription: the words were already heard');
    expect(orch.calls.single['text'], 'పత్తికి ఏ ఎరువు వేయాలి');
    expect(recorder.starts, 1, reason: 'the mic stays off after the answer');
    expect(find.byIcon(Icons.mic_rounded), findsOneWidget);
    expect(find.byKey(const Key('km360_waves')), findsNothing);
    expect(find.byWidgetPredicate((w) => w is SelectableText && w.data == 'పత్తికి యూరియా వేయండి.'), findsOneWidget);
  });

  testWidgets('screen: Back goes home even when KM 360 was opened directly (link or browser refresh)', (tester) async {
    phoneScreen(tester);
    Future<GoRouter> open(String start, {bool pushFromHome = false}) async {
      final router = GoRouter(initialLocation: start, routes: [
        GoRoute(path: '/home', builder: (_, __) => const Scaffold(body: Text('HOME'))),
        GoRoute(path: '/ai-assistant', builder: (_, __) => const AIAssistantScreen()),
      ]);
      await tester.pumpWidget(ProviderScope(
        overrides: [
          ttsProvider.overrideWithValue(FakeTts()),
          voiceRecorderProvider.overrideWithValue(FakeRecorder()),
          speechPlayerProvider.overrideWithValue(FakePlayer()),
          aiOrchestratorProvider.overrideWithValue(FakeOrchestrator([])),
          photoUploaderProvider.overrideWithValue(FakePhotos()),
          km360LanguageProvider.overrideWithValue(AppLanguage.english),
          liveSpeechProvider.overrideWithValue(null),
          km360OnlineProvider.overrideWithValue(true),
        ],
        child: MaterialApp.router(routerConfig: router),
      ));
      await tester.pumpAndSettle();
      if (pushFromHome) {
        router.push('/ai-assistant');
        await tester.pumpAndSettle();
      }
      return router;
    }

    // Opened straight at KM 360: nothing to pop, so Back goes home instead of doing nothing.
    final direct = await open('/ai-assistant');
    await tester.tap(find.byKey(const Key('km360_back')));
    await tester.pumpAndSettle();
    expect(find.text('HOME'), findsOneWidget);
    expect(direct.routerDelegate.currentConfiguration.uri.path, '/home');

    // Opened from home: Back returns to it.
    await tester.pumpWidget(const SizedBox());
    final pushed = await open('/home', pushFromHome: true);
    expect(find.byType(AIAssistantScreen), findsOneWidget);
    await tester.tap(find.byKey(const Key('km360_back')));
    await tester.pumpAndSettle();
    expect(find.text('HOME'), findsOneWidget);
    expect(find.byType(AIAssistantScreen), findsNothing);
    expect(pushed.routerDelegate.currentConfiguration.uri.path, '/home');
  });

  testWidgets('screen: "Hear again" says a KM 360 reply once more', (tester) async {
    phoneScreen(tester);
    const reply = 'For 2 acres of Cotton (Vegetative): Urea 275 kg.';
    final orch = FakeOrchestrator([const AIReply(reply: reply), const AIReply(reply: reply)]);
    final player = FakePlayer();
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(player),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await openKeyboard(tester);
    await tester.enterText(find.byKey(const Key('km360_input')), 'Fertilizer for cotton?');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('km360_input')), 'And for paddy?');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const Key('km360_input'))).focusNode!.hasFocus, isTrue,
        reason: 'after sending with the keyboard, the farmer can type the next answer straight away');
    final before = player.played.length;
    await tester.tap(find.byKey(const Key('km360_replay')).last);
    await tester.pumpAndSettle();
    expect(player.played.skip(before).map(utf8.decode).toList(), [reply]);
  });

  testWidgets('screen: a new card is scrolled fully into view, ready to confirm', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([
      const AIReply(reply: 'Paddy needs standing water for the first weeks. Keep about five centimetres of water.'),
      const AIReply(reply: 'Weeding twice, at twenty and forty days, keeps the crop strong and the yield good.'),
      AIReply(reply: 'I have filled in your request. Please check the card.', actions: [labourCard()]),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await openKeyboard(tester);
    for (final q in ['How much water for paddy?', 'When should I weed?', 'I need 4 workers for weeding tomorrow']) {
      await tester.enterText(find.byKey(const Key('km360_input')), q);
      await tester.testTextInput.receiveAction(TextInputAction.send);
      await tester.pumpAndSettle();
    }
    expect(find.byKey(const Key('km360_action_confirm')).hitTestable(), findsOneWidget,
        reason: 'the farmer sees the Confirm button without scrolling');
    final list = tester.state<ScrollableState>(find.descendant(of: find.byType(ListView), matching: find.byType(Scrollable)).first);
    expect(list.position.pixels, closeTo(list.position.maxScrollExtent, 1));

    // Scrolled up to read an earlier answer: the chat is not pulled back down when the screen
    // changes size (here the farmer switches to the big mic).
    await tester.drag(find.byType(ListView), const Offset(0, 300));
    await tester.pumpAndSettle();
    final reading = list.position.pixels;
    expect(reading, lessThan(list.position.maxScrollExtent - 100));
    await tester.tap(find.byKey(const Key('km360_voice')));
    await tester.pump(const Duration(seconds: 1));
    expect(list.position.pixels, closeTo(reading, 1));
  });

  testWidgets('screen: the text box stays ready while KM 360 thinks, and nothing typed is lost', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([const AIReply(reply: 'Which work: weeding, sowing or harvesting?'), const AIReply(reply: 'How many workers?')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await openKeyboard(tester);
    orch.gate = Completer<void>();
    await tester.enterText(find.byKey(const Key('km360_input')), 'I need workers');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump(const Duration(milliseconds: 300)); // KM 360 is still thinking
    final box = tester.widget<TextField>(find.byKey(const Key('km360_input')));
    expect(box.focusNode!.hasFocus, isTrue, reason: 'the keyboard stays up while KM 360 thinks');

    await tester.enterText(find.byKey(const Key('km360_input')), 'weeding');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump();
    expect(find.text('weeding'), findsOneWidget, reason: 'sending waits; the typed answer is kept, not thrown away');
    expect(orch.calls, hasLength(1));

    orch.gate!.complete();
    orch.gate = null;
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const Key('km360_input'))).focusNode!.hasFocus, isTrue);
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pumpAndSettle();
    expect(orch.calls.map((c) => c['text']).toList(), ['I need workers', 'weeding']);
  });

  testWidgets('screen: the Crop tile asks the crop model in the app language', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([const AIReply(reply: 'I need a few details first: soil nitrogen…')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await scrollToText(tester, 'Crop');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Crop'));
    await tester.pumpAndSettle();
    expect(orch.calls.single['text'], 'Which crop should I grow?');
    expect(find.byKey(const Key('km360_status')), findsOneWidget);
  });

  // ---------------------------------------------------------------- one front door: request cards

  test('yes / no words in all four languages', () {
    for (final y in ['yes', 'Yes, send it', 'avunu', 'అవును', 'సరే అండి', 'haan ji', 'हाँ', 'ठीक है', 'houdu', 'ಹೌದು', 'ok']) {
      expect(answerToCard(y), isTrue, reason: y);
    }
    for (final n in ['no', 'cancel', 'vaddu', 'వద్దు', 'nahi', 'नहीं', 'beda', 'ಬೇಡ', 'no wait']) {
      expect(answerToCard(n), isFalse, reason: n);
    }
    for (final other in ['make it 6 workers', 'what is the weather', 'yes but from monday please only', '']) {
      expect(answerToCard(other), isNull, reason: other);
    }
  });

  test('a request comes as a card and nothing is sent until the farmer confirms', () async {
    final orch = FakeOrchestrator([AIReply(reply: 'Please check the card.', actions: [labourCard()])]);
    final n = await build(orch);
    await n.sendText('I need 4 workers for weeding tomorrow');
    final card = n.state.messages.last;
    expect(card.action?.service, 'LABOUR');
    expect(card.actionStatus, ActionStatus.waiting);
    expect(orch.submitted, isEmpty);

    await n.confirmAction('a1');
    expect(orch.submitted.single['path'], '/labour-requests');
    expect((orch.submitted.single['body'] as Map)['labourersRequired'], 4);
    final sent = n.state.messages.firstWhere((m) => m.action?.id == 'a1');
    expect(sent.actionStatus, ActionStatus.sent);
    expect(sent.reference, 'KM-1001');
    expect(n.state.messages.last.text, contains('request has been sent'));

    await n.confirmAction('a1'); // a second tap files nothing again
    expect(orch.submitted, hasLength(1));
  });

  test('saying "avunu" to a waiting card sends it, in Telugu, without asking the server', () async {
    final orch = FakeOrchestrator([AIReply(reply: 'కార్డ్ చూడండి.', languageCode: 'te', actions: [labourCard()])]);
    final n = await build(orch, lang: AppLanguage.telugu);
    await n.sendText('రేపు కలుపు తీయడానికి 4 కూలీలు కావాలి');
    await n.sendText('అవును');
    expect(orch.calls, hasLength(1));
    expect(orch.submitted, hasLength(1));
    expect(n.state.messages.last.text, contains('పంపాను'));
  });

  test('"vaddu" cancels the card and nothing is sent', () async {
    final orch = FakeOrchestrator([AIReply(reply: 'Check the card.', actions: [labourCard()])]);
    final n = await build(orch);
    await n.sendText('4 workers for weeding tomorrow');
    await n.sendText('vaddu');
    expect(orch.submitted, isEmpty);
    expect(n.state.messages.firstWhere((m) => m.action != null).actionStatus, ActionStatus.cancelled);
    expect(n.state.messages.last.text, contains('what to change'));
  });

  test('a change goes to KM 360, and the new card replaces the old one', () async {
    final orch = FakeOrchestrator([
      AIReply(reply: 'Check the card.', actions: [labourCard()]),
      AIReply(reply: 'Updated to 6 workers.', actions: [labourCard(id: 'a2', workers: 6)]),
    ]);
    final n = await build(orch);
    await n.sendText('4 workers for weeding tomorrow');
    await n.sendText('make it 6 workers');
    expect(orch.calls, hasLength(2));
    final cards = n.state.messages.where((m) => m.action != null).toList();
    expect(cards.first.actionStatus, ActionStatus.replaced);
    expect(cards.last.actionStatus, ActionStatus.waiting);
    await n.sendText('yes');
    expect((orch.submitted.single['body'] as Map)['labourersRequired'], 6);
  });

  test('the leaf photo from the chat goes with a disease help request', () async {
    const disease = KmAction(
      id: 'd1', kind: 'submit', service: 'DISEASE_HELP', path: '/disease-requests',
      body: {'cropType': 'Chilli', 'symptomDescription': 'curling', 'photos': []}, attachPhoto: true,
    );
    final photos = FakePhotos();
    final orch = FakeOrchestrator([
      const AIReply(reply: 'The photo check was not sure.'),
      const AIReply(reply: 'Check the card.', actions: [disease]),
    ]);
    final n = await build(orch, photos: photos);
    await n.sendText('', photo: Uint8List.fromList([1, 2, 3]));
    await n.sendText('send it to an expert');
    await n.confirmAction('d1');
    expect(photos.uploads.single, [1, 2, 3]);
    expect(orch.submitted.single['photos'], ['https://res.cloudinary.com/x/leaf.jpg']);
  });

  test('when sending fails the card says so, and "yes" tries again', () async {
    final orch = FakeOrchestrator([AIReply(reply: 'Check the card.', actions: [labourCard()])]);
    orch.submitScript.add(Exception('HTTP 401'));
    final n = await build(orch);
    await n.sendText('4 workers for weeding tomorrow');
    await n.confirmAction('a1');
    expect(n.state.messages.firstWhere((m) => m.action != null).actionStatus, ActionStatus.failed);
    expect(n.state.messages.last.text, contains('sign in'));
    await n.sendText('yes');
    expect(orch.submitted, hasLength(2));
    expect(n.state.messages.firstWhere((m) => m.action != null).actionStatus, ActionStatus.sent);
  });

  test('a server action outside the allowed services is never shown', () {
    expect(KmAction.fromJson({'id': 'x', 'kind': 'delete', 'service': 'LABOUR'}), isNull);
    expect(KmAction.fromJson('nonsense'), isNull);
  });

  testWidgets('screen: the card shows the request in Telugu and Confirm sends it', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([AIReply(reply: 'కార్డ్ చూడండి.', languageCode: 'te', actions: [labourCard()])]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await openKeyboard(tester);
    await tester.enterText(find.byKey(const Key('km360_input')), 'రేపు 4 కూలీలు కావాలి');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();

    expect(find.text('కూలీల కోసం అభ్యర్థన'), findsOneWidget);
    expect(find.text('కలుపు తీయడం'), findsOneWidget);
    expect(orch.submitted, isEmpty);
    await tester.ensureVisible(find.byKey(const Key('km360_action_confirm')));
    await tester.tap(find.byKey(const Key('km360_action_confirm')));
    await tester.pumpAndSettle();
    expect(orch.submitted, hasLength(1));
    expect(find.textContaining('పంపబడింది'), findsOneWidget);
    expect(find.byKey(const Key('km360_action_confirm')), findsNothing);
  });

  testWidgets('screen: an app section card has an Open button', (tester) async {
    phoneScreen(tester);
    const open = KmAction(id: 'o1', kind: 'open', service: 'MACHINERY', route: '/farm-machinery/list');
    final orch = FakeOrchestrator([const AIReply(reply: 'Two tractors are free near you.', actions: [open])]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    await openKeyboard(tester);
    await tester.enterText(find.byKey(const Key('km360_input')), 'I need a tractor');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();
    expect(find.text('Farm machinery'), findsOneWidget);
    expect(find.byKey(const Key('km360_action_open')), findsOneWidget);
    expect(find.byKey(const Key('km360_action_confirm')), findsNothing);
  });

  testWidgets('screen: a leaf photo shows as the photo, and the answer is marked "Analysis result"', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([const AIReply(reply: 'This looks like nitrogen deficiency.')]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    // A 1x1 PNG, as if picked from the camera.
    final leaf = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
    final container = ProviderScope.containerOf(tester.element(find.byType(AIAssistantScreen)));
    await tester.runAsync(() => container.read(aiAssistantProvider.notifier).sendText('', photo: leaf));
    await tester.pumpAndSettle();

    expect(container.read(aiAssistantProvider).messages[1].photo, leaf, reason: 'the chat keeps the photo to show it');
    expect(find.byWidgetPredicate((w) => w is Image && w.image is MemoryImage), findsOneWidget);
    expect(find.text('Please check this photo of my crop.'), findsNothing, reason: 'no filler caption under the photo');
    expect(find.text('Analysis result'), findsOneWidget);
    expect(find.text('This looks like nitrogen deficiency.'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, 2000)); // back to the top
    await tester.pumpAndSettle();
    expect(find.text('Today'), findsOneWidget);
  });

  group('KM 360 language choice', () {
    test('starts in Telugu, and a saved choice comes back next time', () async {
      SharedPreferences.setMockInitialValues({});
      final first = Km360LanguageNotifier();
      await settle();
      expect(first.state, AppLanguage.telugu);
      await first.choose(AppLanguage.hindi);
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString(Km360LanguageNotifier.prefKey), 'hi');

      final next = Km360LanguageNotifier();
      await settle();
      expect(next.state, AppLanguage.hindi);
    });

    test('a saved language KM 360 does not offer (Kannada) keeps Telugu', () async {
      SharedPreferences.setMockInitialValues({Km360LanguageNotifier.prefKey: 'kn'});
      final n = Km360LanguageNotifier();
      await settle();
      expect(n.state, AppLanguage.telugu);
    });

    test('a new language mid-conversation keeps the conversation and is used for the next question', () async {
      final orch = FakeOrchestrator([const AIReply(reply: 'పత్తికి యూరియా వేయండి.'), const AIReply(reply: 'कपास में यूरिया डालिए।')]);
      final n = await build(orch, lang: AppLanguage.telugu);
      await n.sendText('పత్తికి ఎరువు?');
      await settle();
      final before = n.state.messages.length;
      n.updateLanguage(AppLanguage.hindi);
      expect(n.state.messages.length, before);
      await n.sendText('aur dhaan ke liye?');
      await settle();
      expect(orch.calls.last['lang'], 'hi');
    });
  });

  testWidgets('screen: the farmer picks हिंदी in the header; the welcome changes and the choice is kept', (tester) async {
    phoneScreen(tester);
    SharedPreferences.setMockInitialValues({});
    final player = FakePlayer();
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(player),
        aiOrchestratorProvider.overrideWithValue(FakeOrchestrator([])),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(true),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.descendant(of: find.byKey(const Key('km360_language')), matching: find.text('తెలుగు')), findsOneWidget);
    expect(find.textContaining('నమస్కారం'), findsWidgets);

    await tester.tap(find.byKey(const Key('km360_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('km360_language_hi')));
    await tester.pumpAndSettle();

    expect(find.descendant(of: find.byKey(const Key('km360_language')), matching: find.text('हिंदी')), findsOneWidget);
    expect(find.textContaining('नमस्ते'), findsWidgets);
    expect(find.textContaining('నమస్కారం'), findsNothing);
    expect(player.played.map(utf8.decode).join(' '), contains('नमस्ते'), reason: 'the new welcome is said aloud too');
    expect((await SharedPreferences.getInstance()).getString(Km360LanguageNotifier.prefKey), 'hi');
  });

  group('KM 360 voice engine', () {
    test('a spoken question is marked as voice for the server; a typed one is not', () async {
      final live = FakeLive();
      final orch = FakeOrchestrator([const AIReply(reply: 'ఏ పంటకు?'), const AIReply(reply: 'సరే.')]);
      final n = await build(orch, live: live, lang: AppLanguage.telugu);
      await n.startListening();
      live.say('నా పంటకు యూరియా ఎంత', done: true);
      await settle();
      await n.sendText('పత్తికి');
      await settle();
      expect(orch.calls.map((c) => c['voice']).toList(), [true, false]);
    });

    test('asking again while KM 360 thinks drops the old answer and answers the new question', () async {
      final live = FakeLive();
      final orch = FakeOrchestrator([const AIReply(reply: 'OLD answer'), const AIReply(reply: 'NEW answer')]);
      orch.gate = Completer<void>();
      final n = await build(orch, live: live, lang: AppLanguage.telugu);
      unawaited(n.sendText('వరికి ఎరువు'));
      await settle();
      expect(n.state.state, AIAssistantState.processing);
      await n.startListening(); // the mic works while KM 360 thinks
      expect(n.state.state, AIAssistantState.listening);
      live.say('కాదు, పత్తికి ఎరువు', done: true);
      await settle();
      orch.gate!.complete();
      await settle();
      await settle();
      final replies = n.state.messages.where((m) => !m.isUser && !m.isNotice).map((m) => m.text).toList();
      expect(replies, isNot(contains('OLD answer')));
      expect(replies.last, 'NEW answer');
      expect(n.metrics.recent.first.interrupted, isTrue, reason: 'the dropped turn is counted as interrupted');
    });

    test('stopping KM 360 while it speaks: the state is "stopped" and the turn is counted as interrupted', () async {
      final player = FakePlayer()..holdUntilStopped = true;
      final orch = FakeOrchestrator([const AIReply(reply: 'పత్తికి యూరియా వేయండి.')]);
      final n = await build(orch, player: player, lang: AppLanguage.telugu);
      unawaited(n.sendText('పత్తికి ఎరువు?'));
      await settle();
      await settle();
      expect(n.state.state, AIAssistantState.aiSpeaking);
      n.stopSpeaking();
      await settle();
      expect(n.state.state, AIAssistantState.interrupted);
      expect(n.metrics.recent.last.interrupted, isTrue);
    });

    test('no internet: the mic does not open and KM 360 says why', () async {
      final live = FakeLive();
      final orch = FakeOrchestrator([]);
      final n = await build(orch, live: live, lang: AppLanguage.telugu);
      n.online = false;
      await n.startListening();
      expect(live.locales, isEmpty);
      expect(n.state.messages.last.isNotice, isTrue);
      expect(n.state.messages.last.text, contains('ఇంటర్నెట్'));
    });

    test('every voice turn is timed: mic, words, answer and first sound, without the words themselves', () async {
      var t = DateTime(2026, 12, 16, 10);
      final metrics = VoiceMetrics(clock: () => t = t.add(const Duration(milliseconds: 100)));
      final live = FakeLive();
      final orch = FakeOrchestrator([const AIReply(reply: 'రెండు రోజులకు ఒకసారి నీళ్ళు ఇవ్వండి.')]);
      final n = AIAssistantNotifier(FakeTts(), FakeRecorder(), FakePlayer(), orch, FakePhotos(),
          currentLanguage: AppLanguage.telugu, live: live, metrics: metrics);
      await settle();
      await n.startListening();
      live.say('మిరపకు నీళ్ళు');
      live.say('మిరపకు నీళ్ళు ఎప్పుడు', done: true);
      await settle();
      await settle();
      final turn = metrics.recent.single.toJson();
      for (final k in ['micOpenMs', 'endpointMs', 'transcriptMs', 'answerMs', 'voiceMs', 'firstSoundMs', 'totalMs']) {
        expect(turn[k], isA<int>(), reason: k);
      }
      expect(turn['mode'], 'voice');
      expect(turn['transcriptBy'], 'phone');
      expect(turn.containsKey('failure'), isFalse);
      expect(turn.values.whereType<String>().any((v) => v.contains('మిరప')), isFalse, reason: 'no farmer words in the timings');
    });

    test('a turn that ends with nothing heard is counted as a failure', () async {
      final live = FakeLive();
      final n = await build(FakeOrchestrator([]), live: live);
      await n.startListening();
      live.say('', done: true);
      await settle();
      expect(n.metrics.recent.single.failure, 'notHeard');
    });
  });

  testWidgets('screen: with no internet the header says so, and typed words stay in the box', (tester) async {
    phoneScreen(tester);
    final orch = FakeOrchestrator([]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ttsProvider.overrideWithValue(FakeTts()),
        voiceRecorderProvider.overrideWithValue(FakeRecorder()),
        speechPlayerProvider.overrideWithValue(FakePlayer()),
        aiOrchestratorProvider.overrideWithValue(orch),
        photoUploaderProvider.overrideWithValue(FakePhotos()),
        km360LanguageProvider.overrideWithValue(AppLanguage.english),
        liveSpeechProvider.overrideWithValue(null),
        km360OnlineProvider.overrideWithValue(false),
      ],
      child: const MaterialApp(home: AIAssistantScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('No internet'), findsOneWidget);
    await openKeyboard(tester);
    await tester.enterText(find.byKey(const Key('km360_input')), 'Urea for cotton?');
    await tester.tap(find.byKey(const Key('km360_send')));
    await tester.pumpAndSettle();
    expect(orch.calls, isEmpty);
    expect(tester.widget<TextField>(find.byKey(const Key('km360_input'))).controller!.text, 'Urea for cotton?');
  });
}
