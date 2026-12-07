import 'dart:async';
import '../../../../core/network/network_client.dart';
import '../../domain/services/voice_service_interface.dart';

/// Talks to the KM 360 chat endpoint. There is no offline substitute: a made-up answer is worse
/// than an honest "could not reach KM 360", so failures are thrown to the caller.
class LiveAIOrchestrator implements AIOrchestrator {
  final NetworkClient _client;

  LiveAIOrchestrator([NetworkClient? client]) : _client = client ?? NetworkClient();

  @override
  Future<AIReply> send({
    required String text,
    required String languageCode,
    String? sessionId,
    String? imageBase64,
  }) async {
    final response = await _client.post(
      '/ai/chat',
      data: {
        'message': text,
        'languageCode': languageCode,
        if (sessionId != null) 'sessionId': sessionId,
        if (imageBase64 != null) 'imageBase64': imageBase64,
      },
    );

    final data = response.data is Map ? response.data['data'] : null;
    final reply = data is Map ? data['reply']?.toString().trim() : null;
    if (reply == null || reply.isEmpty) {
      throw StateError('KM 360 returned no reply');
    }
    final id = data['sessionId']?.toString();
    // "session_…" ids are throw-away ids for unsaved (guest) chats; the server ignores them.
    return AIReply(
      reply: reply,
      sessionId: id != null && id.isNotEmpty && !id.startsWith('session_') ? id : null,
    );
  }
}
