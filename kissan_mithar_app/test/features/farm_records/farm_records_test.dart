import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/features/farm_records/presentation/farm_records_strings.dart';
import 'package:kissan_mithar/features/farm_records/presentation/screens/reports_screen.dart';
import 'package:kissan_mithar/features/farm_records/domain/farm_record_models.dart';
import 'package:kissan_mithar/features/farm_records/domain/voice_record_parser.dart';
import 'package:kissan_mithar/features/farm_records/providers/farm_records_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  group('Voice parser — examples from the Farm Records brief', () {
    test('యూరియా కొన్నాను → fertilizer purchase', () {
      final p = parseFarmSpeech('యూరియా కొన్నాను');
      expect(p.kind, RecordKind.expense);
      expect(p.expense, ExpenseCategory.fertilizer);
      expect(p.amount, isNull);
    });

    test('కూలీలకు 2,000 ఇచ్చాను → labour ₹2000', () {
      final p = parseFarmSpeech('కూలీలకు 2,000 ఇచ్చాను');
      expect(p.kind, RecordKind.expense);
      expect(p.expense, ExpenseCategory.labour);
      expect(p.amount, 2000);
    });

    test('ట్రాక్టర్ కు 3,000 ఖర్చయింది → machinery ₹3000', () {
      final p = parseFarmSpeech('ట్రాక్టర్ కు 3,000 ఖర్చయింది');
      expect(p.kind, RecordKind.expense);
      expect(p.expense, ExpenseCategory.machinery);
      expect(p.amount, 3000);
    });

    test('పంటకు నీళ్లు పెట్టాను → irrigation activity', () {
      final p = parseFarmSpeech('పంటకు నీళ్లు పెట్టాను');
      expect(p.kind, RecordKind.activity);
      expect(p.activity, ActivityType.irrigation);
    });

    test('20 క్వింటాళ్ల ధాన్యం అమ్మాను → sale 20 quintals of paddy', () {
      final p = parseFarmSpeech('20 క్వింటాళ్ల ధాన్యం అమ్మాను');
      expect(p.kind, RecordKind.sale);
      expect(p.quantity, 20);
      expect(p.unit, QuantityUnit.quintal);
      expect(p.cropId, 'paddy');
    });
  });

  group('Voice parser — numbers and other languages', () {
    test('sale with a per-quintal price computes the total', () {
      final p = parseFarmSpeech('40 క్వింటాళ్ల వడ్లు 2500 కి అమ్మాను');
      expect(p.kind, RecordKind.sale);
      expect(p.quantity, 40);
      expect(p.pricePerUnit, 2500);
      expect(p.amount, 100000);
    });

    test('Telugu number words: రెండు వేల ఐదు వందలు = 2500', () {
      final p = parseFarmSpeech('మిర్చి విత్తనాలు రెండు వేల ఐదు వందలు');
      expect(p.expense, ExpenseCategory.seeds);
      expect(p.amount, 2500);
      expect(p.cropId, 'chilli');
    });

    test('Hindi: मज़दूरों को 2000 रुपये दिए', () {
      final p = parseFarmSpeech('मज़दूरों को 2000 रुपये दिए');
      expect(p.expense, ExpenseCategory.labour);
      expect(p.amount, 2000);
    });

    test('Hindi number words: तीन हज़ार का यूरिया खरीदा', () {
      final p = parseFarmSpeech('तीन हज़ार का यूरिया खरीदा');
      expect(p.expense, ExpenseCategory.fertilizer);
      expect(p.amount, 3000);
    });

    test('Kannada: ಟ್ರ್ಯಾಕ್ಟರ್ ಬಾಡಿಗೆ 1500', () {
      final p = parseFarmSpeech('ಟ್ರ್ಯಾಕ್ಟರ್ ಬಾಡಿಗೆ 1500');
      expect(p.expense, ExpenseCategory.machinery);
      expect(p.amount, 1500);
    });

    test('Kannada harvest: 30 ಕ್ವಿಂಟಾಲ್ ಭತ್ತ ಇಳುವರಿ', () {
      final p = parseFarmSpeech('30 ಕ್ವಿಂಟಾಲ್ ಭತ್ತ ಇಳುವರಿ');
      expect(p.kind, RecordKind.harvest);
      expect(p.quantity, 30);
      expect(p.cropId, 'paddy');
    });

    test('English: sold 10 bags of cotton for 60000 total', () {
      final p = parseFarmSpeech('sold 10 bags of cotton for 60,000');
      expect(p.kind, RecordKind.sale);
      expect(p.unit, QuantityUnit.bag);
      expect(p.quantity, 10);
      expect(p.amount, 60000);
      expect(p.pricePerUnit, isNull);
    });

    test('pesticide purchase is not mistaken for a pest problem', () {
      final p = parseFarmSpeech('పురుగు మందు 800 కి కొన్నాను');
      expect(p.kind, RecordKind.expense);
      expect(p.expense, ExpenseCategory.pesticide);
      expect(p.amount, 800);
    });

    test('pest attack is a problem record', () {
      final p = parseFarmSpeech('పత్తికి పురుగు పట్టింది');
      expect(p.kind, RecordKind.problem);
      expect(p.problem, ProblemType.pest);
    });

    test('nonsense is not understood', () {
      expect(parseFarmSpeech('హలో').understood, isFalse);
      expect(parseFarmSpeech('').understood, isFalse);
    });
  });

  group('Voice parser — labour by head count (farmer feedback)', () {
    test('పది మంది కూలీలు, మనిషికి ఐదు వందలు → 10 × ₹500 = ₹5,000', () {
      final p = parseFarmSpeech('ఈరోజు పది మంది కూలీలు, మనిషికి ఐదు వందలు');
      expect(p.expense, ExpenseCategory.labour);
      expect(p.workers, 10);
      expect(p.wagePerDay, 500);
      expect(p.days, 1);
      expect(p.amount, 5000);
    });

    test('with days: 8 మంది కూలీలు 3 రోజులు మనిషికి 400 → ₹9,600', () {
      final p = parseFarmSpeech('8 మంది కూలీలు 3 రోజులు మనిషికి 400');
      expect(p.workers, 8);
      expect(p.days, 3);
      expect(p.amount, 9600);
    });

    test('Hindi: दस मज़दूर, हर एक को पाँच सौ', () {
      final p = parseFarmSpeech('10 मज़दूर हर एक को 500');
      expect(p.expense, ExpenseCategory.labour);
      expect(p.amount, 5000);
    });

    test('a single lump sum is still just the amount', () {
      final p = parseFarmSpeech('కూలీలకు 2,000 ఇచ్చాను');
      expect(p.amount, 2000);
      expect(p.workers, isNull);
    });

    test('land rent and loan interest', () {
      expect(parseFarmSpeech('కౌలు 15000 కట్టాను').expense,
          ExpenseCategory.landRent);
      expect(parseFarmSpeech('వడ్డీ 3000 కట్టాను').expense,
          ExpenseCategory.loanInterest);
    });
  });

  group('Totals — the two-acre paddy journey', () {
    FarmRecord exp(ExpenseCategory c, double a) => FarmRecord(
          id: '$c',
          kind: RecordKind.expense,
          date: DateTime(2026, 7, 1),
          expenseCategory: c,
          amount: a,
        );

    test('₹30,000 invested, 40 qtl sold at ₹2,500 on credit → no profit until paid', () {
      final records = [
        exp(ExpenseCategory.landPrep, 3000),
        exp(ExpenseCategory.seeds, 2000),
        exp(ExpenseCategory.fertilizer, 4000),
        exp(ExpenseCategory.pesticide, 2000),
        exp(ExpenseCategory.labour, 8000),
        exp(ExpenseCategory.irrigation, 3000),
        exp(ExpenseCategory.harvesting, 4000),
        exp(ExpenseCategory.other, 4000),
        FarmRecord(
          id: 'h',
          kind: RecordKind.harvest,
          date: DateTime(2026, 11, 1),
          quantity: 40,
          unit: QuantityUnit.quintal,
        ),
        FarmRecord(
          id: 's',
          kind: RecordKind.sale,
          date: DateTime(2026, 11, 5),
          quantity: 40,
          unit: QuantityUnit.quintal,
          pricePerUnit: 2500,
          paymentStatus: PaymentStatus.pending,
        ),
      ];
      final t = FarmTotals.of(records);
      expect(t.investment, 30000);
      expect(t.harvestedQuintals, 40);
      expect(t.income, 100000);
      // The mill has not paid: nothing is in hand, so no profit is shown.
      expect(t.received, 0);
      expect(t.hasIncome, isFalse);
      expect(t.pendingPayments, 100000);
      expect(t.byCategory[ExpenseCategory.labour], 8000);

      // ₹60,000 comes as a part payment.
      final part = [
        ...records.take(records.length - 1),
        FarmRecord.fromJson(
            {...records.last.toJson(), 'receivedAmount': 60000}),
      ];
      final t2 = FarmTotals.of(part);
      expect(t2.received, 60000);
      expect(t2.pendingPayments, 40000);
      expect(t2.profit, 30000);

      // Paid in full → ₹70,000 left in hand.
      final paid = [
        ...records.take(records.length - 1),
        FarmRecord.fromJson(
            {...records.last.toJson(), 'paymentStatus': 'paid'}),
      ];
      final t3 = FarmTotals.of(paid);
      expect(t3.profit, 70000);
      expect(t3.pendingPayments, 0);
    });

    test('sale without a harvest entry still counts as production', () {
      final t = FarmTotals.of([
        FarmRecord(
          id: 's',
          kind: RecordKind.sale,
          date: DateTime(2026, 11, 5),
          quantity: 20,
          unit: QuantityUnit.quintal,
          amount: 50000,
        ),
      ]);
      expect(t.productionQuintals, 20);
      expect(t.hasIncome, isTrue);
      expect(FarmTotals.of(const []).hasIncome, isFalse);
    });

    test('units convert to quintals', () {
      expect(FarmTotals.toQuintals(500, QuantityUnit.kg), 5);
      expect(FarmTotals.toQuintals(2, QuantityUnit.tonne), 20);
      expect(FarmTotals.toQuintals(10, QuantityUnit.bag), 5);
    });
  });

  test('FarmBook JSON round trip keeps fields, seasons and records', () {
    final book = FarmBook(
      fields: [
        FarmField(
          id: 'f1',
          number: 1,
          acres: 2,
          treeCount: 120,
          seasons: [
            CropSeason(
              id: 's1',
              cropId: 'mango',
              season: Season.orchard,
              year: 2026,
              startedOn: DateTime(2026, 6, 1),
            ),
          ],
        ),
      ],
      records: [
        FarmRecord(
          id: 'r1',
          kind: RecordKind.expense,
          date: DateTime(2026, 6, 2),
          fieldId: 'f1',
          seasonId: 's1',
          expenseCategory: ExpenseCategory.labour,
          workers: 4,
          days: 2,
          wagePerDay: 500,
          amount: 4000,
        ),
      ],
    );
    final restored = FarmBook.fromJson(book.toJson());
    expect(restored.fields.single.treeCount, 120);
    expect(restored.fields.single.currentSeason!.cropId, 'mango');
    expect(restored.records.single.workers, 4);
    expect(restored.records.single.spend, 4000);
  });

  test('report is read aloud in Telugu with Indian number grouping', () {
    const totals = FarmTotals(
        investment: 30000, income: 100000, received: 100000, harvestedQuintals: 40);
    final said = spokenReport(totals, const FrText(AppLanguage.telugu));
    expect(said, contains('30,000 రూపాయలు.'));
    expect(said, contains('దిగుబడి 40 క్వింటాళ్లు.'));
    expect(said, contains('మొత్తం ఆదాయం 1,00,000 రూపాయలు.'));
    expect(said, contains('70,000 రూపాయలు మిగిలాయి.'));
  });

  test('no profit/loss sentence before anything is sold', () {
    const totals = FarmTotals(investment: 5000);
    final said = spokenReport(totals, const FrText(AppLanguage.hindi));
    expect(said, contains('5,000 रुपये.'));
    expect(said.contains('नुकसान'), isFalse);
  });

  group('New crops: soybean, mustard, gram', () {
    test('in the crop list, named in all four languages', () {
      for (final id in ['soybean', 'mustard', 'gram']) {
        expect(kCrops.any((c) => c.id == id), isTrue, reason: id);
        for (final lang in AppLanguage.values) {
          final name = FrText(lang).crop(id);
          expect(name, isNot('crop_$id'), reason: '$id in $lang');
          expect(name.trim(), isNotEmpty);
        }
      }
    });

    test('every crop has a name in every language', () {
      for (final c in kCrops) {
        for (final lang in AppLanguage.values) {
          expect(FrText(lang).crop(c.id), isNot('crop_${c.id}'),
              reason: '${c.id} in $lang');
        }
      }
    });

    final said = {
      'సోయా 20 క్వింటాళ్లు అమ్మాను': 'soybean',
      'सोयाबीन 15 क्विंटल बेचा': 'soybean',
      'ಸೋಯಾಬೀನ್ 10 ಕ್ವಿಂಟಾಲ್ ಮಾರಿದೆ': 'soybean',
      'sold 12 quintals soybean': 'soybean',
      'ఆవాలు 8 క్వింటాళ్లు అమ్మాను': 'mustard',
      'सरसों 10 क्विंटल बेची': 'mustard',
      'ಸಾಸಿವೆ 5 ಕ್ವಿಂಟಾಲ್ ಮಾರಿದೆ': 'mustard',
      'mustard 6 quintals sold': 'mustard',
      'శనగలు 12 క్వింటాళ్లు అమ్మాను': 'gram',
      'चना 20 क्विंटल बेचा': 'gram',
      'ಕಡಲೆ 9 ಕ್ವಿಂಟಾಲ್ ಮಾರಿದೆ': 'gram',
      'sold 10 quintals of bengal gram': 'gram',
      'sold 10 quintals of chana': 'gram',
      // Look-alikes must not turn into the new crops.
      'ಕಡಲೆಕಾಯಿ 10 ಕ್ವಿಂಟಾಲ್ ಮಾರಿದೆ': 'groundnut',
      'వేరుశనగ 10 క్వింటాళ్లు అమ్మాను': 'groundnut',
      'sold 10 quintals of red gram': 'redgram',
    };
    for (final e in said.entries) {
      test('“${e.key}” → ${e.value}', () {
        final p = parseFarmSpeech(e.key);
        expect(p.cropId, e.value);
        expect(p.kind, RecordKind.sale);
      });
    }

    test('a cow (ఆవు) is not mustard', () {
      expect(parseFarmSpeech('ఆవుకు 2000 ఖర్చు').cropId, isNull);
    });
  });

  group('Pay later — money the farmer owes a shop', () {
    final credit = FarmRecord(
      id: 'c',
      kind: RecordKind.expense,
      date: DateTime(2026, 7, 1),
      expenseCategory: ExpenseCategory.fertilizer,
      amount: 8000,
      paymentStatus: PaymentStatus.pending,
      shopName: 'Sri Sai Fertilisers',
    );

    test('the cost counts as spent, and shows as owed', () {
      expect(credit.onCredit, isTrue);
      expect(credit.spend, 8000);
      expect(credit.owed, 8000);
      expect(credit.outstanding, 8000);
      final t = FarmTotals.of([credit]);
      expect(t.investment, 8000);
      expect(t.owed, 8000);
      expect(t.pendingPayments, 0);
    });

    test('part paid reduces what is owed, never below zero', () {
      final part = FarmRecord.fromJson({...credit.toJson(), 'paidAmount': 3000});
      expect(part.paid, 3000);
      expect(part.owed, 5000);
      final over = FarmRecord.fromJson({...credit.toJson(), 'paidAmount': 9000});
      expect(over.owed, 0);
    });

    test('ordinary expenses owe nothing; old records still load', () {
      final old = FarmRecord.fromJson({
        'id': 'o',
        'kind': 'expense',
        'date': '2026-06-01T00:00:00.000',
        'expenseCategory': 'seeds',
        'amount': 2000,
      });
      expect(old.onCredit, isFalse);
      expect(old.owed, 0);
      expect(old.shares, isEmpty);
      expect(old.lumpSum, isFalse);
      expect(old.toJson().containsKey('lumpSum'), isFalse);
      expect(old.toJson().containsKey('shares'), isFalse);
    });

    test('spoken report says what is still owed', () {
      final said = spokenReport(FarmTotals.of([credit]), const FrText(AppLanguage.telugu));
      expect(said, contains('షాపులకు ఇంకా 8,000 రూపాయలు ఇవ్వాలి.'));
    });

    test('voice: credit words mark the purchase pay-later', () {
      for (final words in [
        'యూరియా అరువు మీద 3000 కి తీసుకున్నా',
        'उधार में 3000 का यूरिया खरीदा',
        'ಉದ್ರಿ ಯೂರಿಯಾ 3000',
        'bought urea on credit for 3000',
      ]) {
        final p = parseFarmSpeech(words);
        expect(p.kind, RecordKind.expense, reason: words);
        expect(p.expense, ExpenseCategory.fertilizer, reason: words);
        expect(p.amount, 3000, reason: words);
        expect(p.payLater, isTrue, reason: words);
      }
      expect(parseFarmSpeech('యూరియా 1200 కి కొన్నాను').payLater, isFalse);
    });
  });

  group('Shared expenses — split by acres', () {
    CropSeason season(String id) => CropSeason(
          id: id,
          cropId: 'paddy',
          season: Season.kharif,
          year: 2026,
          startedOn: DateTime(2026, 6, 1),
        );
    final book = FarmBook(
      fields: [
        FarmField(id: 'f1', number: 1, acres: 2, seasons: [season('s1')]),
        FarmField(id: 'f2', number: 2, acres: 3, seasons: [season('s2')]),
      ],
      records: [
        FarmRecord(
          id: 'watch',
          kind: RecordKind.expense,
          date: DateTime(2026, 8, 1),
          expenseCategory: ExpenseCategory.watchman,
          amount: 10000,
          shares: const [
            CostShare(fieldId: 'f1', seasonId: 's1', acres: 2),
            CostShare(fieldId: 'f2', seasonId: 's2', acres: 3),
          ],
        ),
        FarmRecord(
          id: 'seed',
          kind: RecordKind.expense,
          date: DateTime(2026, 7, 1),
          fieldId: 'f1',
          seasonId: 's1',
          expenseCategory: ExpenseCategory.seeds,
          amount: 1000,
        ),
      ],
    );

    test('each crop gets its acre share; the whole farm gets it all', () {
      final s1 = FarmTotals.of(book.recordsForSeason('s1'));
      final s2 = FarmTotals.of(book.recordsForSeason('s2'));
      expect(s1.investment, 4000 + 1000); // 2 of 5 acres + its own seeds
      expect(s2.investment, 6000); // 3 of 5 acres
      expect(s1.byCategory[ExpenseCategory.watchman], 4000);
      expect(FarmTotals.of(book.records).investment, 11000);
    });

    test('listing shows the whole entry under each field it touches', () {
      expect(book.recordsTouchingSeason('s2').map((r) => r.id), ['watch']);
      expect(book.recordsTouchingSeason('s1').map((r) => r.id).toSet(),
          {'watch', 'seed'});
    });

    test('shared expense on credit: each field owes its share', () {
      final r = FarmRecord.fromJson({
        ...book.records.first.toJson(),
        'paymentStatus': 'pending',
        'paidAmount': 5000,
      });
      final part = r.portion(r.shares.last);
      expect(part.amount, 6000);
      expect(part.owed, 3000);
      expect(part.fieldId, 'f2');
      expect(part.seasonId, 's2');
    });

    test('no acres → split equally', () {
      const shares = [
        CostShare(fieldId: 'a', acres: 0),
        CostShare(fieldId: 'b', acres: 0),
      ];
      final r = FarmRecord(
          id: 'x', kind: RecordKind.expense, date: DateTime(2026), amount: 900,
          shares: shares);
      expect(r.portion(shares.first).amount, 450);
    });

    test('JSON round trip keeps the shares', () {
      final back = FarmBook.fromJson(book.toJson());
      final r = back.records.first;
      expect(r.shares.length, 2);
      expect(r.shares.last.acres, 3);
      expect(r.shares.last.seasonId, 's2');
      expect(FarmTotals.of(back.recordsForSeason('s2')).investment, 6000);
    });
  });

  group('Whole-lot sale (orchard contract)', () {
    final deal = FarmRecord(
      id: 'm',
      kind: RecordKind.sale,
      date: DateTime(2026, 4, 1),
      amount: 200000,
      lumpSum: true,
      paymentStatus: PaymentStatus.pending,
      receivedAmount: 50000,
      buyerName: 'Trader',
    );

    test('income with no quantity; the advance is in hand, the rest is due', () {
      expect(deal.income, 200000);
      expect(deal.received, 50000);
      expect(deal.due, 150000);
      final t = FarmTotals.of([deal]);
      expect(t.productionQuintals, 0);
      expect(t.pendingPayments, 150000);
      expect(t.hasIncome, isTrue);
      final back = FarmRecord.fromJson(deal.toJson());
      expect(back.lumpSum, isTrue);
      expect(back.quantity, isNull);
    });

    test('it has its own label and picture', () {
      const t = FrText(AppLanguage.english);
      expect(recordLabel(deal, t), 'Whole-lot sale');
      expect(recordEmoji(deal), '🤝');
    });

    test('voice: “mango garden for 2 lakh, advance 50 thousand”', () {
      for (final words in [
        'మామిడి తోట 2 లక్షలకు అమ్మాను అడ్వాన్స్ 50 వేలు',
        'आम का बाग 2 लाख में बेचा बयाना 50 हज़ार',
        'ಮಾವಿನ ತೋಟ 2 ಲಕ್ಷಕ್ಕೆ ಮಾರಿದೆ ಮುಂಗಡ 50 ಸಾವಿರ',
        'sold the mango orchard for 2 lakh, advance 50 thousand',
      ]) {
        final p = parseFarmSpeech(words);
        expect(p.kind, RecordKind.sale, reason: words);
        expect(p.cropId, 'mango', reason: words);
        expect(p.lumpSum, isTrue, reason: words);
        expect(p.amount, 200000, reason: words);
        expect(p.advance, 50000, reason: words);
      }
    });

    test('a sale by weight is not a lump sum', () {
      final p = parseFarmSpeech('20 క్వింటాళ్ల ధాన్యం 2500 కి అమ్మాను');
      expect(p.lumpSum, isFalse);
      expect(p.advance, isNull);
    });
  });

  group('Record book actions', () {
    Future<FarmRecordsNotifier> freshBook() async {
      SharedPreferences.setMockInitialValues({});
      final n = FarmRecordsNotifier(FarmRecordsRepository());
      await Future<void>.delayed(Duration.zero);
      return n;
    }

    test('pay the shop in parts, then it counts as paid', () async {
      final n = await freshBook();
      await n.addRecord(FarmRecord(
        id: 'c',
        kind: RecordKind.expense,
        date: DateTime(2026, 7, 1),
        expenseCategory: ExpenseCategory.pesticide,
        amount: 5000,
        paymentStatus: PaymentStatus.pending,
        shopName: 'Agro shop',
      ));
      await n.payShop('c', 2000);
      expect(n.book.records.single.owed, 3000);
      await n.payShop('c', 3000);
      final r = n.book.records.single;
      expect(r.onCredit, isFalse);
      expect(r.owed, 0);
      expect(r.paidAmount, isNull);
    });

    test('“paid in full” clears a shop debt', () async {
      final n = await freshBook();
      await n.addRecord(FarmRecord(
        id: 'c',
        kind: RecordKind.expense,
        date: DateTime(2026, 7, 1),
        amount: 5000,
        paymentStatus: PaymentStatus.pending,
        paidAmount: 1000,
      ));
      await n.markPaid('c');
      expect(FarmTotals.of(n.book.records).owed, 0);
    });

    test('shared expense is tied to each field’s current crop', () async {
      final n = await freshBook();
      final a = await n.addField(cropId: 'mango', season: Season.orchard, acres: 4);
      final b = await n.addField(cropId: 'gram', season: Season.rabi, acres: 1);
      final saved = await n.addRecord(FarmRecord(
        id: 'w',
        kind: RecordKind.expense,
        date: DateTime(2026, 12, 1),
        expenseCategory: ExpenseCategory.watchman,
        amount: 5000,
        shares: [
          CostShare(fieldId: a.id, acres: 4),
          CostShare(fieldId: b.id, acres: 1),
        ],
      ));
      expect(saved.fieldId, isNull);
      expect(saved.shares.map((s) => s.seasonId),
          [a.currentSeason!.id, b.currentSeason!.id]);
      expect(FarmTotals.of(n.book.recordsForSeason(b.currentSeason!.id)).investment,
          1000);

      // A new crop on field B later does not move the old share.
      await n.startNewSeason(fieldId: b.id, cropId: 'soybean', season: Season.kharif);
      await n.updateRecord(FarmRecord.fromJson(
          {...saved.toJson(), 'amount': 10000}..remove('seasonId')
            ..['shares'] = [
              for (final s in saved.shares) (s.toJson()..remove('seasonId'))
            ]));
      final edited = n.book.records.single;
      expect(edited.shares.last.seasonId, b.currentSeason!.id);
      expect(edited.amount, 10000);

      // Deleting field B keeps field A's part only.
      await n.deleteField(b.id);
      final left = n.book.records.single;
      expect(left.shares.single.fieldId, a.id);
      expect(left.amount, 8000);
    });
  });
}
