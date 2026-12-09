import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import '../../../../core/network/network_client.dart';
import '../../domain/services/voice_service_interface.dart';

/// Talks to the KM 360 endpoints. There is no offline substitute: a made-up answer is worse
/// than an honest "could not reach KM 360", so failures are thrown to the caller.
class LiveAIOrchestrator implements AIOrchestrator {
  final NetworkClient _client;

  LiveAIOrchestrator([NetworkClient? client])
    : _client = client ?? NetworkClient();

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
        'sessionId': ?sessionId,
        'imageBase64': ?imageBase64,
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
      sessionId: id != null && id.isNotEmpty && !id.startsWith('session_')
          ? id
          : null,
      languageCode: data['languageCode']?.toString(),
    );
  }

  @override
  Future<Transcript> transcribe({
    required RecordedAudio audio,
    required String languageCode,
  }) async {
    final response = await _client.post(
      '/ai/transcribe',
      data: {
        'audioBase64': base64Encode(audio.bytes),
        'mimeType': audio.mimeType,
        'languageCode': languageCode,
      },
    );
    final data = response.data is Map ? response.data['data'] : null;
    if (data is! Map) throw StateError('KM 360 could not listen');
    return Transcript(
      data['text']?.toString().trim() ?? '',
      languageCode: data['languageCode']?.toString(),
    );
  }

  @override
  Future<Uint8List> speak({required String text, String? languageCode}) async {
    final response = await _client.post(
      '/ai/speak',
      data: {'text': text, 'languageCode': ?languageCode},
    );
    final data = response.data is Map ? response.data['data'] : null;
    final audio = data is Map ? data['audioBase64']?.toString() : null;
    if (audio == null || audio.isEmpty)
      throw StateError('KM 360 voice is not available');
    return base64Decode(audio);
  }
}
