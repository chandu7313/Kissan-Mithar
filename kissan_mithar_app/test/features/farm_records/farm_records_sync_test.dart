import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/features/farm_records/data/farm_records_sync.dart';
import 'package:kissan_mithar/features/farm_records/domain/farm_record_models.dart';
import 'package:kissan_mithar/features/farm_records/presentation/screens/farm_records_home_screen.dart';
import 'package:kissan_mithar/features/farm_records/providers/farm_records_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FakeRemote implements FarmRecordsRemote {
  final pushes = <Map<String, dynamic>>[];
  PushResult result = PushResult.saved;
  FarmBook? saved;
  int fetches = 0;

  @override
  Future<FarmBook?> fetch() async {
    fetches++;
    return saved;
  }

  @override
  Future<PushResult> push(Map<String, dynamic> body) async {
    pushes.add(body);
    return result;
  }
}

FarmBook sampleBook() {
  final started = DateTime(2026, 6, 10);
  return FarmBook(
    fields: [
      FarmField(id: 'f1', number: 1, acres: 2, seasons: [
        CropSeason(id: 'old', cropId: 'paddy', season: Season.rabi, year: 2025, startedOn: DateTime(2025, 11, 1), active: false),
        CropSeason(id: 's1', cropId: 'cotton', season: Season.kharif, year: 2026, startedOn: started),
      ]),
    ],
    records: [
      FarmRecord(
        id: 'r1',
        kind: RecordKind.expense,
        date: DateTime(2026, 7, 1),
        fieldId: 'f1',
        seasonId: 's1',
        expenseCategory: ExpenseCategory.seeds,
        amount: 3000,
        photoPath: '/data/user/0/app/photo.jpg',
      ),
      FarmRecord(
        id: 'r0',
        kind: RecordKind.expense,
        date: DateTime(2025, 12, 1),
        fieldId: 'f1',
        seasonId: 'old',
        expenseCategory: ExpenseCategory.fertilizer,
        amount: 1000,
      ),
    ],
  );
}

