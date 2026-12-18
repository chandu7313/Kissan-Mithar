import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/error/failures.dart';
import '../../../core/voice/voice_guide.dart';
import '../../../core/voice/voice_prompts.g.dart';
import '../../../core/voice/voice_say_api.dart';
import '../../ai_assistant/data/services/voice_providers.dart';
import '../../ai_assistant/domain/services/voice_service_interface.dart';
import '../data/onboarding_api.dart';

enum NamePhase { starting, ready, listening, understanding, confirm, typing, saving, done }

enum NameProblem { micNeeded, micBlocked, notUnderstood, offline, failed, saveFailed, invalidTyped }

/// One word of a name: letters with their vowel signs, or an initial with a dot ("K.", "కె.").
final RegExp _nameWord = RegExp(r"^(?:\p{L}\p{M}*\.|[\p{L}\p{M}][\p{L}\p{M}'-]*)$", unicode: true);

/// A person's name as the server accepts it: 2 to 60 characters, at most five words, letters only.
bool looksLikeName(String value) {
  final words = value.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  final text = words.join(' ');
  return text.length >= 2 && text.length <= 60 && words.length <= 5 && words.every(_nameWord.hasMatch);
}

/// "Is your name {name}?" in [lang], as the voice says it.
String nameConfirmSentence(String lang, String name) =>
    (VoicePromptTexts.templates['name.confirm']?[lang] ?? '{name}?').replaceAll('{name}', name);

/// The name step: the guide asks, the phone listens (by itself when the microphone is already
/// allowed), the server picks out the name, the farmer confirms it, and only then it is saved.
/// "Say again" throws the heard name away. Typing is offered after two names that did not work,
/// or when the microphone cannot be used.
class NameStepController extends ChangeNotifier {
  NameStepController({
    required this.lang,
    required VoiceGuide guide,
    required VoiceRecorder recorder,
    required OnboardingApi api,
    required VoiceSayApi sayApi,
    required MicPermission mic,
    required Future<void> Function(String name) onSaved,
  }) : _guide = guide,
       _recorder = recorder,
       _api = api,
       _sayApi = sayApi,
       _mic = mic,
       _onSaved = onSaved;

  /// A name is said in a few seconds; the recording stops by itself after this long.
  static const Duration maxListen = Duration(seconds: 10);

  /// When understanding the name takes longer than this, the guide says "One moment...".
  static const Duration processingPromptAfter = Duration(milliseconds: 1500);

  final String lang;
  final VoiceGuide _guide;
  final VoiceRecorder _recorder;
  final OnboardingApi _api;
  final VoiceSayApi _sayApi;
  final MicPermission _mic;
  final Future<void> Function(String name) _onSaved;

  NamePhase phase = NamePhase.starting;
  NameProblem? problem;

  /// The name the server heard, waiting for the farmer's yes.
  HeardName? heard;

  /// Names that did not work (not understood, or the farmer said it was wrong).
  int failures = 0;

  /// How loud the farmer is (0 to 1) and how much of [maxListen] has gone, while listening.
  double level = 0;
  double progress = 0;

  /// The words the guide said last (always shown as text too).
  String voiceText = '';

  /// The first-run step after the name (LOCATION), or null when onboarding is complete.
  String? nextStep;

  bool _micRefused = false;
  bool _disposed = false;
  int _listenRun = 0;
  DateTime _listenStarted = DateTime.now();

  bool get canType => failures >= 2 || _micRefused || problem == NameProblem.micBlocked;

  void _update({NamePhase? phase, NameProblem? problem, bool clearProblem = false}) {
    if (phase != null) this.phase = phase;
    if (clearProblem) this.problem = null;
    if (problem != null) this.problem = problem;
    if (!_disposed) notifyListeners();
  }

  Future<bool> _say(List<VoiceLine> lines) {
    voiceText = lines.map((l) => l.words).join(' ');
    if (!_disposed) notifyListeners();
    return _guide.say(lines, owner: this);
  }

  /// Opens the step: "say your name", then listening when the microphone is already allowed.
  Future<void> start() async {
    _update(phase: NamePhase.starting, clearProblem: true);
    final finished = await _say([VoiceLine.prompt('name.prompt', lang)]);
    if (finished && !_disposed && phase == NamePhase.starting) await _listenIfAllowed();
  }

