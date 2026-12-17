import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_tts/flutter_tts.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';
import '../../domain/services/voice_service_interface.dart';
import '../../../../core/services/cloudinary_service.dart';

/// The phone's own voice. Used only when KM 360's natural voice cannot be fetched.
class LocalTTSProvider implements TTSProvider {
  final FlutterTts _flutterTts = FlutterTts();
  Function()? _onCompletion;

  @override
  Future<void> init() async {
    await _flutterTts.setLanguage("en-IN");
    await _flutterTts.setSpeechRate(0.45);
    await _flutterTts.setVolume(1.0);
    await _flutterTts.setPitch(1.0);

    _flutterTts.setCompletionHandler(() {
      if (_onCompletion != null) {
        _onCompletion!();
      }
    });
    // A voice that fails or is cut off also ends the speaking; otherwise KM 360 stays on
    // "Speaking… tap to stop" (seen in Chrome when the browser has no voice for the language).
    _flutterTts.setErrorHandler((_) => _onCompletion?.call());
    _flutterTts.setCancelHandler(() => _onCompletion?.call());
  }

  @override
  Future<void> speak(String text, {String? languageCode}) async {
    if (languageCode != null) {
      await _flutterTts.setLanguage(languageCode);
    }
    await _flutterTts.speak(text);
  }

  @override
  Future<void> stop() async {
    await _flutterTts.stop();
  }

  @override
  void setOnCompletionCallback(Function()? callback) {
    _onCompletion = callback;
  }

  @override
  void setOnProgressCallback(
    Function(String text, int startOffset, int endOffset, String word)?
    callback,
  ) {
    _flutterTts.setProgressHandler(
      callback ?? (text, startOffset, endOffset, word) {},
    );
  }
}

/// Records the farmer's voice as a small AAC file (quick to upload on a village connection) and stops
/// by itself once they pause after speaking, or if they never start.
/// In a browser there is no file to write to, so it records a WAV in memory instead.
class DeviceVoiceRecorder implements VoiceRecorder {
  /// [maxLength]: the recording stops by itself after this long (a name needs far less than a question).
  DeviceVoiceRecorder({this.maxLength = defaultMaxLength});

  final AudioRecorder _recorder = AudioRecorder();
  StreamSubscription<Amplitude>? _levels;
  Timer? _maxTimer;
  String? _path;
  bool _recording = false;
  bool _heardSpeech = false;
  DateTime _startedAt = DateTime.now();
  DateTime _lastSound = DateTime.now();

  /// Louder than this (dBFS) counts as speech.
  static const double speechLevel = -38;
  static const Duration pauseAfterSpeech = Duration(milliseconds: 1400);
  static const Duration waitForSpeech = Duration(seconds: 7);
  static const Duration defaultMaxLength = Duration(seconds: 60);
  final Duration maxLength;

  @override
  bool get isRecording => _recording;

  @override
  Future<bool> start({
    required void Function() onAutoStop,
    void Function(double level)? onLevel,
  }) async {
    try {
      if (!await _recorder.hasPermission()) return false;
      if (kIsWeb) {
        _path = null;
        await _recorder.start(
          const RecordConfig(
            encoder: AudioEncoder.wav,
            sampleRate: 16000,
            numChannels: 1,
          ),
          path: '',
        );
      } else {
        final dir = await getTemporaryDirectory();
        _path =
            '${dir.path}/km360_voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
        await _recorder.start(
          const RecordConfig(
            encoder: AudioEncoder.aacLc,
            sampleRate: 16000,
            numChannels: 1,
            bitRate: 48000,
          ),
          path: _path!,
        );
      }
      _recording = true;
      _heardSpeech = false;
      _startedAt = DateTime.now();
      _lastSound = _startedAt;

      var stopped = false;
      void autoStop() {
        if (stopped || !_recording) return;
        stopped = true;
        onAutoStop();
      }

      _levels = _recorder
          .onAmplitudeChanged(const Duration(milliseconds: 100))
          .listen((a) {
            // About -55 dBFS is a quiet room, -10 is loud speech close to the phone.
            onLevel?.call(((a.current + 55) / 45).clamp(0.0, 1.0));
            final now = DateTime.now();
            if (a.current > speechLevel) {
              _heardSpeech = true;
              _lastSound = now;
            } else if (_heardSpeech &&
                now.difference(_lastSound) > pauseAfterSpeech) {
              autoStop();
            } else if (!_heardSpeech &&
                now.difference(_startedAt) > waitForSpeech) {
              autoStop();
            }
          });
      _maxTimer = Timer(maxLength, autoStop);
      return true;
    } catch (_) {
      _recording = false;
      return false;
    }
  }

  Future<void> _halt() async {
    await _levels?.cancel();
    _levels = null;
    _maxTimer?.cancel();
    _maxTimer = null;
    _recording = false;
  }

