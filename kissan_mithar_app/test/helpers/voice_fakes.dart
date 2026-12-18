import 'dart:async';
import 'dart:typed_data';

import 'package:kissan_mithar/core/error/failures.dart';
import 'package:kissan_mithar/core/voice/voice_guide.dart';
import 'package:kissan_mithar/core/voice/voice_say_api.dart';
import 'package:kissan_mithar/features/ai_assistant/domain/services/voice_service_interface.dart';
import 'package:kissan_mithar/features/onboarding/data/onboarding_api.dart';

String lineId(VoiceLine line) => line.prompt != null ? '${line.prompt}.${line.lang}' : 'audio.${line.lang}';

/// A player the test drives: each line "plays" until the test ends it with [end].
class ScriptedPlayer implements VoicePlayer {
  final played = <String>[];
  final Set<String> missing = {};
  Completer<bool>? _current;
  void Function()? _onStarted;

  @override
  Future<bool> play(VoiceLine line, {void Function()? onStarted}) {
    played.add(lineId(line));
    if (missing.contains(lineId(line))) return Future.value(false);
    _current = Completer<bool>();
    _onStarted = onStarted;
    return _current!.future;
  }

  /// The sound of the current line begins.
  void start() => _onStarted?.call();

  /// The current line plays to its end.
  void end() {
    _current?.complete(true);
    _current = null;
  }

  bool get busy => _current != null && !_current!.isCompleted;

  @override
  Future<void> stop() async {
    final line = _current;
    _current = null;
    if (line != null && !line.isCompleted) line.complete(false);
  }
}

/// Every line plays to its end at once.
class InstantPlayer implements VoicePlayer {
  final played = <String>[];

  @override
  Future<bool> play(VoiceLine line, {void Function()? onStarted}) async {
    played.add(lineId(line));
    onStarted?.call();
    return true;
  }

  @override
  Future<void> stop() async {}
}

class FakeRecorder implements VoiceRecorder {
  bool recording = false;
  bool allow = true;
  int starts = 0;
  int cancels = 0;
  RecordedAudio? next = RecordedAudio(Uint8List(4000), 'audio/m4a');
  void Function()? autoStop;

  @override
  bool get isRecording => recording;

  @override
  Future<bool> start({required void Function() onAutoStop, void Function(double level)? onLevel}) async {
    starts++;
    if (!allow) return false;
    recording = true;
    autoStop = onAutoStop;
    onLevel?.call(0.6);
    return true;
  }

  @override
  Future<RecordedAudio?> stop() async {
    if (!recording) return null;
    recording = false;
    return next;
  }

  @override
  Future<void> cancel() async {
    if (recording) cancels++;
    recording = false;
  }
}

/// The server: replies to /ai/name from [replies] (a HeardName, or a Failure to throw).
class FakeOnboardingApi implements OnboardingApi {
  final replies = <Object>[];
  final saved = <Map<String, String?>>[];
  int heardCalls = 0;
  Failure? saveError;

  @override
  Future<HeardName> hearName(RecordedAudio audio, String languageCode) async {
    heardCalls++;
    final reply = replies.removeAt(0);
    if (reply is Failure) throw reply;
    return reply as HeardName;
  }

  @override
  Future<String?> saveName({required String value, String? latin, required String source}) async {
    final error = saveError;
    if (error != null) {
      saveError = null;
      throw error;
    }
    saved.add({'value': value, 'latin': latin, 'source': source});
    return null;
  }
}

class FakeSayApi implements VoiceSayApi {
  Uint8List? audio = Uint8List.fromList([1, 2, 3]);
  final asked = <Map<String, String>>[];

  @override
  Future<Uint8List?> say(String template, String lang, Map<String, String> vars) async {
    asked.add(vars);
    return audio;
  }
}

class FakeMic implements MicPermission {
  MicAccess access = MicAccess.granted;
  int settingsOpened = 0;

  @override
  Future<MicAccess> check() async => access;

  @override
  Future<void> openSettings() async => settingsOpened++;
}