  Future<void> _listenIfAllowed() async {
    final access = await _mic.check();
    if (_disposed) return;
    if (access == MicAccess.granted) return listen();
    _update(
      phase: NamePhase.ready,
      problem: access == MicAccess.blocked ? NameProblem.micBlocked : NameProblem.micNeeded,
    );
    await _say([VoiceLine.prompt('name.mic_needed', lang)]);
  }

  /// The microphone button: starts listening (asking for the microphone the first time).
  Future<void> listen() async {
    if (_disposed ||
        phase == NamePhase.listening ||
        phase == NamePhase.understanding ||
        phase == NamePhase.saving ||
        phase == NamePhase.done) {
      return;
    }
    if (problem == NameProblem.micBlocked) {
      // Only the phone's Settings can allow it now.
      await _mic.openSettings();
      return;
    }
    await _guide.stop(owner: this); // never record the guide's own voice
    final run = ++_listenRun;
    heard = null;
    level = 0;
    progress = 0;
    _listenStarted = DateTime.now();
    _update(phase: NamePhase.listening, clearProblem: true);
    final started = await _recorder.start(
      onAutoStop: () => unawaited(finishListening()),
      onLevel: (value) {
        if (run != _listenRun || phase != NamePhase.listening) return;
        level = value;
        final gone = DateTime.now().difference(_listenStarted).inMilliseconds;
        progress = (gone / maxListen.inMilliseconds).clamp(0.0, 1.0);
        if (!_disposed) notifyListeners();
      },
    );
    if (run != _listenRun || _disposed) {
      // Left the screen, or the app went to the background, while the microphone opened.
      if (started) await _recorder.cancel();
      return;
    }
    if (!started) {
      _micRefused = true;
      final access = await _mic.check();
      if (_disposed) return;
      _update(
        phase: NamePhase.ready,
        problem: access == MicAccess.blocked ? NameProblem.micBlocked : NameProblem.micNeeded,
      );
      await _say([VoiceLine.prompt('name.mic_needed', lang)]);
    }
  }

  /// "Stop", or the farmer went quiet: the recording goes to the server once.
  Future<void> finishListening() async {
    if (phase != NamePhase.listening) return;
    final run = _listenRun;
    level = 0;
    _update(phase: NamePhase.understanding);
    final audio = await _recorder.stop();
    if (_disposed || run != _listenRun || phase != NamePhase.understanding) return;
    if (audio == null) return _notUnderstood();

    // "One moment, understanding your name", only when the server takes a while.
    final slow = Timer(processingPromptAfter, () {
      if (!_disposed && run == _listenRun && phase == NamePhase.understanding) {
        unawaited(_say([VoiceLine.prompt('name.processing', lang)]));
      }
    });
    final HeardName result;
    try {
      result = await _api.hearName(audio, lang);
    } on NetworkFailure {
      slow.cancel();
      if (_disposed || run != _listenRun) return;
      _update(phase: NamePhase.ready, problem: NameProblem.offline);
      await _say([VoiceLine.prompt('network.offline', lang)]);
      return;
    } catch (_) {
      slow.cancel();
      if (_disposed || run != _listenRun) return;
      _update(phase: NamePhase.ready, problem: NameProblem.failed);
      await _say([VoiceLine.prompt('name.not_understood', lang)]);
      return;
    }
    slow.cancel();
    if (_disposed || run != _listenRun || phase != NamePhase.understanding) return;
    if (!result.ok) return _notUnderstood();

    heard = result;
    _update(phase: NamePhase.confirm, clearProblem: true);
    await _sayConfirm(result);
  }

  Future<void> _notUnderstood() async {
    failures++;
    _update(phase: NamePhase.ready, problem: NameProblem.notUnderstood);
    final finished = await _say([VoiceLine.prompt('name.not_understood', lang)]);
    // Asks once more by itself, as a person would; after that the farmer taps (or types).
    if (finished && !_disposed && phase == NamePhase.ready && problem == NameProblem.notUnderstood && failures < 2) {
      await listen();
    }
  }

  /// "Is your name Ramulu Goud?" in the server's voice; the bundled "Is this your name?" when
  /// that cannot be fetched (the name is on screen either way).
  Future<void> _sayConfirm(HeardName result) async {
    final name = result.name!;
    voiceText = nameConfirmSentence(lang, name);
    if (!_disposed) notifyListeners();
    final audio = await _sayApi.say('name.confirm', lang, {'name': name});
    if (_disposed || phase != NamePhase.confirm || !identical(heard, result)) return;
    await _say([
      if (audio != null)
        VoiceLine.audio(audio, lang, text: nameConfirmSentence(lang, name))
      else
        VoiceLine.prompt('name.confirm_generic', lang),
    ]);
  }

