import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart' show Options;
import '../../../../core/network/network_client.dart';
import '../../domain/services/voice_service_interface.dart';

/// Talks to the KM 360 endpoints. There is no offline substitute: a made-up answer is worse
/// than an honest "could not reach KM 360", so failures are thrown to the caller.
class LiveAIOrchestrator implements AIOrchestrator {
  final NetworkClient _client;

  /// Recently voiced texts (the greeting, fixed questions): said again at once, at no cost.
  final _voiced = <String, Uint8List>{};
  static const _voicedKept = 20;

  LiveAIOrchestrator([NetworkClient? client])
    : _client = client ?? NetworkClient();

  @override
  Future<AIReply> send({
    required String text,
    required String languageCode,
    String? sessionId,
    String? imageBase64,
    bool byVoice = false,
    Map<String, dynamic>? state,
  }) async {
    final response = await _client.post(
      '/ai/chat',
      data: {
        'message': text,
        'languageCode': languageCode,
        'sessionId': ?sessionId,
        'imageBase64': ?imageBase64,
        'inputMode': byVoice ? 'voice' : 'text',
        'state': ?state,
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
      state: data['state'] is Map
          ? Map<String, dynamic>.from(data['state'] as Map)
          : null,
      actions: [
        for (final a in (data['actions'] is List ? data['actions'] as List : const []))
          ?KmAction.fromJson(a),
      ].where(_allowed).toList(),
    );
  }

  /// The only services KM 360 may file requests with, and the app screens it may open.
  /// Not the Farm Machinery and Farm Labour screens: they list sample providers, not registered ones.
  static const submitPaths = {
    '/labour-requests',
    '/consultations',
    '/disease-requests',
    '/fertilizer-requests',
    '/agri-bazaar/listings',
  };
  static const openRoutes = {
    '/consultation',
    '/consultation/history',
    '/disease-help',
    '/fertilizer-guide',
    '/orchard/survey',
    '/crop-buying-selling/list-crop',
    '/crop-buying-selling/find-crops',
    '/crop-buying-selling',
    '/weather',
    '/farm-records',
    '/videos',
    '/activity',
    '/notifications',
    '/profile',
  };

  static bool _allowed(KmAction a) => a.isSubmit
      ? submitPaths.contains(a.path) && a.body != null
      : openRoutes.contains(a.route);

  @override
  Future<String> submitAction(
    KmAction action, {
    List<String> photoUrls = const [],
  }) async {
    if (!action.isSubmit || !_allowed(action)) {
      throw StateError('Not a request KM 360 can file');
    }
    final body = Map<String, dynamic>.from(action.body!);
    if (photoUrls.isNotEmpty) body['photos'] = photoUrls;
    final response = await _client.post(action.path!, data: body);
    final data = response.data is Map ? response.data['data'] : null;
    if (data is! Map) return '';
    for (final key in ['requestNumber', 'referenceNumber', 'bookingNumber', 'code', 'id']) {
      final v = data[key]?.toString();
      if (v != null && v.isNotEmpty) return v;
    }
    return '';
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
    final key = '${languageCode ?? ''}|$text';
    final kept = _voiced.remove(key);
    if (kept != null) return _voiced[key] = kept; // most recently used goes last
    // No retries: the server already tried both voice models, and every second of waiting is
    // silence before the phone's own voice takes over.
    final response = await _client.post(
      '/ai/speak',
      data: {'text': text, 'languageCode': ?languageCode},
      options: Options(extra: {NetworkClient.noRetry: true}),
    );
    final data = response.data is Map ? response.data['data'] : null;
    final audio = data is Map ? data['audioBase64']?.toString() : null;
    if (audio == null || audio.isEmpty) {
      throw StateError('KM 360 voice is not available');
    }
    final wav = base64Decode(audio);
    _voiced[key] = wav;
    if (_voiced.length > _voicedKept) _voiced.remove(_voiced.keys.first);
    return wav;
  }
}
