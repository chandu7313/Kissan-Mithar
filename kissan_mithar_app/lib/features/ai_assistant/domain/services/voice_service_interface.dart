abstract class TTSProvider {
  Future<void> init();
  Future<void> speak(String text, {String? languageCode});
  Future<void> stop();
  void setOnProgressCallback(Function(String text, int startOffset, int endOffset, String word)? callback);
  void setOnCompletionCallback(Function()? callback);
}

abstract class STTProvider {
  /// False when the device has no speech recognition or the farmer refused the microphone.
  Future<bool> init();

  /// [onResult] gets the final transcript, or '' when nothing was heard.
  Future<void> startListening({required Function(String text) onResult, String? languageCode});
  Future<void> stopListening();
  bool get isListening;
}

/// One KM 360 reply from the server.
class AIReply {
  final String reply;

  /// Conversation id to send with the next message so the server keeps the context.
  final String? sessionId;

  const AIReply({required this.reply, this.sessionId});
}

abstract class AIOrchestrator {
  /// Sends one farmer message (and optional leaf photo) to KM 360. Throws when there is no usable reply.
  Future<AIReply> send({
    required String text,
    required String languageCode,
    String? sessionId,
    String? imageBase64,
  });
}
