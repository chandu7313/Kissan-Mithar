import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/network/network_client.dart';
import 'package:kissan_mithar/features/ai_assistant/data/services/live_ai_orchestrator.dart';

/// Answers every request with "voice is not available right now", and counts the requests.
class _VoiceDown implements HttpClientAdapter {
  final paths = <String>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    paths.add(options.path);
    return ResponseBody.fromString(
      '{"success":false,"error":{"message":"Voice is not available right now"}}',
      503,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  test(
    'KM 360 voice is asked once: when it is down, the phone voice starts at once',
    () async {
      final adapter = _VoiceDown();
      final dio = Dio(BaseOptions(baseUrl: 'http://km360.test/api'))
        ..httpClientAdapter = adapter;
      final orchestrator = LiveAIOrchestrator(NetworkClient(dio: dio));

      final watch = Stopwatch()..start();
      await expectLater(
        orchestrator.speak(text: 'నమస్కారం', languageCode: 'te'),
        throwsA(anything),
      );
      expect(adapter.paths, ['/ai/speak']);
      // Three retries used to add 3.5 s of silence (0.5 + 1 + 2 s).
      expect(watch.elapsed, lessThan(const Duration(milliseconds: 400)));
    },
  );
}
