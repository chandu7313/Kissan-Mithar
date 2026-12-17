import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/network_client.dart';

/// Sentences that carry the farmer's own words (their name), voiced by the server. The server
/// makes each one once and keeps it, so asking again costs nothing; this phone also keeps the
/// last few for replay.
class VoiceSayApi {
  VoiceSayApi({NetworkClient? client}) : _client = client ?? NetworkClient();

  final NetworkClient _client;
  final Map<String, Uint8List> _recent = {};
  static const int _keep = 8;

  /// MP3 of [template] (e.g. 'name.confirm') in [lang] with [vars] filled in, or null when it
  /// cannot be had right now (offline, server busy). Callers then use a bundled clip instead.
  Future<Uint8List?> say(String template, String lang, Map<String, String> vars) async {
    final key = jsonEncode([template, lang, vars]);
    final kept = _recent[key];
    if (kept != null) return kept;
    try {
      final response = await _client.post<dynamic>(
        '/ai/voice/say',
        data: {'template': template, 'languageCode': lang, 'vars': vars},
        options: Options(extra: {NetworkClient.noRetry: true}, receiveTimeout: const Duration(seconds: 20)),
      );
      final body = response.data;
      final data = body is Map ? body['data'] : null;
      final audio = data is Map ? data['audioBase64'] : null;
      if (audio is! String || audio.isEmpty) return null;
      final bytes = base64Decode(audio);
      if (_recent.length >= _keep) _recent.remove(_recent.keys.first);
      return _recent[key] = bytes;
    } catch (e) {
      debugPrint('[VoiceSayApi] No voiced sentence for $template: $e');
      return null;
    }
  }
}

final voiceSayApiProvider = Provider<VoiceSayApi>((ref) => VoiceSayApi());
