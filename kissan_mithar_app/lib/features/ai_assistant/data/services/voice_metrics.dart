import 'dart:convert';

import 'package:flutter/foundation.dart';

/// Timings of one KM 360 turn, from the farmer's tap to the end of the answer.
class VoiceTurn {
  VoiceTurn(this.started, {required this.byVoice});

  final DateTime started;
  final bool byVoice;

  /// The mic is open (phone recognition or the recorder started).
  DateTime? listening;

  /// The phone last heard new words: the farmer was still talking.
  DateTime? lastWords;

  /// Listening ended (the farmer paused or tapped stop).
  DateTime? speechEnd;

  /// The question is known: the phone's words, or the server's transcript.
  DateTime? heard;

  /// Words came from the server, not the phone.
  bool serverTranscript = false;

  /// KM 360's answer arrived.
  DateTime? reply;

  /// The farmer first heard the answer (natural or phone voice).
  DateTime? firstSound;

  /// The phone's own voice was used because the natural voice was not ready.
  bool phoneVoice = false;

  DateTime? ended;
  bool interrupted = false;
  String? failure;

  static int? _ms(DateTime? from, DateTime? to) =>
      from == null || to == null ? null : to.difference(from).inMilliseconds;

  /// Durations in milliseconds; a step that did not happen is left out.
  Map<String, Object> toJson() => {
    'mode': byVoice ? 'voice' : 'text',
    'micOpenMs': ?_ms(started, listening),
    'endpointMs': ?_ms(lastWords, speechEnd),
    'transcriptMs': ?_ms(speechEnd, heard),
    if (byVoice) 'transcriptBy': serverTranscript ? 'server' : 'phone',
    'answerMs': ?_ms(heard, reply),
    'voiceMs': ?_ms(reply, firstSound),
    'firstSoundMs': ?_ms(speechEnd ?? heard, firstSound),
    'totalMs': ?_ms(started, ended),
    if (phoneVoice) 'phoneVoice': true,
    if (interrupted) 'interrupted': true,
    'failure': ?failure,
  };
}

/// Measures every KM 360 turn so the voice can be tuned on real phones: each finished turn is
/// printed once as `[KM 360 voice] {...}` (see it with `adb logcat` or the browser console) and the
/// last few are kept. No words the farmer said are recorded.
class VoiceMetrics {
  VoiceMetrics({DateTime Function()? clock, this.keep = 20})
    : _now = clock ?? DateTime.now;

  final DateTime Function() _now;
  final int keep;

  /// Finished turns, oldest first.
  final List<VoiceTurn> recent = [];

  VoiceTurn? _turn;
  VoiceTurn? get current => _turn;

  /// The farmer tapped the mic, or sent a typed question. A turn still running is interrupted.
  void begin({required bool byVoice}) {
    if (_turn != null) interrupt();
    _turn = VoiceTurn(_now(), byVoice: byVoice);
  }

  void listening() => _turn?.listening ??= _now();
  void words() => _turn?.lastWords = _now();
  void speechEnd() => _turn?.speechEnd ??= _now();

  void heard({bool byServer = false}) {
    final t = _turn;
    if (t == null) return;
    t.heard ??= _now();
    t.serverTranscript = byServer;
  }

  void reply() => _turn?.reply ??= _now();

  /// The answer is first heard. Only counts once the answer has arrived (not the greeting).
  void sound({bool phoneVoice = false}) {
    final t = _turn;
    if (t == null || t.reply == null || t.firstSound != null) return;
    t.firstSound = _now();
    t.phoneVoice = phoneVoice;
  }

  /// The farmer cut KM 360 off (tapped stop, or asked again before the answer).
  void interrupt() {
    _turn?.interrupted = true;
    end();
  }

  void fail(String reason) {
    _turn?.failure = reason;
    end();
  }

  void end() {
    final t = _turn;
    if (t == null) return;
    _turn = null;
    t.ended = _now();
    recent.add(t);
    if (recent.length > keep) recent.removeAt(0);
    debugPrint('[KM 360 voice] ${jsonEncode(t.toJson())}');
  }
}