void main() {
  late FakeRemote remote;
  String? user;
  FarmRecordsSync newSync() => FarmRecordsSync(remote: remote, currentUserId: () => user);

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    remote = FakeRemote();
    user = 'farmer-1';
  });

  group('Farm Records sync', () {
    test('a guest never sends records', () async {
      user = null;
      final sync = newSync();
      await sync.markNoticeSeen();
      await sync.markChanged();
      expect(await sync.pushIfNeeded(sampleBook()), isNull);
      expect(remote.pushes, isEmpty);
    });

    test('nothing is sent before the farmer has seen the notice', () async {
      final sync = newSync();
      await sync.markChanged();
      expect(await sync.pushIfNeeded(sampleBook()), isNull);
      expect(remote.pushes, isEmpty);

      await sync.markNoticeSeen();
      expect(await sync.pushIfNeeded(sampleBook()), PushResult.saved);
      expect(remote.pushes, hasLength(1));
      expect(await sync.hasUnsent(), isFalse);
    });

    test('nothing is sent when there is nothing new', () async {
      final sync = newSync();
      await sync.markNoticeSeen();
      expect(await sync.pushIfNeeded(sampleBook()), isNull);
      expect(remote.pushes, isEmpty);
    });

    test('without signal the book stays unsent and is sent on the next try', () async {
      final sync = newSync();
      await sync.markNoticeSeen();
      await sync.markChanged();
      remote.result = PushResult.failed;
      expect(await sync.pushIfNeeded(sampleBook()), PushResult.failed);
      expect(await sync.hasUnsent(), isTrue);

      remote.result = PushResult.saved;
      expect(await sync.pushIfNeeded(sampleBook()), PushResult.saved);
      expect(await sync.hasUnsent(), isFalse);
      expect(remote.pushes, hasLength(2));
    });

    test('the payload drops phone photo paths and carries the Reports totals', () {
      final book = sampleBook();
      final body = FarmRecordsSync.payload(book, '2026-12-17T00:00:00.000Z');
      final records = (body['book'] as Map)['records'] as List;
      expect(records.every((r) => !(r as Map).containsKey('photoPath')), isTrue);

      final summary = body['summary'] as Map<String, dynamic>;
      final totals = FarmTotals.of(book.records);
      expect(summary['investment'], totals.investment);
      expect(summary['investment'], 4000);
      expect((summary['byCategory'] as Map)['seeds'], 3000);

      final crops = {for (final c in summary['crops'] as List) (c as Map)['crop']: c};
      // Land is counted once, for the crop on it now; money for every season.
      expect(crops['cotton']!['acres'], 2);
      expect(crops['cotton']!['investment'], 3000);
      expect(crops['paddy']!['acres'], 0);
      expect(crops['paddy']!['investment'], 1000);
      expect(body['clientUpdatedAt'], '2026-12-17T00:00:00.000Z');
    });

    test('a fresh install restores the saved book instead of starting empty', () async {
      remote.saved = sampleBook();
      final sync = newSync();
      final restored = await sync.restoreIfEmpty(const FarmBook());
      expect(restored?.records, hasLength(2));
    });

    test('a phone with its own records is never overwritten by the saved book', () async {
      remote.saved = sampleBook();
      final sync = newSync();
      expect(await sync.restoreIfEmpty(sampleBook()), isNull);
      expect(remote.fetches, 0);
    });

    test("another farmer logging in on the same phone never gets or sends the first farmer's book", () async {
      final sync = newSync();
      await sync.markNoticeSeen();
      await sync.markChanged();
      await sync.pushIfNeeded(sampleBook()); // owned by farmer-1 now

      user = 'farmer-2';
      await sync.markChanged();
      expect(await sync.pushIfNeeded(sampleBook()), isNull);
      remote.saved = sampleBook();
      expect(await sync.restoreIfEmpty(const FarmBook()), isNull);
      expect(remote.pushes, hasLength(1));
    });
  });

  group('Record book with sync', () {
    test('a change is sent after the short delay', () async {
      final sync = newSync();
      await sync.markNoticeSeen();
      final n = FarmRecordsNotifier(FarmRecordsRepository(), sync);
      await Future<void>.delayed(Duration.zero);
      await n.addField(cropId: 'cotton', season: Season.kharif, acres: 3);
      expect(remote.pushes, isEmpty, reason: 'edits are batched');
      await Future<void>.delayed(FarmRecordsNotifier.pushDelay + const Duration(milliseconds: 100));
      expect(remote.pushes, hasLength(1));
      n.dispose();
    });

    test('an empty book on a new phone is filled from the account', () async {
      remote.saved = sampleBook();
      final n = FarmRecordsNotifier(FarmRecordsRepository(), newSync());
      for (var i = 0; i < 5 && n.book.records.isEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      expect(n.book.records, hasLength(2));
      expect(await FarmRecordsRepository().load().then((b) => b.fields.length), 1, reason: 'kept on the phone too');
      n.dispose();
    });

    test('a book from before the update is deleted, not shown or sent', () async {
      SharedPreferences.setMockInitialValues({
        FarmRecordsRepository.retiredKey: jsonEncode(sampleBook().toJson()),
        FarmRecordsSync.noticeKey: true,
      });
      final n = FarmRecordsNotifier(FarmRecordsRepository(), newSync());
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(n.book.fields, isEmpty);
      expect(n.book.records, isEmpty);
      expect(remote.pushes, isEmpty, reason: 'nothing old is uploaded');
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.containsKey(FarmRecordsRepository.retiredKey), isFalse);
      n.dispose();
    });
  });

  group('One-time notice', () {
    Future<void> pumpHome(WidgetTester tester, FarmRecordsSync sync) async {
      await tester.pumpWidget(ProviderScope(
        overrides: [farmRecordsSyncProvider.overrideWithValue(sync)],
        child: const MaterialApp(home: FarmRecordsHomeScreen()),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('a logged-in farmer sees it once; OK sends unsent records', (tester) async {
      final sync = newSync();
      await tester.runAsync(() => sync.markChanged());
      await pumpHome(tester, sync);
      expect(find.byKey(const Key('fr-sync-notice')), findsOneWidget);

      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('fr-sync-notice')), findsNothing);
      expect(await tester.runAsync(() => sync.noticeSeen()), isTrue);
      expect(remote.pushes, hasLength(1));
    });

    testWidgets('a guest never sees it', (tester) async {
      user = null;
      await pumpHome(tester, newSync());
      expect(find.byKey(const Key('fr-sync-notice')), findsNothing);
    });
  });
}
