import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show debugPrint, kIsWeb;
import 'package:path_provider/path_provider.dart';

import 'voice_guide.dart';
import 'voice_library.dart';

/// Plays the voice guide: approved clips (bundled, or downloaded once when the server approved
/// newer audio; see [VoiceLibrary]) and MP3 the server voiced for this farmer. A clip that is not
/// approved is skipped without a sound; its words stay on screen.
class AudioVoicePlayer implements VoicePlayer {
  AudioVoicePlayer({this.maxLineLength = const Duration(seconds: 30), VoiceLibrary? library}) : _library = library;

  /// A line that has not finished by then counts as failed (a player that never reports the end).
  final Duration maxLineLength;
  VoiceLibrary? _library;

  VoiceLibrary get library => _library ??= appVoiceLibrary();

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
      final clip = await library.resolve(prompt, line.lang);
      if (clip == null) return null;
      if (clip.assetPath != null) return AssetSource(clip.assetPath!, mimeType: 'audio/mpeg');
      if (clip.filePath != null) return DeviceFileSource(clip.filePath!, mimeType: 'audio/mpeg');
      return BytesSource(clip.bytes!, mimeType: 'audio/mpeg');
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
