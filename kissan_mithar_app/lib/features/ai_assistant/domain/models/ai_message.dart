import 'dart:typed_data';

import '../services/voice_service_interface.dart';

/// Where a request card stands. Nothing is filed before [sending].
enum ActionStatus { waiting, sending, sent, failed, cancelled, replaced }

class AIMessage {
  final String text;
  final bool isUser;
  final DateTime timestamp;

  /// The farmer attached a leaf photo to this message.
  final bool hasPhoto;

  /// The photo itself, so the chat can show it.
  final Uint8List? photo;

  /// The farmer said this (it was heard, not typed).
  final bool byVoice;

  /// A local notice (no connection, voice unavailable), not an answer from KM 360.
  final bool isNotice;

  /// A request to confirm, or an app section to open, shown as a card.
  final KmAction? action;
  final ActionStatus actionStatus;

  /// The service's reference for a request that was sent.
  final String? reference;

  AIMessage({
    required this.text,
    required this.isUser,
    required this.timestamp,
    this.hasPhoto = false,
    this.photo,
    this.byVoice = false,
    this.isNotice = false,
    this.action,
    this.actionStatus = ActionStatus.waiting,
    this.reference,
  });

  AIMessage withStatus(ActionStatus status, {String? reference}) => AIMessage(
    text: text,
    isUser: isUser,
    timestamp: timestamp,
    hasPhoto: hasPhoto,
    photo: photo,
    byVoice: byVoice,
    isNotice: isNotice,
    action: action,
    actionStatus: status,
    reference: reference ?? this.reference,
  );
}
