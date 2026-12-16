import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/features/farm_records/presentation/farm_records_strings.dart';
import 'package:kissan_mithar/features/farm_records/presentation/screens/reports_screen.dart';
import 'package:kissan_mithar/features/farm_records/domain/farm_record_models.dart';
import 'package:kissan_mithar/features/farm_records/domain/voice_record_parser.dart';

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
}
