import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../auth/providers/auth_provider.dart';
import '../data/farm_records_sync.dart';
import '../domain/farm_record_models.dart';

/// Offline-first storage for the farm record book. Everything is kept on the
/// phone in SharedPreferences so the farmer can record in the field without
/// signal.
class FarmRecordsRepository {
  static const String storageKey = 'kissan_farm_records_v2';

  /// Books kept before records were backed up to the account. They are
  /// deleted, not moved: every farmer starts a fresh book with this version.
  static const String retiredKey = 'kissan_farm_records_v1';

  Future<FarmBook> load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.containsKey(retiredKey)) await prefs.remove(retiredKey);
      final raw = prefs.getString(storageKey);
      if (raw == null || raw.isEmpty) return const FarmBook();
      return FarmBook.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (e) {
      debugPrint('[FarmRecords] Failed to load: $e');
      return const FarmBook();
    }
  }

  Future<void> save(FarmBook book) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(storageKey, jsonEncode(book.toJson()));
    } catch (e) {
      debugPrint('[FarmRecords] Failed to save: $e');
    }
  }
}

class FarmRecordsState {
  final FarmBook book;
  final bool loaded;

  const FarmRecordsState({this.book = const FarmBook(), this.loaded = false});
}

final _rand = Random();
String newId(String prefix) =>
    '$prefix-${DateTime.now().microsecondsSinceEpoch}-${_rand.nextInt(1 << 20)}';

class FarmRecordsNotifier extends StateNotifier<FarmRecordsState> {
  final FarmRecordsRepository _repo;

  /// Copies the book to the farmer's account (null in tests that only test the book).
  final FarmRecordsSync? _sync;
  Timer? _pushTimer;

  /// How long after a change the book is sent, so a burst of edits is sent once.
  static const pushDelay = Duration(seconds: 3);

  FarmRecordsNotifier(this._repo, [this._sync]) : super(const FarmRecordsState()) {
    _load();
  }

  Future<void> _load() async {
    final book = await _repo.load();
    if (!mounted) return;
    state = FarmRecordsState(book: book, loaded: true);
    final restored = await _sync?.restoreIfEmpty(book);
    if (!mounted) return;
    // Restore only if the farmer has not started a new book meanwhile.
    if (restored != null && state.book.fields.isEmpty && state.book.records.isEmpty) {
      state = FarmRecordsState(book: restored, loaded: true);
      await _repo.save(restored);
    }
    await syncNow();
  }

  Future<void> _commit(FarmBook book) async {
    state = FarmRecordsState(book: book, loaded: true);
    await _repo.save(book);
    final sync = _sync;
    if (sync == null) return;
    await sync.markChanged();
    _pushTimer?.cancel();
    _pushTimer = Timer(pushDelay, () => syncNow());
  }

  /// Sends unsent changes now, if the farmer is logged in and has seen the notice.
  /// Never throws: without signal the book stays unsent and is tried again later.
  Future<void> syncNow() async {
    final sync = _sync;
    if (sync == null || !state.loaded) return;
    try {
      await sync.pushIfNeeded(state.book);
    } catch (e) {
      debugPrint('[FarmRecords] Sync error: $e');
    }
  }

  @override
  void dispose() {
    _pushTimer?.cancel();
    super.dispose();
  }

  FarmBook get book => state.book;

  /// Registers a new field with its first crop. Returns the new field.
  Future<FarmField> addField({
    required String cropId,
    required Season season,
    required double acres,
    int? treeCount,
    int? plantingYear,
  }) async {
    final now = DateTime.now();
    final nextNumber = book.fields.fold<int>(0, (m, f) => max(m, f.number)) + 1;
    final field = FarmField(
      id: newId('field'),
      number: nextNumber,
      acres: acres,
      treeCount: treeCount,
      plantingYear: plantingYear,
      seasons: [
        CropSeason(
          id: newId('season'),
          cropId: cropId,
          season: season,
          year: now.year,
          startedOn: now,
        ),
      ],
    );
    await _commit(FarmBook(
      fields: [...book.fields, field],
      records: book.records,
    ));
    return field;
  }

  /// Closes the current crop on a field and starts a new one.
  Future<void> startNewSeason({
    required String fieldId,
    required String cropId,
    required Season season,
  }) async {
    final now = DateTime.now();
    final fields = book.fields.map((f) {
      if (f.id != fieldId) return f;
      return f.copyWith(seasons: [
        ...f.seasons.map((s) => s.copyWith(active: false)),
        CropSeason(
          id: newId('season'),
          cropId: cropId,
          season: season,
          year: now.year,
          startedOn: now,
        ),
      ]);
    }).toList();
    await _commit(FarmBook(fields: fields, records: book.records));
  }

  Future<void> updateField(FarmField updated) async {
    await _commit(FarmBook(
      fields: [for (final f in book.fields) f.id == updated.id ? updated : f],
      records: book.records,
    ));
  }

  Future<void> deleteField(String fieldId) async {
    final records = <FarmRecord>[];
    for (final r in book.records) {
      if (r.fieldId == fieldId) continue;
      if (r.shares.any((s) => s.fieldId == fieldId)) {
        // A shared expense loses only this field's part.
        final keep = r.shares.where((s) => s.fieldId != fieldId).toList();
        if (keep.isEmpty) continue;
        final fraction = keep.fold(0.0, (sum, s) => sum + r.shareFraction(s));
        final json = r.toJson()
          ..['shares'] = keep.map((s) => s.toJson()).toList();
        if (r.amount != null) json['amount'] = r.amount! * fraction;
        if (r.paidAmount != null) json['paidAmount'] = r.paidAmount! * fraction;
        records.add(FarmRecord.fromJson(json));
        continue;
      }
      records.add(r);
    }
    await _commit(FarmBook(
      fields: book.fields.where((f) => f.id != fieldId).toList(),
      records: records,
    ));
  }

