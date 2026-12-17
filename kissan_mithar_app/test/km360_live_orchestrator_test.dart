import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/network/network_client.dart';
import 'package:kissan_mithar/features/ai_assistant/data/services/live_ai_orchestrator.dart';

/// Answers /ai/chat with [reply] and keeps the request bodies.
class _Chat implements HttpClientAdapter {
  Map<String, dynamic> reply = const {};
  final bodies = <Map<String, dynamic>>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final data = options.data;
    bodies.add(
      data is String
          ? jsonDecode(data)
          : Map<String, dynamic>.from(data as Map),
    );
    return ResponseBody.fromString(
      jsonEncode({'success': true, 'data': reply}),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

// NetworkClient is one per app: the first Dio given to it is used by every test here.
final _adapter = _Chat();
final _orchestrator = LiveAIOrchestrator(
  NetworkClient(
    dio: Dio(BaseOptions(baseUrl: 'http://km360.test/api'))
      ..httpClientAdapter = _adapter,
  ),
);

/// The adapter, answering [reply] from now on, with no requests seen yet.
_Chat _answering(Map<String, dynamic> reply) => _adapter
  ..reply = reply
  ..bodies.clear();

void main() {
  test(
    'the conversation state goes to the server and comes back with the reply',
    () async {
      final adapter = _answering({
        'reply': 'పూత దశలో…',
        'sessionId': 'session_123',
        'state': {'activeCrop': 'Cotton', 'stage': 'flowering'},
        'actions': [],
      });
      final reply = await _orchestrator.send(
        text: 'ఇప్పుడు ఏ ఎరువు వేయాలి?',
        languageCode: 'te',
        state: {'activeCrop': 'Cotton'},
      );
      expect(adapter.bodies.single['state'], {'activeCrop': 'Cotton'});
      expect(reply.state, {'activeCrop': 'Cotton', 'stage': 'flowering'});
      expect(
        reply.sessionId,
        isNull,
        reason: 'session_… ids are throw-away guest ids',
      );
    },
  );

  test('no state, no state field in the request', () async {
    final adapter = _answering({'reply': 'నమస్కారం'});
    final reply = await _orchestrator.send(text: 'హలో', languageCode: 'te');
    expect(adapter.bodies.single.containsKey('state'), isFalse);
    expect(reply.state, isNull);
  });

  test(
    'KM 360 never opens the Farm Machinery or Farm Labour screens (sample providers)',
    () async {
      _answering({
        'reply': 'చూడండి.',
        'actions': [
          {
            'id': 'a',
            'kind': 'open',
            'service': 'MACHINERY',
            'route': '/farm-machinery/list',
          },
          {
            'id': 'b',
            'kind': 'open',
            'service': 'APP_SECTION',
            'route': '/farm-labour',
          },
          {
            'id': 'c',
            'kind': 'open',
            'service': 'APP_SECTION',
            'route': '/weather',
          },
        ],
      });
      final reply = await _orchestrator.send(
        text: 'ట్రాక్టర్',
        languageCode: 'te',
      );
      expect(reply.actions.map((a) => a.route), ['/weather']);
      expect(
        LiveAIOrchestrator.openRoutes,
        isNot(contains('/farm-machinery/list')),
      );
      expect(LiveAIOrchestrator.openRoutes, isNot(contains('/farm-labour')));
    },
  );
}
