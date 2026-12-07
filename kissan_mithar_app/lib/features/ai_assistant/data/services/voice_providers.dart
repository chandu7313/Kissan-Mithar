import 'dart:async';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:speech_to_text/speech_to_text.dart';
import '../../domain/services/voice_service_interface.dart';

class LocalTTSProvider implements TTSProvider {
  final FlutterTts _flutterTts = FlutterTts();
  Function()? _onCompletion;

  @override
  Future<void> init() async {
    await _flutterTts.setLanguage("en-US");
    await _flutterTts.setSpeechRate(0.5);
    await _flutterTts.setVolume(1.0);
    await _flutterTts.setPitch(1.0);

    _flutterTts.setCompletionHandler(() {
      if (_onCompletion != null) {
        _onCompletion!();
      }
    });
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
  void setOnProgressCallback(Function(String text, int startOffset, int endOffset, String word)? callback) {
    _flutterTts.setProgressHandler(callback ?? (text, startOffset, endOffset, word) {});
  }
}

/// Real speech recognition on the device (the farmer's own words, never a canned sentence).
class DeviceSTTProvider implements STTProvider {
  final SpeechToText _speech = SpeechToText();
  Function(String text)? _onResult;
  String _heard = '';
  bool _delivered = true;

  @override
  bool get isListening => _speech.isListening;

  @override
  Future<bool> init() async {
    try {
      return await _speech.initialize(
        onStatus: (s) {
          if (s == 'done' || s == 'notListening') _deliver();
        },
        onError: (_) => _deliver(),
      );
    } catch (_) {
      return false;
    }
  }

  /// Hands the transcript over exactly once per listening session.
  void _deliver() {
    if (_delivered) return;
    _delivered = true;
    _onResult?.call(_heard.trim());
  }

  @override
  Future<void> startListening({required Function(String text) onResult, String? languageCode}) async {
    _onResult = onResult;
    _heard = '';
    _delivered = false;
    try {
      await _speech.listen(
        localeId: languageCode?.replaceAll('-', '_'),
        listenFor: const Duration(seconds: 30),
        pauseFor: const Duration(seconds: 4),
        onResult: (r) {
          _heard = r.recognizedWords;
          if (r.finalResult) _deliver();
        },
      );
    } catch (_) {
      _deliver();
    }
  }

  @override
  Future<void> stopListening() async {
    await _speech.stop();
    _deliver();
  }
}
