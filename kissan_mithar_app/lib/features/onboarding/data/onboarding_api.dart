import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:permission_handler/permission_handler.dart';

import '../../../core/network/network_client.dart';
import '../../ai_assistant/domain/services/voice_service_interface.dart';

/// What the server made of the farmer's spoken name.
enum HeardNameStatus { ok, noSpeech, notAName, unclear }

class HeardName {
  const HeardName(this.status, {this.name, this.nameLatin, this.confidence = 0});

  final HeardNameStatus status;

  /// The name as said (in the farmer's script), checked by the server.
  final String? name;

  /// The same name in English letters, when known.
  final String? nameLatin;
  final double confidence;

  bool get ok => status == HeardNameStatus.ok && (name ?? '').trim().isNotEmpty;

  factory HeardName.fromJson(Object? data) {
    if (data is! Map) return const HeardName(HeardNameStatus.unclear);
    const statuses = {
      'OK': HeardNameStatus.ok,
      'NO_SPEECH': HeardNameStatus.noSpeech,
      'NOT_A_NAME': HeardNameStatus.notAName,
    };
    String? text(Object? v) => v is String && v.trim().isNotEmpty ? v.trim() : null;
    final confidence = data['confidence'];
    return HeardName(
      statuses[data['status']] ?? HeardNameStatus.unclear,
      name: text(data['name']),
      nameLatin: text(data['nameLatin']),
      confidence: confidence is num ? confidence.toDouble() : 0,
    );
  }
}

/// The server side of the first-run steps.
class OnboardingApi {
  OnboardingApi({NetworkClient? client}) : _client = client ?? NetworkClient();

  final NetworkClient _client;

  /// Sends the recording once: the server turns it into text and picks out the name.
  /// The recording is not kept anywhere. Throws a Failure (NetworkFailure when offline).
  Future<HeardName> hearName(RecordedAudio audio, String languageCode) async {
    final response = await _client.post<dynamic>(
      '/ai/name',
      data: {'audioBase64': base64Encode(audio.bytes), 'mimeType': audio.mimeType, 'languageCode': languageCode},
      options: Options(
        // The farmer decides whether to try again ("Say again"); never sent twice by itself.
        extra: {NetworkClient.noRetry: true},
        receiveTimeout: const Duration(seconds: 30),
      ),
    );
    final body = response.data;
    return HeardName.fromJson(body is Map ? body['data'] : null);
  }

  /// Saves the name the farmer confirmed (or typed). Sending it again only replaces it, so a
  /// retry never creates anything new. Returns the next first-run step (null: all done).
  Future<String?> saveName({required String value, String? latin, required String source}) async {
    final response = await _client.put<dynamic>(
      '/farmers/me/onboarding',
      data: {
        'name': {'value': value, if (latin != null && latin.isNotEmpty) 'latin': latin, 'source': source},
      },
    );
    final body = response.data;
    final data = body is Map ? body['data'] : null;
    final status = data is Map ? data['onboarding'] : null;
    final next = status is Map && status['completed'] != true ? status['nextStep'] : null;
    return next is String ? next : null;
  }
}

final onboardingApiProvider = Provider<OnboardingApi>((ref) => OnboardingApi());

/// Whether the app may use the microphone, checked without asking the farmer.
enum MicAccess {
  granted,

  /// Not allowed yet; tapping the microphone asks.
  askable,

  /// Refused for good: only the phone's Settings can allow it.
  blocked,
}

class MicPermission {
  const MicPermission();

  Future<MicAccess> check() async {
    try {
      final status = await Permission.microphone.status;
      if (status.isGranted || status.isLimited) return MicAccess.granted;
      if (status.isPermanentlyDenied || status.isRestricted) return MicAccess.blocked;
      return MicAccess.askable;
    } catch (_) {
      // No way to check here: the recorder asks when the farmer taps the microphone.
      return MicAccess.askable;
    }
  }

  Future<void> openSettings() async {
    try {
      await openAppSettings();
    } catch (_) {}
  }
}

final micPermissionProvider = Provider<MicPermission>((ref) => const MicPermission());
