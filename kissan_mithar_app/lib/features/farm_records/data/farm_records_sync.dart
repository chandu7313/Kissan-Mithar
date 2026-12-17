import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/network/network_client.dart';
import '../domain/farm_record_models.dart';

/// What happened to a book sent to the server.
enum PushResult {
  /// Saved, or the server already had a newer book from another phone.
  saved,

  /// The server has records and this phone's book is empty: restore instead.
  serverHasRecords,

  /// No signal, a timeout or a server error: try again later.
  failed,
}

/// The server side of Farm Records sync (a fake in tests).
abstract class FarmRecordsRemote {
  /// The farmer's saved book, or null when none was ever saved.
  Future<FarmBook?> fetch();

  Future<PushResult> push(Map<String, dynamic> body);
}

class ApiFarmRecordsRemote implements FarmRecordsRemote {
  NetworkClient get _client => NetworkClient();

  @override
  Future<FarmBook?> fetch() async {
    final res = await _client.get<dynamic>('/farm-records/me');
    final data = res.data is Map ? res.data['data'] : null;
    final book = data is Map ? data['book'] : null;
    if (book is! Map) return null;
    return FarmBook.fromJson(Map<String, dynamic>.from(book));
  }

  @override
  Future<PushResult> push(Map<String, dynamic> body) async {
    try {
      await _client.put<dynamic>('/farm-records/me', data: body);
      return PushResult.saved;
    } on DioException catch (e) {
      if (e.response?.statusCode == 409) return PushResult.serverHasRecords;
      return PushResult.failed;
    } catch (e) {
      debugPrint('[FarmRecords] Sync failed: $e');
      return PushResult.failed;
    }
  }
}

/// Copies a logged-in farmer's record book to their Kissan Mithar account.
///
/// The book stays on the phone first (it works without signal). After each
/// change it is marked unsent; it is sent when the farmer is logged in and has
/// seen the one-time notice, and kept unsent (to retry later) when sending
/// fails. A fresh install with an empty book restores the saved one instead.
/// A book is only ever sent for the account that first sent it, so a different
/// farmer logging in on the same phone never receives someone else's records.
class FarmRecordsSync {
  static const dirtyKey = 'kissan_farm_records_unsent';
  static const changedAtKey = 'kissan_farm_records_changed_at';
  static const noticeKey = 'kissan_farm_records_notice_seen';
  static const ownerKey = 'kissan_farm_records_owner';

  final FarmRecordsRemote remote;

  /// The logged-in farmer's id, or null for a guest.
  final String? Function() currentUserId;

  FarmRecordsSync({required this.remote, required this.currentUserId});

  Future<bool> noticeSeen() async =>
      (await SharedPreferences.getInstance()).getBool(noticeKey) ?? false;

  Future<void> markNoticeSeen() async =>
      (await SharedPreferences.getInstance()).setBool(noticeKey, true);

  Future<bool> hasUnsent() async =>
      (await SharedPreferences.getInstance()).getBool(dirtyKey) ?? false;

  /// Called after every local change.
  Future<void> markChanged() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(dirtyKey, true);
    await prefs.setString(changedAtKey, DateTime.now().toUtc().toIso8601String());
  }

  /// True when this phone's book may be sent for [userId].
  Future<bool> _ownedBy(String userId) async {
    final owner = (await SharedPreferences.getInstance()).getString(ownerKey);
    return owner == null || owner == userId;
  }

  /// The saved book, when this phone's book is empty and nothing is unsent.
  Future<FarmBook?> restoreIfEmpty(FarmBook local) async {
    final userId = currentUserId();
    if (userId == null || !_isEmpty(local) || await hasUnsent()) return null;
    if (!await _ownedBy(userId)) return null;
    try {
      final saved = await remote.fetch();
      if (saved == null || _isEmpty(saved)) return null;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(ownerKey, userId);
      return saved;
    } catch (e) {
      debugPrint('[FarmRecords] Restore failed: $e');
      return null;
    }
  }

  /// Sends the book if it has unsent changes and may be sent now.
  Future<PushResult?> pushIfNeeded(FarmBook book) async {
    final userId = currentUserId();
    if (userId == null) return null; // guests keep records on the phone only
    if (!await noticeSeen() || !await hasUnsent()) return null;
    if (!await _ownedBy(userId)) return null;
    final prefs = await SharedPreferences.getInstance();
    final changedAt = prefs.getString(changedAtKey) ?? DateTime.now().toUtc().toIso8601String();
    final result = await remote.push(payload(book, changedAt));
    if (result == PushResult.saved) {
      // Only clear the flag if nothing changed while sending.
      if (prefs.getString(changedAtKey) == changedAt) await prefs.setBool(dirtyKey, false);
      await prefs.setString(ownerKey, userId);
    }
    return result;
  }

  static bool _isEmpty(FarmBook b) => b.fields.isEmpty && b.records.isEmpty;

  /// The book (without phone-only photo paths) and the Reports-screen totals.
  static Map<String, dynamic> payload(FarmBook book, String clientUpdatedAt) {
    final json = book.toJson();
    json['records'] = [
      for (final r in (json['records'] as List).cast<Map<String, dynamic>>())
        Map<String, dynamic>.from(r)..remove('photoPath'),
    ];
    final totals = FarmTotals.of(book.records);
    final crops = <String, Map<String, double>>{};
    for (final f in book.fields) {
      for (final s in f.seasons) {
        final t = FarmTotals.of(book.recordsForSeason(s.id));
        final c = crops.putIfAbsent(s.cropId, () => {'acres': 0, 'investment': 0, 'income': 0});
        // Land is counted once, for the crop on it now; money for every season.
        if (s.active) c['acres'] = c['acres']! + f.acres;
        c['investment'] = c['investment']! + t.investment;
        c['income'] = c['income']! + t.income;
      }
    }
    return {
      'book': json,
      'clientUpdatedAt': clientUpdatedAt,
      'summary': {
        'investment': totals.investment,
        'income': totals.income,
        'received': totals.received,
        'pendingFromBuyers': totals.pendingPayments,
        'owedToShops': totals.owed,
        'byCategory': {for (final e in totals.byCategory.entries) e.key.name: e.value},
        'crops': [
          for (final e in crops.entries) {'crop': e.key, ...e.value},
        ],
      },
    };
  }
}
