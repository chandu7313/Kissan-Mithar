import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../network/network_client.dart';
import 'voice_guide.dart';
import 'voice_library.dart';
import 'voice_prompts.g.dart';

/// What the server said about the farmer's name audio.
@immutable
class GreetingNameAudio {
  const GreetingNameAudio({required this.reliable, this.audio});

  /// False: the voice cannot say this name clearly; use the plain welcome and show the name.
  final bool reliable;
  final Uint8List? audio;
}

/// Asks the server for the name part of the greeting. Null when it cannot be had now.
typedef GreetingNameFetch = Future<GreetingNameAudio?> Function(String lang, String name);

/// The home screen greeting, in the farmer's language:
///   "Welcome to Kissan Mithar," (approved bundled clip) + "Ramulu garu!" (made once for this farmer)
///
/// The name part is asked from the server only the first time (or when the name or language
/// changes) and then kept on the phone, so later logins need no network and no new voice. When
/// the voice cannot say the name reliably, or it cannot be had, the plain welcome is said and
/// the name is only shown.
class GreetingVoice {
  GreetingVoice({required GreetingNameFetch fetch, required VoiceClipCache cache}) : _fetch = fetch, _cache = cache;

  static const String prefsKey = 'voice_greeting';

  final GreetingNameFetch _fetch;
  final VoiceClipCache _cache;

  /// The greeting's words with the name, as shown on screen.
  static String text(String lang, String name) {
    final lead = VoicePromptTexts.prompts['home.welcome_lead']?[lang] ?? '';
    final namePart = (VoicePromptTexts.templates['home.greeting_name']?[lang] ?? '{name}').replaceAll('{name}', name);
    return '$lead $namePart'.trim();
  }

  static String _nameKey(String lang, String name) => sha256Of(utf8.encode('$lang|${name.trim()}'));

  /// What to say for [name] in [lang].
  Future<List<VoiceLine>> lines(String name, String lang) async {
    final generic = [VoiceLine.prompt('home.welcome', lang)];
    final clean = name.trim();
    if (clean.length < 2) return generic;
    final key = _nameKey(lang, clean);
    final namePart = (VoicePromptTexts.templates['home.greeting_name']?[lang] ?? '{name}').replaceAll('{name}', clean);
    List<VoiceLine> withName(Uint8List audio) => [VoiceLine.prompt('home.welcome_lead', lang), VoiceLine.audio(audio, lang, text: namePart)];

    final prefs = await SharedPreferences.getInstance();
    final saved = _readSaved(prefs);
    if (saved != null && saved['key'] == key) {
      if (saved['reliable'] != true) return generic;
      final kept = await _cache.read('${saved['sha256']}');
      if (kept?.bytes != null) return withName(kept!.bytes!);
      // Kept audio is gone or damaged: ask again below.
    }

    final got = await _fetch(lang, clean);
    if (got == null) return generic; // offline: nothing remembered, asked again next time
    if (!got.reliable || got.audio == null) {
      await prefs.setString(prefsKey, jsonEncode({'key': key, 'reliable': false}));
      return generic;
    }
    final sha = sha256Of(got.audio!);
    await _cache.write(sha, got.audio!);
    await prefs.setString(prefsKey, jsonEncode({'key': key, 'reliable': true, 'sha256': sha}));
    return withName(got.audio!);
  }

  Map<String, dynamic>? _readSaved(SharedPreferences prefs) {
    try {
      final raw = prefs.getString(prefsKey);
      return raw == null ? null : jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  /// Forgets the farmer's greeting on this phone, audio included (logout).
  Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(prefsKey);
    await _cache.clear();
  }

  /// Logout without a provider at hand: removes the saved greeting and its audio file.
  static Future<void> forgetOnThisPhone() async {
    try {
      await (await SharedPreferences.getInstance()).remove(prefsKey);
      if (!kIsWeb) await FileVoiceClipCache(folder: greetingFolder).clear();
    } catch (e) {
      debugPrint('[Greeting] Could not remove the kept greeting: $e');
    }
  }

  static const String greetingFolder = 'voice_greeting';
}

/// POST /ai/voice/greeting.
Future<GreetingNameAudio?> fetchGreetingName(String lang, String name, {NetworkClient? client}) async {
  try {
    final response = await (client ?? NetworkClient()).post<dynamic>(
      '/ai/voice/greeting',
      data: {'languageCode': lang, 'name': name},
      options: Options(extra: {NetworkClient.noRetry: true}, receiveTimeout: const Duration(seconds: 25)),
    );
    final body = response.data;
    final data = body is Map ? body['data'] : null;
    if (data is! Map) return null;
    final audio = data['audioBase64'];
    return GreetingNameAudio(
      reliable: data['reliable'] == true,
      audio: audio is String && audio.isNotEmpty ? base64Decode(audio) : null,
    );
  } catch (e) {
    debugPrint('[Greeting] No name audio now: $e');
    return null;
  }
}

/// Kept greeting audio lives in its own small cache (a single clip per language).
final greetingVoiceProvider = Provider<GreetingVoice>((ref) {
  return GreetingVoice(
    fetch: fetchGreetingName,
    cache: kIsWeb ? MemoryVoiceClipCache(maxBytes: 512 * 1024) : FileVoiceClipCache(maxBytes: 512 * 1024, folder: GreetingVoice.greetingFolder),
  );
});
