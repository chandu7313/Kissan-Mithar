import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../network/network_client.dart';

/// One clip as a manifest describes it.
@immutable
class VoiceClipInfo {
  const VoiceClipInfo({required this.id, required this.sha256, required this.approval, this.source = 'tts', this.bytes = 0, this.durationMs = 0});

  factory VoiceClipInfo.fromJson(String id, Map<String, dynamic> json, {String defaultApproval = 'pending'}) => VoiceClipInfo(
        id: id,
        sha256: '${json['sha256'] ?? ''}',
        approval: '${json['approval'] ?? defaultApproval}',
        source: '${json['source'] ?? 'tts'}',
        bytes: (json['bytes'] as num?)?.toInt() ?? 0,
        durationMs: (json['durationMs'] as num?)?.toInt() ?? 0,
      );

  /// The clip id: prompt and language, such as "otp.prompt.te".
  final String id;
  final String sha256;

  /// pending, approved or needs_fix. Only approved clips are ever played.
  final String approval;

  /// tts (synthetic) or recorded (a person).
  final String source;
  final int bytes;
  final int durationMs;

  bool get approved => approval == 'approved';

  /// Every clip plays unless a reviewer marked it Needs fix.
  bool get playable => approval != 'needs_fix';
}

/// Where a playable clip is.
@immutable
class VoiceClipSource {
  const VoiceClipSource.asset(String this.assetPath) : filePath = null, bytes = null;
  const VoiceClipSource.file(String this.filePath, {this.bytes}) : assetPath = null;
  const VoiceClipSource.bytes(Uint8List this.bytes) : assetPath = null, filePath = null;

  /// Relative to assets/ (what AssetSource wants), e.g. "voice/otp.prompt.te.mp3".
  final String? assetPath;
  final String? filePath;

  /// The audio itself (always set for memory clips; set for files once they were read).
  final Uint8List? bytes;
}

/// The server's list of approved clips, as last fetched.
@immutable
class RemoteVoiceManifest {
  const RemoteVoiceManifest({required this.clips, this.etag, required this.fetchedAt});
  final Map<String, VoiceClipInfo> clips;
  final String? etag;
  final DateTime fetchedAt;
}

/// Talks to the server: the approved clip list and clip audio.
abstract class VoiceClipFetcher {
  /// The approved list, or null when unchanged since [etag] (304). Throws when unreachable.
  Future<({Map<String, dynamic> json, String? etag})?> manifest({String? etag});

  /// A clip's MP3 by content hash. Throws when it cannot be had.
  Future<Uint8List> clip(String sha256);
}

/// Downloaded clips kept on the phone, named by content hash.
abstract class VoiceClipCache {
  /// The clip if kept and intact (a damaged file is deleted and reported missing).
  Future<VoiceClipSource?> read(String sha256);
  Future<VoiceClipSource> write(String sha256, Uint8List bytes);
  Future<void> clear();
}

String sha256Of(List<int> bytes) => sha256.convert(bytes).toString();

/// Decides what the voice guide may play, and from where:
///
/// - Only clips a native speaker approved are played. A clip that is pending or needs fixing
///   is skipped (its words still show on screen).
/// - The server's approved list is checked now and then (cheaply: unchanged → 304). Until it
///   has been seen once, the approvals bundled with the build count.
/// - Bundled audio plays offline. When the server approved newer audio for a clip, that clip
///   alone is downloaded when first needed, checked against its hash and kept on the phone.
class VoiceLibrary {
  VoiceLibrary({
    required VoiceClipFetcher fetcher,
    required VoiceClipCache cache,
    Future<String> Function()? loadBundledManifest,
    this.refreshEvery = const Duration(hours: 6),
    this.downloadTimeout = const Duration(seconds: 8),
    this.retryAfter = const Duration(minutes: 5),
    DateTime Function()? now,
  })  : _fetcher = fetcher,
        _cache = cache,
        _loadBundled = loadBundledManifest ?? (() => rootBundle.loadString(bundledManifestAsset)),
        _now = now ?? DateTime.now;

  static const String bundledManifestAsset = 'assets/voice/manifest.json';
  static const String remotePrefsKey = 'voice_library_remote_v2';

  final VoiceClipFetcher _fetcher;
  final VoiceClipCache _cache;
  final Future<String> Function() _loadBundled;
  final DateTime Function() _now;
  final Duration refreshEvery;
  final Duration downloadTimeout;
  final Duration retryAfter;

  Future<Map<String, VoiceClipInfo>>? _bundled;
  RemoteVoiceManifest? _remote;
  bool _remoteLoaded = false;
  Future<void>? _refreshing;
  final Map<String, DateTime> _failedAt = {};
  final Map<String, Future<VoiceClipSource?>> _downloading = {};

  /// Clips bundled with this build (with the approvals known when it was built).
  Future<Map<String, VoiceClipInfo>> bundled() => _bundled ??= _readBundled();

