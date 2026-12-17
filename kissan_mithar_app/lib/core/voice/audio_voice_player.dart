import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show debugPrint, kIsWeb;
import 'package:flutter/services.dart' show rootBundle;
import 'package:path_provider/path_provider.dart';

import 'voice_guide.dart';

/// Plays the voice guide: clips bundled in assets/voice/ (listed in its manifest.json, so a clip
/// that was never made is skipped without trying), and MP3 the server voiced.
class AudioVoicePlayer implements VoicePlayer {
  AudioVoicePlayer({this.maxLineLength = const Duration(seconds: 30)});

  /// A line that has not finished by then counts as failed (a player that never reports the end).
  final Duration maxLineLength;

  static const String manifestAsset = 'assets/voice/manifest.json';
  static Future<Set<String>>? _bundled;

  /// Ids ("prompt.lang") of the clips bundled with this build.
  static Future<Set<String>> bundledClips() => _bundled ??= _readManifest();

  static Future<Set<String>> _readManifest() async {
    try {
      final manifest = jsonDecode(await rootBundle.loadString(manifestAsset));
      final clips = manifest is Map ? manifest['clips'] : null;
      return clips is Map ? clips.keys.map((k) => '$k').toSet() : <String>{};
    } catch (e) {
      debugPrint('[VoiceGuide] No voice clips in this build: $e');
      return <String>{};
    }
  }

  AudioPlayer? _player; // made on first use (no sound system is touched until then)
  Completer<bool>? _line;
  StreamSubscription<void>? _ended;
  Timer? _tooLong;

  void _finish(Completer<bool> line, bool heard) {
    if (!identical(_line, line)) return;
    _line = null;
    _tooLong?.cancel();
    _tooLong = null;
    unawaited(_ended?.cancel());
    _ended = null;
    if (!line.isCompleted) line.complete(heard);
  }

  Future<Source?> _source(VoiceLine line) async {
    final prompt = line.prompt;
    if (prompt != null) {
      final id = '$prompt.${line.lang}';
      if (!(await bundledClips()).contains(id)) return null;
      return AssetSource('voice/$id.mp3', mimeType: 'audio/mpeg');
    }
    final audio = line.audio;
    if (audio == null || audio.isEmpty) return null;
    // A browser plays the bytes; Android and iOS play a file the same way everywhere.
    if (kIsWeb) return BytesSource(audio, mimeType: 'audio/mpeg');
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/voice_guide_line.mp3');
    await file.writeAsBytes(audio, flush: true);
    return DeviceFileSource(file.path, mimeType: 'audio/mpeg');
  }

  @override
  Future<bool> play(VoiceLine line, {void Function()? onStarted}) async {
    await stop();
    final Source? source;
    try {
      source = await _source(line);
    } catch (_) {
      return false;
    }
    if (source == null) return false;

    final done = Completer<bool>();
    _line = done;
    try {
      final player = _player ??= AudioPlayer();
      _ended = player.onPlayerComplete.listen((_) => _finish(done, true));
      await player.play(source);
    } catch (e) {
      // No sound (a browser blocks sound until the first tap), or the clip could not be read.
      debugPrint('[VoiceGuide] Could not play ${line.prompt ?? 'audio'}: $e');
      _finish(done, false);
      return done.future;
    }
    if (done.isCompleted) {
      // Stopped while starting: make sure nothing keeps playing.
      try {
        await _player?.stop();
      } catch (_) {}
      return done.future;
    }
    onStarted?.call();
    _tooLong = Timer(maxLineLength, () => _finish(done, false));
    return done.future;
  }

  @override
  Future<void> stop() async {
    final line = _line;
    if (line == null) return;
    _finish(line, false);
    try {
      await _player?.stop();
    } catch (_) {}
  }
}