  /// Ties a record to crop seasons: a one-field record to that field's
  /// current crop; each part of a shared expense to its field's current
  /// crop. When correcting an entry, parts for the same field keep their
  /// old season.
  FarmRecord _withSeasons(FarmRecord r, {FarmRecord? old}) {
    if (r.isShared) {
      final shares = [
        for (final s in r.shares)
          s.seasonId != null
              ? s
              : s.withSeason(old?.shares
                      .where((o) => o.fieldId == s.fieldId)
                      .firstOrNull
                      ?.seasonId ??
                  (old != null && old.fieldId == s.fieldId ? old.seasonId : null) ??
                  book.fieldById(s.fieldId)?.currentSeason?.id),
      ];
      final json = r.toJson()
        ..remove('fieldId')
        ..remove('seasonId')
        ..['shares'] = shares.map((s) => s.toJson()).toList();
      return FarmRecord.fromJson(json);
    }
    if (r.fieldId == null) return r;
    final keepSeason = old != null && old.fieldId == r.fieldId && old.seasonId != null;
    final seasonId = keepSeason
        ? old.seasonId
        : (r.seasonId ?? book.fieldById(r.fieldId)?.currentSeason?.id);
    return FarmRecord.fromJson({...r.toJson(), 'seasonId': ?seasonId});
  }

  /// Saves a record. If it names a field but no season, it is attached to
  /// that field's current crop season automatically.
  Future<FarmRecord> addRecord(FarmRecord record) async {
    final r = _withSeasons(record);
    await _commit(FarmBook(
      fields: book.fields,
      records: [...book.records, r],
    ));
    return r;
  }

  Future<void> deleteRecord(String recordId) async {
    await _commit(FarmBook(
      fields: book.fields,
      records: book.records.where((r) => r.id != recordId).toList(),
    ));
  }

  /// All money settled: the buyer paid us in full, or we paid the shop.
  Future<void> markPaid(String recordId) async {
    await _replaceRecord(recordId, (json) {
      json['paymentStatus'] = PaymentStatus.paid.name;
      json.remove('receivedAmount');
      json.remove('paidAmount');
    });
  }

  /// Records a part payment to the shop for something bought on credit.
  /// Once all of it is paid, the expense counts as paid.
  Future<void> payShop(String recordId, double amount) async {
    if (amount <= 0) return;
    await _replaceRecord(recordId, (json) {
      final r = FarmRecord.fromJson(json);
      final got = (r.paidAmount ?? 0) + amount;
      if (got >= r.spend) {
        json['paymentStatus'] = PaymentStatus.paid.name;
        json.remove('paidAmount');
      } else {
        json['paidAmount'] = got;
      }
    });
  }

  /// Records money that came in for a sale on credit. Once everything owed
  /// has come in, the sale counts as paid.
  Future<void> receivePayment(String recordId, double amount) async {
    if (amount <= 0) return;
    await _replaceRecord(recordId, (json) {
      final r = FarmRecord.fromJson(json);
      final got = (r.receivedAmount ?? 0) + amount;
      if (got >= r.income) {
        json['paymentStatus'] = PaymentStatus.paid.name;
        json.remove('receivedAmount');
      } else {
        json['receivedAmount'] = got;
      }
    });
  }

  /// Replaces a record after the farmer corrects it. Keeps its id.
  Future<void> updateRecord(FarmRecord updated) async {
    final old = book.records.where((x) => x.id == updated.id).firstOrNull;
    final r = _withSeasons(updated, old: old);
    await _commit(FarmBook(
      fields: book.fields,
      records: [for (final x in book.records) x.id == r.id ? r : x],
    ));
  }

  Future<void> _replaceRecord(
      String recordId, void Function(Map<String, dynamic> json) change) async {
    await _commit(FarmBook(
      fields: book.fields,
      records: [
        for (final r in book.records) r.id == recordId ? _changed(r, change) : r,
      ],
    ));
  }

  static FarmRecord _changed(
      FarmRecord r, void Function(Map<String, dynamic> json) change) {
    final json = r.toJson();
    change(json);
    return FarmRecord.fromJson(json);
  }
}

final farmRecordsRepositoryProvider =
    Provider<FarmRecordsRepository>((ref) => FarmRecordsRepository());

final farmRecordsRemoteProvider =
    Provider<FarmRecordsRemote>((ref) => ApiFarmRecordsRemote());

/// Copies a logged-in farmer's book to their account; guests keep it on the phone.
final farmRecordsSyncProvider = Provider<FarmRecordsSync>((ref) {
  return FarmRecordsSync(
    remote: ref.watch(farmRecordsRemoteProvider),
    currentUserId: () {
      final auth = ref.read(authProvider);
      return auth.isAuthenticated ? auth.userId : null;
    },
  );
});

final farmRecordsProvider =
    StateNotifierProvider<FarmRecordsNotifier, FarmRecordsState>((ref) {
  return FarmRecordsNotifier(
    ref.watch(farmRecordsRepositoryProvider),
    ref.watch(farmRecordsSyncProvider),
  );
});
