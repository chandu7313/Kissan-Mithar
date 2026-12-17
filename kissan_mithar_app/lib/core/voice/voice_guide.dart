import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'audio_voice_player.dart';
import 'voice_prompts.g.dart';

/// One thing the voice guide says.
@immutable
class VoiceLine {
  /// A clip bundled with the app: [prompt] (a key of [VoicePromptTexts.prompts]) in [lang].
  const VoiceLine.prompt(String this.prompt, this.lang, {this.tag}) : audio = null, text = null;

  /// Audio the server voiced (MP3), such as the farmer's own name read back; [text] is its words.
  const VoiceLine.audio(Uint8List this.audio, this.lang, {required String this.text, this.tag}) : prompt = null;

  final String? prompt;
  final Uint8List? audio;
  final String lang;
  final String? text;

  /// What the screen lights up while this line is heard (a language card), or null.
  final String? tag;

  /// The words of this line, as shown on screen.
  String get words => text ?? VoicePromptTexts.prompts[prompt]?[lang] ?? '';
}

/// Plays one line at a time.
abstract class VoicePlayer {
  /// Plays [line] to its end. [onStarted] runs when the sound actually starts.
  /// True when it played to the end; false when there is no such clip, it could not play,
  /// or [stop] was called.
  Future<bool> play(VoiceLine line, {void Function()? onStarted});

  Future<void> stop();
}

/// The voice that guides the farmer through a screen. It says the screen's lines one after
/// another and reports which line is being heard ([tag]) only while its sound plays, so a screen
/// can light up what is being named. It can be replayed, and muted (remembered on the phone).
///
/// A screen speaks as an "owner"; only the current owner's [stop] or [replay] does anything, so a
/// screen closing never cuts off the next screen's voice.
class VoiceGuide extends ChangeNotifier {
  VoiceGuide({required VoicePlayer player}) : _player = player {
    unawaited(_loadMuted());
  }

  static const String mutedKey = 'voice_guide_muted';

  final VoicePlayer _player;
  bool _muted = false;
  bool _speaking = false;
  String? _tag;
  Object? _owner;
  List<VoiceLine> _lines = const [];
  int _run = 0;
  bool _disposed = false;
  VoiceLine? _carry;
  DateTime? _carryAt;

  /// How long a carried-over line waits for the next screen.
  static const Duration carryFor = Duration(seconds: 30);

  bool get muted => _muted;

  /// True while lines are being said.
  bool get speaking => _speaking;

  /// The tag of the line being heard right now (null between lines and when silent).
  String? get tag => _tag;

  Future<void> _loadMuted() async {
    try {
      final saved = (await SharedPreferences.getInstance()).getBool(mutedKey) ?? false;
      if (saved != _muted && !_disposed) {
        _muted = saved;
        notifyListeners();
      }
    } catch (_) {}
  }

  void _set({bool? speaking, String? tag, bool clearTag = false}) {
    if (_disposed) return;
    final newTag = clearTag ? null : (tag ?? _tag);
    final newSpeaking = speaking ?? _speaking;
    if (newTag == _tag && newSpeaking == _speaking) return;
    _tag = newTag;
    _speaking = newSpeaking;
    notifyListeners();
  }

  /// Says [lines] in order for [owner], stopping whatever was being said.
  /// True when it got to the end (a line without a clip is skipped; with the voice off nothing
  /// is said); false when it was stopped or replaced by other words before the end. A screen
  /// waits for true before it starts listening, so the microphone never hears the guide.
  Future<bool> say(List<VoiceLine> lines, {required Object owner}) async {
    final run = ++_run;
    _owner = owner;
    _lines = List.unmodifiable(lines);
    final carried = _takeCarry();
    final spoken = carried == null ? lines : [carried, ...lines];
    await _player.stop();
    if (run != _run) return false;
    if (_muted || spoken.isEmpty) {
      _set(speaking: false, clearTag: true);
      return true;
    }
    _set(speaking: true, clearTag: true);
    for (final line in spoken) {
      await _player.play(
        line,
        onStarted: () {
          if (run == _run) _set(tag: line.tag, clearTag: line.tag == null);
        },
      );
      if (run != _run) return false;
      _set(clearTag: true);
    }
    _set(speaking: false, clearTag: true);
    return true;
  }

  /// A line for the next screen to say first, as the app moves on ("Your number is verified"
  /// as the OTP screen closes). Dropped when nothing is said within [carryFor]; never replayed.
  void carryOver(VoiceLine line) {
    _carry = line;
    _carryAt = DateTime.now();
  }

  VoiceLine? _takeCarry() {
    final line = _carry;
    final at = _carryAt;
    _carry = null;
    _carryAt = null;
    if (line == null || at == null || DateTime.now().difference(at) > carryFor) return null;
    return line;
  }

  /// Says [owner]'s last lines again (unmuting: the farmer asked to hear them).
  Future<bool> replay({required Object owner}) async {
    if (_owner != owner || _lines.isEmpty) return false;
    if (_muted) await setMuted(false);
    return say(_lines, owner: owner);
  }

  /// Stops speaking. With [owner], only when that owner is the one speaking.
  Future<void> stop({Object? owner}) async {
    if (owner != null && owner != _owner) return;
    _run++;
    _set(speaking: false, clearTag: true);
    await _player.stop();
  }

  Future<void> setMuted(bool value) async {
    if (value == _muted) return;
    _muted = value;
    if (!_disposed) notifyListeners();
    if (value) await stop();
    try {
      await (await SharedPreferences.getInstance()).setBool(mutedKey, value);
    } catch (_) {}
  }

  @override
  void dispose() {
    _disposed = true;
    _run++;
    unawaited(_player.stop());
    super.dispose();
  }
}

/// The app's one voice guide (tests replace the player).
final voiceGuideProvider = ChangeNotifierProvider<VoiceGuide>((ref) {
  return VoiceGuide(player: AudioVoicePlayer());
});