  @override
  Future<RecordedAudio?> stop() async {
    if (!_recording) return null;
    await _halt();
    try {
      final path = await _recorder.stop() ?? _path;
      if (path == null || path.isEmpty || !_heardSpeech) return null;
      if (kIsWeb) {
        // The browser hands back an in-memory link to the WAV.
        final bytes = (await http.get(Uri.parse(path))).bodyBytes;
        // Under ~0.3 s of 16 kHz WAV is a tap, not a question.
        if (bytes.length < 10000) return null;
        return RecordedAudio(bytes, 'audio/wav');
      }
      final file = File(path);
      final bytes = await file.readAsBytes();
      unawaited(file.delete().catchError((_) => file));
      // Under ~0.3 s of AAC is a tap, not a question.
      if (bytes.length < 2000) return null;
      return RecordedAudio(bytes, 'audio/m4a');
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> cancel() async {
    if (!_recording) return;
    await _halt();
    try {
      await _recorder.cancel();
    } catch (_) {}
  }
}

/// The phone's (Android, iPhone) or browser's own speech recognition, for the farmer's words while
/// they talk. On a phone it also gives the voice level; a browser does not.
class DeviceLiveSpeech implements LiveSpeech {
  final SpeechToText _stt = SpeechToText();
  bool _ready = false;
  void Function(String words, bool done)? _onWords;
  String _words = '';
  bool _ended = true;

  @override
  bool get reportsLevel => !kIsWeb;

  void _end() {
    if (_ended) return;
    _ended = true;
    _onWords?.call(_words, true);
  }

  void _result(SpeechRecognitionResult r) {
    if (_ended) return;
    _words = r.recognizedWords;
    if (r.finalResult) {
      _end();
    } else {
      _onWords?.call(_words, false);
    }
  }

  /// A phone reports its own scale (Android about -2 to 10, iPhone decibels below 0); both become 0 to 1.
  static double _level(double v) =>
      (v < -5 ? (v + 50) / 45 : (v + 2) / 12).clamp(0.0, 1.0);

  @override
  Future<bool> start({
    required String localeId,
    required void Function(String words, bool done) onWords,
    void Function(double level)? onLevel,
  }) async {
    try {
      if (!_ready) {
        _ready = await _stt.initialize(
          onStatus: (s) {
            if (s == SpeechToText.doneStatus) _end();
          },
          onError: (_) => _end(),
          finalTimeout: const Duration(milliseconds: 700),
        );
        if (!_ready) return false;
      }
      final lang = localeId.split('-').first.toLowerCase();
      if (!kIsWeb) {
        // A phone without this language (some iPhones have no Telugu) records instead.
        final known = await _stt.locales();
        if (known.isNotEmpty &&
            !known.any((l) => l.localeId.toLowerCase().startsWith(lang))) {
          return false;
        }
      }
      _words = '';
      _ended = false;
      _onWords = onWords;
      await _stt.listen(
        onResult: _result,
        onSoundLevelChange: kIsWeb || onLevel == null
            ? null
            : (v) => onLevel(_level(v)),
        listenOptions: SpeechListenOptions(
          // A browser takes 'te-IN'; the phone plugins take 'te_IN'.
          localeId: kIsWeb ? localeId : localeId.replaceAll('-', '_'),
          listenFor: const Duration(seconds: 60),
          pauseFor: const Duration(milliseconds: 1500),
          partialResults: true,
          listenMode: ListenMode.dictation,
          cancelOnError: true,
        ),
      );
      return true;
    } catch (_) {
      _ended = true;
      _onWords = null;
      return false;
    }
  }

  @override
  Future<void> stop() async {
    try {
      await _stt.stop();
    } catch (_) {
      _end();
    }
  }

  @override
  Future<void> cancel() async {
    _ended = true;
    _onWords = null;
    try {
      await _stt.cancel();
    } catch (_) {}
  }
}

/// Plays KM 360's spoken replies.
class DeviceSpeechPlayer implements SpeechPlayer {
  final AudioPlayer _player = AudioPlayer();
  StreamSubscription<void>? _done;
  void Function()? _onDone;

  void _finish() {
    final cb = _onDone;
    _onDone = null;
    _done?.cancel();
    _done = null;
    cb?.call();
  }

  @override
  Future<void> play(Uint8List wav, {required void Function() onDone}) async {
    await stop();
    final Source source;
    if (kIsWeb) {
      // A browser has no files; it plays the bytes directly.
      source = BytesSource(wav, mimeType: 'audio/wav');
    } else {
      // A file plays the same on Android and iOS; in-memory bytes are not supported everywhere.
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/km360_reply.wav');
      await file.writeAsBytes(wav, flush: true);
      source = DeviceFileSource(file.path, mimeType: 'audio/wav');
    }
    _onDone = onDone;
    _done = _player.onPlayerComplete.listen((_) => _finish());
    await _player.play(source);
  }

  @override
  Future<void> stop() async {
    if (_onDone == null) return;
    try {
      await _player.stop();
    } catch (_) {}
    _finish();
  }
}

/// Uploads the chat's leaf photo (to the same image store the Disease Help screen uses).
class CloudinaryPhotoUploader implements PhotoUploader {
  @override
  Future<String?> upload(Uint8List jpeg) async {
    try {
      final dir = await getTemporaryDirectory();
      final file = File(
        '${dir.path}/km360_photo_${DateTime.now().millisecondsSinceEpoch}.jpg',
      );
      await file.writeAsBytes(jpeg, flush: true);
      final url = await CloudinaryService.uploadImage(file.path);
      unawaited(file.delete().catchError((_) => file));
      // A local path is no use to an expert: only an uploaded photo counts.
      return url.startsWith('https://') ? url : null;
    } catch (_) {
      return null;
    }
  }
}
