import 'dart:typed_data';

/// The phone's own text-to-speech. Only a fallback: KM 360 normally speaks with the server's natural voice.
abstract class TTSProvider {
  Future<void> init();
  Future<void> speak(String text, {String? languageCode});
  Future<void> stop();
  void setOnProgressCallback(
    Function(String text, int startOffset, int endOffset, String word)?
    callback,
  );
  void setOnCompletionCallback(Function()? callback);
}

/// A voice note recorded on the phone.
class RecordedAudio {
  final Uint8List bytes;
  final String mimeType;
  const RecordedAudio(this.bytes, this.mimeType);
}

/// Records the farmer's voice. Stops by itself after a pause in speech, like a person waiting for
/// the other to finish.
abstract class VoiceRecorder {
  /// Asks for the microphone if needed. False when it is refused or there is none.
  Future<bool> start({required void Function() onAutoStop});

  /// The recording, or null when nothing usable was recorded (no speech, too short).
  Future<RecordedAudio?> stop();

  Future<void> cancel();
  bool get isRecording;
}

/// Plays KM 360's spoken reply (WAV bytes from the server).
abstract class SpeechPlayer {
  /// [onDone] runs once when playback finishes or is stopped.
  Future<void> play(Uint8List wav, {required void Function() onDone});
  Future<void> stop();
}

/// One KM 360 reply from the server.
class AIReply {
  final String reply;

  /// Conversation id to send with the next message so the server keeps the context.
  final String? sessionId;

  /// Language the reply is in ('te', 'kn', 'hi', 'en'): the farmer's own language, detected by the server.
  final String? languageCode;

  const AIReply({required this.reply, this.sessionId, this.languageCode});
}

/// What the farmer said in a voice note, and in which language.
class Transcript {
  final String text;
  final String? languageCode;
  const Transcript(this.text, {this.languageCode});
}

abstract class AIOrchestrator {
  /// Sends one farmer message (and optional leaf photo) to KM 360. Throws when there is no usable reply.
  Future<AIReply> send({
    required String text,
    required String languageCode,
    String? sessionId,
    String? imageBase64,
  });

  /// Farmer's voice note to text; the server detects the language. Throws when it cannot listen.
  Future<Transcript> transcribe({
    required RecordedAudio audio,
    required String languageCode,
  });

  /// KM 360's reply as natural speech (WAV). Throws when the voice is not available.
  Future<Uint8List> speak({required String text, String? languageCode});
}
