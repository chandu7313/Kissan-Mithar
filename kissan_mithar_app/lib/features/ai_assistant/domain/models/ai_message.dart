class AIMessage {
  final String text;
  final bool isUser;
  final DateTime timestamp;

  /// The farmer attached a leaf photo to this message.
  final bool hasPhoto;

  /// A local notice (no connection, voice unavailable), not an answer from KM 360.
  final bool isNotice;

  AIMessage({
    required this.text,
    required this.isUser,
    required this.timestamp,
    this.hasPhoto = false,
    this.isNotice = false,
  });
}