  /// "Yes": the name heard is saved.
  Future<void> confirm() async {
    final result = heard;
    if (phase != NamePhase.confirm || result == null || !result.ok) return;
    await _save(result.name!, result.nameLatin, 'VOICE');
  }

  /// "Say again": the name heard is thrown away and the farmer is asked again.
  Future<void> sayAgain() async {
    if (phase != NamePhase.confirm && phase != NamePhase.ready) return;
    if (phase == NamePhase.confirm) failures++;
    await _askAgain();
  }

  /// From typing back to saying the name.
  Future<void> speakInstead() async {
    if (phase != NamePhase.typing) return;
    await _askAgain();
  }

  Future<void> _askAgain() async {
    heard = null;
    _update(phase: NamePhase.starting, clearProblem: true);
    final finished = await _say([VoiceLine.prompt('name.prompt', lang)]);
    if (finished && !_disposed && phase == NamePhase.starting) await _listenIfAllowed();
  }

  Future<void> typeInstead() async {
    if (phase == NamePhase.saving || phase == NamePhase.done) return;
    _listenRun++;
    if (_recorder.isRecording) await _recorder.cancel();
    heard = null;
    _update(phase: NamePhase.typing, clearProblem: true);
    await _say([VoiceLine.prompt('name.type_prompt', lang)]);
  }

  /// The typed name: saved as typed (typing it and tapping Save is the farmer's confirmation).
  Future<void> submitTyped(String text) async {
    if (phase != NamePhase.typing) return;
    final value = text.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (!looksLikeName(value)) {
      _update(problem: NameProblem.invalidTyped);
      return;
    }
    await _save(value, null, 'TYPED');
  }

  Future<void> _save(String value, String? latin, String source) async {
    final back = phase;
    await _guide.stop(owner: this);
    _update(phase: NamePhase.saving, clearProblem: true);
    try {
      nextStep = await _api.saveName(value: value, latin: latin, source: source);
    } on NetworkFailure {
      _update(phase: back, problem: NameProblem.offline);
      await _say([VoiceLine.prompt('network.offline', lang)]);
      return;
    } on Failure catch (failure) {
      if (failure.code == 'NAME_INVALID') {
        if (back == NamePhase.typing) {
          _update(phase: back, problem: NameProblem.invalidTyped);
        } else {
          heard = null;
          await _notUnderstood();
        }
        return;
      }
      _update(phase: back, problem: NameProblem.saveFailed);
      return;
    } catch (_) {
      _update(phase: back, problem: NameProblem.saveFailed);
      return;
    }
    // Saved on the server: this phone learns it too, even if the screen has already closed.
    await _onSaved(value);
    // "Thank you, your name is saved", said as the next screen opens.
    _guide.carryOver(VoiceLine.prompt('name.confirmed', lang));
    _update(phase: NamePhase.done);
  }

  /// "Listen again" (not while the microphone is on: it would hear the guide).
  Future<void> replay() async {
    if (phase == NamePhase.listening || phase == NamePhase.understanding) return;
    await _guide.replay(owner: this);
  }

  /// The app went to the background: nothing is recorded there.
  Future<void> pause() async {
    await _guide.stop(owner: this);
    if (phase == NamePhase.listening) {
      _listenRun++;
      await _recorder.cancel();
      _update(phase: NamePhase.ready, clearProblem: true);
    }
  }

  /// Back from the phone's Settings: the microphone may be allowed now.
  Future<void> recheckMic() async {
    if (phase != NamePhase.ready || problem != NameProblem.micBlocked) return;
    final access = await _mic.check();
    if (_disposed || access == MicAccess.blocked) return;
    _micRefused = false;
    _update(clearProblem: true);
    if (access == MicAccess.granted) await listen();
  }

  @override
  void dispose() {
    _disposed = true;
    _listenRun++;
    if (_recorder.isRecording) unawaited(_recorder.cancel());
    unawaited(_guide.stop(owner: this));
    super.dispose();
  }
}

/// The recorder for names (one for the app; it stops by itself after [NameStepController.maxListen]).
final nameRecorderProvider = Provider<VoiceRecorder>(
  (ref) => DeviceVoiceRecorder(maxLength: NameStepController.maxListen),
);