  Future<Map<String, VoiceClipInfo>> _readBundled() async {
    try {
      final json = jsonDecode(await _loadBundled());
      final clips = json is Map ? json['clips'] : null;
      if (clips is! Map) return {};
      return {
        for (final entry in clips.entries)
          if (entry.value is Map) '${entry.key}': VoiceClipInfo.fromJson('${entry.key}', Map<String, dynamic>.from(entry.value as Map)),
      };
    } catch (e) {
      debugPrint('[VoiceLibrary] No voice clips in this build: $e');
      return {};
    }
  }

  Future<RemoteVoiceManifest?> _loadRemote() async {
    if (_remoteLoaded) return _remote;
    _remoteLoaded = true;
    try {
      final raw = (await SharedPreferences.getInstance()).getString(remotePrefsKey);
      if (raw != null) _remote = _parseRemote(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {}
    return _remote;
  }

  RemoteVoiceManifest _parseRemote(Map<String, dynamic> saved) {
    final json = saved['json'] as Map<String, dynamic>? ?? const {};
    final clips = json['clips'] is Map ? Map<String, dynamic>.from(json['clips'] as Map) : const <String, dynamic>{};
    return RemoteVoiceManifest(
      // Everything in the server's list is approved.
      clips: {
        for (final e in clips.entries)
          if (e.value is Map) e.key: VoiceClipInfo.fromJson(e.key, Map<String, dynamic>.from(e.value as Map), defaultApproval: 'approved'),
      },
      etag: saved['etag'] as String?,
      fetchedAt: DateTime.fromMillisecondsSinceEpoch((saved['fetchedAt'] as num?)?.toInt() ?? 0),
    );
  }

  /// Fetches the server's approved list when it is older than [refreshEvery] (or [force]).
  Future<void> refresh({bool force = false}) {
    return _refreshing ??= _refresh(force).whenComplete(() => _refreshing = null);
  }

  Future<void> _refresh(bool force) async {
    final current = await _loadRemote();
    if (!force && current != null && _now().difference(current.fetchedAt) < refreshEvery) return;
    try {
      final got = await _fetcher.manifest(etag: current?.etag);
      final prefs = await SharedPreferences.getInstance();
      final Map<String, dynamic> saved;
      if (got == null) {
        // Unchanged: keep the list, note when it was confirmed.
        final raw = prefs.getString(remotePrefsKey);
        if (raw == null) return;
        saved = jsonDecode(raw) as Map<String, dynamic>;
      } else {
        saved = {'json': got.json, 'etag': got.etag};
      }
      saved['fetchedAt'] = _now().millisecondsSinceEpoch;
      _remote = _parseRemote(saved);
      await prefs.setString(remotePrefsKey, jsonEncode(saved));
    } catch (e) {
      debugPrint('[VoiceLibrary] Approved clip list not updated: $e');
    }
  }

  /// Where to play [prompt] in [lang] from, or null when it must not (or cannot) be played.
  Future<VoiceClipSource?> resolve(String prompt, String lang) async {
    final id = '$prompt.$lang';
    final bundledClip = (await bundled())[id];
    final remote = await _loadRemote();
    unawaited(refresh());

    if (remote == null) {
      // The server's list was never seen: the build's own approvals decide.
      return bundledClip != null && bundledClip.playable ? VoiceClipSource.asset('voice/$id.mp3') : null;
    }
    final approved = remote.clips[id];
    if (approved == null) return null; // marked Needs fix, or withdrawn
    if (bundledClip != null && bundledClip.sha256 == approved.sha256) return VoiceClipSource.asset('voice/$id.mp3');
    return _download(approved.sha256);
  }

  Future<VoiceClipSource?> _download(String sha) {
    return _downloading[sha] ??= _fetch(sha).whenComplete(() {
      _downloading.remove(sha); // a block: returning the removed future would make it wait on itself
    });
  }

  Future<VoiceClipSource?> _fetch(String sha) async {
    final kept = await _cache.read(sha);
    if (kept != null) return kept;
    final failed = _failedAt[sha];
    if (failed != null && _now().difference(failed) < retryAfter) return null;
    for (var attempt = 1; attempt <= 2; attempt++) {
      try {
        final bytes = await _fetcher.clip(sha).timeout(downloadTimeout);
        if (sha256Of(bytes) != sha) throw const FormatException('downloaded clip does not match its hash');
        _failedAt.remove(sha);
        return await _cache.write(sha, bytes);
      } catch (e) {
        debugPrint('[VoiceLibrary] Clip download failed (try $attempt): $e');
        if (attempt < 2) await Future<void>.delayed(const Duration(milliseconds: 600));
      }
    }
    _failedAt[sha] = _now();
    return null;
  }
}

/// The server's voice endpoints (no retries: the guide never waits long for audio).
class ApiVoiceClipFetcher implements VoiceClipFetcher {
  ApiVoiceClipFetcher({NetworkClient? client}) : _client = client ?? NetworkClient();
  final NetworkClient _client;

  @override
  Future<({Map<String, dynamic> json, String? etag})?> manifest({String? etag}) async {
    final response = await _client.get<dynamic>(
      '/ai/voice/manifest',
      options: Options(
        headers: {'If-None-Match': ?etag},
        extra: {NetworkClient.noRetry: true},
        receiveTimeout: const Duration(seconds: 8),
        validateStatus: (s) => s == 200 || s == 304,
      ),
    );
    if (response.statusCode == 304) return null;
    final data = response.data;
    final json = data is String ? jsonDecode(data) : data;
    if (json is! Map) throw const FormatException('unexpected manifest');
    return (json: Map<String, dynamic>.from(json), etag: response.headers.value('etag'));
  }

  @override
  Future<Uint8List> clip(String sha256) async {
    final response = await _client.get<List<int>>(
      '/ai/voice/clips/$sha256',
      options: Options(responseType: ResponseType.bytes, extra: {NetworkClient.noRetry: true}, receiveTimeout: const Duration(seconds: 8)),
    );
    final data = response.data;
    if (data == null || data.isEmpty) throw const FormatException('empty clip');
    return Uint8List.fromList(data);
  }
}

/// Clips kept in app storage (one file per content hash in [folder]), oldest-used removed beyond [maxBytes].
class FileVoiceClipCache implements VoiceClipCache {
  FileVoiceClipCache({this.maxBytes = 15 * 1024 * 1024, this.folder = 'voice_cache', Future<Directory> Function()? baseDir})
      : _baseDir = baseDir ?? getApplicationSupportDirectory;

  final int maxBytes;

  /// Each cache has its own folder, so one cache's size limit never removes another's files.
  final String folder;
  final Future<Directory> Function() _baseDir;
  Directory? _dir;

  Future<Directory> _folder() async {
    final dir = _dir ??= Directory('${(await _baseDir()).path}/$folder');
    if (!await dir.exists()) await dir.create(recursive: true);
    return dir;
  }

  @override
  Future<VoiceClipSource?> read(String sha256) async {
    final file = File('${(await _folder()).path}/$sha256.mp3');
    if (!await file.exists()) return null;
    final bytes = await file.readAsBytes();
    if (sha256Of(bytes) != sha256) {
      debugPrint('[VoiceLibrary] Damaged clip removed from the phone: $sha256');
      await file.delete().catchError((_) => file);
      return null;
    }
    // Marks it recently used, so it is kept over older clips.
    await file.setLastModified(DateTime.now()).catchError((_) {});
    return VoiceClipSource.file(file.path, bytes: bytes);
  }

  @override
  Future<VoiceClipSource> write(String sha256, Uint8List bytes) async {
    final dir = await _folder();
    final file = File('${dir.path}/$sha256.mp3');
    final part = File('${file.path}.part');
    await part.writeAsBytes(bytes, flush: true);
    await part.rename(file.path);
    await _trim(dir, keep: file.path);
    return VoiceClipSource.file(file.path, bytes: bytes);
  }

  Future<void> _trim(Directory dir, {required String keep}) async {
    final files = <File, FileStat>{};
    await for (final entity in dir.list()) {
      if (entity is File && entity.path.endsWith('.mp3')) files[entity] = await entity.stat();
    }
    var total = files.values.fold<int>(0, (sum, s) => sum + s.size);
    final oldestFirst = files.entries.toList()..sort((a, b) => a.value.modified.compareTo(b.value.modified));
    for (final entry in oldestFirst) {
      if (total <= maxBytes) break;
      if (entry.key.path == keep) continue;
      total -= entry.value.size;
      await entry.key.delete().catchError((_) => entry.key);
    }
  }

  @override
  Future<void> clear() async {
    final dir = await _folder();
    if (await dir.exists()) await dir.delete(recursive: true);
    _dir = null;
  }
}

/// For the web (no file storage) and tests: kept in memory, oldest dropped beyond [maxBytes].
class MemoryVoiceClipCache implements VoiceClipCache {
  MemoryVoiceClipCache({this.maxBytes = 15 * 1024 * 1024});
  final int maxBytes;
  final Map<String, Uint8List> _clips = {};

  int get length => _clips.length;
  Uint8List? raw(String sha256) => _clips[sha256];
  void corrupt(String sha256) => _clips[sha256] = Uint8List.fromList([...?_clips[sha256], 0]);

  @override
  Future<VoiceClipSource?> read(String sha256) async {
    final bytes = _clips.remove(sha256);
    if (bytes == null) return null;
    if (sha256Of(bytes) != sha256) return null; // damaged: dropped
    _clips[sha256] = bytes; // most recently used goes last
    return VoiceClipSource.bytes(bytes);
  }

  @override
  Future<VoiceClipSource> write(String sha256, Uint8List bytes) async {
    _clips.remove(sha256);
    _clips[sha256] = bytes;
    var total = _clips.values.fold<int>(0, (sum, b) => sum + b.length);
    for (final key in _clips.keys.toList()) {
      if (total <= maxBytes || key == sha256) continue;
      total -= _clips.remove(key)!.length;
    }
    return VoiceClipSource.bytes(bytes);
  }

  @override
  Future<void> clear() async => _clips.clear();
}

VoiceLibrary? _instance;

/// The app's voice library (made on first use).
VoiceLibrary appVoiceLibrary() => _instance ??= VoiceLibrary(
      fetcher: ApiVoiceClipFetcher(),
      cache: kIsWeb ? MemoryVoiceClipCache() : FileVoiceClipCache(),
    );
