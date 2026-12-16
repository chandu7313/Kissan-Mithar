// Farm Records — "Every Farm. Every Activity. Every Rupee."
//
// Plain data classes for the farmer's digital record book. Everything is
// stored on the phone (see farm_records_repository.dart) so it works in the
// field without signal.

/// Cropping season. Orchards are long-term, so they get their own bucket.
enum Season { kharif, rabi, summer, orchard }

/// What a record is about. Each kind has its own entry flow.
enum RecordKind { expense, activity, harvest, sale, problem }

/// Expense categories (My Expenses).
enum ExpenseCategory {
  seeds,
  fertilizer,
  pesticide,
  labour,
  machinery,
  irrigation,
  transport,
  landPrep,
  harvesting,
  landRent,
  loanInterest,
  watchman,
  other,
}

/// Farm operations (Farm Operation Records).
enum ActivityType {
  landPrep,
  sowing,
  transplanting,
  irrigation,
  spraying,
  weeding,
  fertilizing,
  harvesting,
  pruning,
}

/// Pest, disease and weather problems.
enum ProblemType { pest, disease, heavyRain, drought, hailstorm, strongWind }

enum QuantityUnit { quintal, kg, tonne, bag }

enum PaymentStatus { paid, pending }

enum Grade { a, b, c }

T _enumByName<T extends Enum>(List<T> values, Object? name, T fallback) {
  if (name is! String) return fallback;
  for (final v in values) {
    if (v.name == name) return v;
  }
  return fallback;
}

T? _enumByNameOrNull<T extends Enum>(List<T> values, Object? name) {
  if (name is! String) return null;
  for (final v in values) {
    if (v.name == name) return v;
  }
  return null;
}

double? _toDouble(Object? v) {
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v);
  return null;
}

/// A crop catalogue entry. Crops are shown as pictures (emoji) so a farmer
/// can choose without reading.
class CropInfo {
  final String id;
  final String emoji;
  final bool isOrchard;

  const CropInfo(this.id, this.emoji, {this.isOrchard = false});
}

const List<CropInfo> kCrops = [
  CropInfo('paddy', '🌾'),
  CropInfo('chilli', '🌶️'),
  CropInfo('cotton', '☁️'),
  CropInfo('maize', '🌽'),
  CropInfo('groundnut', '🥜'),
  CropInfo('redgram', '🫘'),
  CropInfo('tomato', '🍅'),
  CropInfo('onion', '🧅'),
  CropInfo('wheat', '🌿'),
  CropInfo('sugarcane', '🎋'),
  CropInfo('vegetables', '🥬'),
  CropInfo('mango', '🥭', isOrchard: true),
  CropInfo('banana', '🍌', isOrchard: true),
  CropInfo('coconut', '🥥', isOrchard: true),
  CropInfo('citrus', '🍋', isOrchard: true),
  CropInfo('guava', '🍐', isOrchard: true),
  CropInfo('pomegranate', '🍎', isOrchard: true),
  CropInfo('other', '🌱'),
];

CropInfo cropById(String id) =>
    kCrops.firstWhere((c) => c.id == id, orElse: () => kCrops.last);

/// One field / plot together with the crop currently (or last) grown on it.
///
/// When a season ends the farmer starts a new season on the same field;
/// the old one stays as a [CropSeason] in history for comparison.
class FarmField {
  final String id;
  final int number;
  final double acres;
  final String? nickname;

  // Orchard / long-term asset details (optional).
  final int? treeCount;
  final int? plantingYear;

  final List<CropSeason> seasons;

  const FarmField({
    required this.id,
    required this.number,
    required this.acres,
    this.nickname,
    this.treeCount,
    this.plantingYear,
    this.seasons = const [],
  });

  CropSeason? get currentSeason {
    for (final s in seasons.reversed) {
      if (s.active) return s;
    }
    return seasons.isEmpty ? null : seasons.last;
  }

  FarmField copyWith({
    double? acres,
    String? nickname,
    int? treeCount,
    int? plantingYear,
    List<CropSeason>? seasons,
  }) {
    return FarmField(
      id: id,
      number: number,
      acres: acres ?? this.acres,
      nickname: nickname ?? this.nickname,
      treeCount: treeCount ?? this.treeCount,
      plantingYear: plantingYear ?? this.plantingYear,
      seasons: seasons ?? this.seasons,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'number': number,
        'acres': acres,
        if (nickname != null) 'nickname': nickname,
        if (treeCount != null) 'treeCount': treeCount,
        if (plantingYear != null) 'plantingYear': plantingYear,
        'seasons': seasons.map((s) => s.toJson()).toList(),
      };

  factory FarmField.fromJson(Map<String, dynamic> json) => FarmField(
        id: json['id'] as String,
        number: (json['number'] as num?)?.toInt() ?? 1,
        acres: _toDouble(json['acres']) ?? 0,
        nickname: json['nickname'] as String?,
        treeCount: (json['treeCount'] as num?)?.toInt(),
        plantingYear: (json['plantingYear'] as num?)?.toInt(),
        seasons: ((json['seasons'] as List?) ?? const [])
            .whereType<Map>()
            .map((m) => CropSeason.fromJson(Map<String, dynamic>.from(m)))
            .toList(),
      );
}

/// A crop grown on a field in one season (e.g. Paddy · Kharif 2026).
class CropSeason {
  final String id;
  final String cropId;
  final Season season;
  final int year;
  final DateTime startedOn;
  final bool active;

  const CropSeason({
    required this.id,
    required this.cropId,
    required this.season,
    required this.year,
    required this.startedOn,
    this.active = true,
  });

  CropSeason copyWith({bool? active}) => CropSeason(
        id: id,
        cropId: cropId,
        season: season,
        year: year,
        startedOn: startedOn,
        active: active ?? this.active,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'cropId': cropId,
        'season': season.name,
        'year': year,
        'startedOn': startedOn.toIso8601String(),
        'active': active,
      };

  factory CropSeason.fromJson(Map<String, dynamic> json) => CropSeason(
        id: json['id'] as String,
        cropId: json['cropId'] as String? ?? 'other',
        season: _enumByName(Season.values, json['season'], Season.kharif),
        year: (json['year'] as num?)?.toInt() ?? DateTime.now().year,
        startedOn: DateTime.tryParse(json['startedOn'] as String? ?? '') ??
            DateTime.now(),
        active: json['active'] as bool? ?? true,
      );
}

/// A single entry in the record book. Only [kind] is required — the farmer
/// can save without filling every field.
class FarmRecord {
  final String id;
  final RecordKind kind;
  final String? fieldId;
  final String? seasonId;
  final DateTime date;

  final ExpenseCategory? expenseCategory;
  final ActivityType? activityType;
  final ProblemType? problemType;

  /// Money spent (expense / activity / problem treatment) or total received
  /// (sale). Rupees.
  final double? amount;

  /// Harvested or sold quantity.
  final double? quantity;
  final QuantityUnit? unit;

  /// Sale price per unit.
  final double? pricePerUnit;

  /// Labour details — total is computed as workers × days × wage.
  final int? workers;
  final int? days;
  final double? wagePerDay;

  final String? buyerName;
  final PaymentStatus? paymentStatus;

  /// For a sale whose money is still due: how much has come in so far
  /// (an advance or part payment). Ignored once the sale is paid in full.
  final double? receivedAmount;
  final Grade? grade;

  final String? note;
  final String? photoPath;

  /// The raw words when the record came from voice entry.
  final String? voiceText;

  const FarmRecord({
    required this.id,
    required this.kind,
    required this.date,
    this.fieldId,
    this.seasonId,
    this.expenseCategory,
    this.activityType,
    this.problemType,
    this.amount,
    this.quantity,
    this.unit,
    this.pricePerUnit,
    this.workers,
    this.days,
    this.wagePerDay,
    this.buyerName,
    this.paymentStatus,
    this.receivedAmount,
    this.grade,
    this.note,
    this.photoPath,
    this.voiceText,
  });

  /// Money that went OUT of the farmer's pocket for this record.
  double get spend {
    switch (kind) {
      case RecordKind.expense:
      case RecordKind.activity:
      case RecordKind.problem:
        return amount ?? 0;
      case RecordKind.harvest:
      case RecordKind.sale:
        return 0;
    }
  }

  /// Money that came IN from this record.
  double get income {
    if (kind != RecordKind.sale) return 0;
    if (amount != null) return amount!;
    if (quantity != null && pricePerUnit != null) {
      return quantity! * pricePerUnit!;
    }
    return 0;
  }

  /// Sale money actually in the farmer's hand.
  double get received {
    if (kind != RecordKind.sale) return 0;
    if (paymentStatus != PaymentStatus.pending) return income;
    final got = receivedAmount ?? 0;
    return got > income ? income : got;
  }

  /// Sale money the buyer still owes.
  double get due => income - received;

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind.name,
        'date': date.toIso8601String(),
        if (fieldId != null) 'fieldId': fieldId,
        if (seasonId != null) 'seasonId': seasonId,
        if (expenseCategory != null) 'expenseCategory': expenseCategory!.name,
        if (activityType != null) 'activityType': activityType!.name,
        if (problemType != null) 'problemType': problemType!.name,
        if (amount != null) 'amount': amount,
        if (quantity != null) 'quantity': quantity,
        if (unit != null) 'unit': unit!.name,
        if (pricePerUnit != null) 'pricePerUnit': pricePerUnit,
        if (workers != null) 'workers': workers,
        if (days != null) 'days': days,
        if (wagePerDay != null) 'wagePerDay': wagePerDay,
        if (buyerName != null) 'buyerName': buyerName,
        if (paymentStatus != null) 'paymentStatus': paymentStatus!.name,
        if (receivedAmount != null) 'receivedAmount': receivedAmount,
        if (grade != null) 'grade': grade!.name,
        if (note != null) 'note': note,
        if (photoPath != null) 'photoPath': photoPath,
        if (voiceText != null) 'voiceText': voiceText,
      };

  factory FarmRecord.fromJson(Map<String, dynamic> json) => FarmRecord(
        id: json['id'] as String,
        kind: _enumByName(RecordKind.values, json['kind'], RecordKind.expense),
        date: DateTime.tryParse(json['date'] as String? ?? '') ??
            DateTime.now(),
        fieldId: json['fieldId'] as String?,
        seasonId: json['seasonId'] as String?,
        expenseCategory:
            _enumByNameOrNull(ExpenseCategory.values, json['expenseCategory']),
        activityType:
            _enumByNameOrNull(ActivityType.values, json['activityType']),
        problemType: _enumByNameOrNull(ProblemType.values, json['problemType']),
        amount: _toDouble(json['amount']),
        quantity: _toDouble(json['quantity']),
        unit: _enumByNameOrNull(QuantityUnit.values, json['unit']),
        pricePerUnit: _toDouble(json['pricePerUnit']),
        workers: (json['workers'] as num?)?.toInt(),
        days: (json['days'] as num?)?.toInt(),
        wagePerDay: _toDouble(json['wagePerDay']),
        buyerName: json['buyerName'] as String?,
        paymentStatus:
            _enumByNameOrNull(PaymentStatus.values, json['paymentStatus']),
        receivedAmount: _toDouble(json['receivedAmount']),
        grade: _enumByNameOrNull(Grade.values, json['grade']),
        note: json['note'] as String?,
        photoPath: json['photoPath'] as String?,
        voiceText: json['voiceText'] as String?,
      );
}

/// The four big numbers on the Reports screen.
class FarmTotals {
  final double investment;
  final double income;

  /// Sale money actually received (income minus what buyers still owe).
  final double received;
  final double harvestedQuintals;
  final double soldQuintals;
  final double pendingPayments;
  final Map<ExpenseCategory, double> byCategory;

  const FarmTotals({
    this.investment = 0,
    this.income = 0,
    this.received = 0,
    this.harvestedQuintals = 0,
    this.soldQuintals = 0,
    this.pendingPayments = 0,
    this.byCategory = const {},
  });

  /// Money left in hand: only what was actually received, minus all spending.
  /// Money a buyer still owes is never counted as profit.
  double get profit => received - investment;

  /// No money has come in yet — profit/loss is not meaningful mid-season.
  bool get hasIncome => received > 0;

  /// Quintals produced. If the farmer skipped the harvest entry and only
  /// recorded a sale, what was sold is at least what was produced.
  double get productionQuintals =>
      harvestedQuintals > soldQuintals ? harvestedQuintals : soldQuintals;

  /// Convert any quantity to quintals so different units add up.
  static double toQuintals(double qty, QuantityUnit? unit) {
    switch (unit) {
      case QuantityUnit.kg:
        return qty / 100;
      case QuantityUnit.tonne:
        return qty * 10;
      case QuantityUnit.bag:
        // A standard gunny bag of grain is ~50 kg.
        return qty / 2;
      case QuantityUnit.quintal:
      case null:
        return qty;
    }
  }

  static FarmTotals of(Iterable<FarmRecord> records) {
    double investment = 0, income = 0, received = 0, harvested = 0, sold = 0, pending = 0;
    final byCategory = <ExpenseCategory, double>{};
    for (final r in records) {
      investment += r.spend;
      income += r.income;
      received += r.received;
      if (r.spend > 0) {
        final cat = r.expenseCategory ?? _categoryForActivity(r);
        byCategory[cat] = (byCategory[cat] ?? 0) + r.spend;
      }
      if (r.kind == RecordKind.harvest && r.quantity != null) {
        harvested += toQuintals(r.quantity!, r.unit);
      }
      if (r.kind == RecordKind.sale) {
        if (r.quantity != null) sold += toQuintals(r.quantity!, r.unit);
        pending += r.due;
      }
    }
    return FarmTotals(
      investment: investment,
      income: income,
      received: received,
      harvestedQuintals: harvested,
      soldQuintals: sold,
      pendingPayments: pending,
      byCategory: byCategory,
    );
  }

  static ExpenseCategory _categoryForActivity(FarmRecord r) {
    if (r.kind == RecordKind.problem) return ExpenseCategory.pesticide;
    switch (r.activityType) {
      case ActivityType.landPrep:
        return ExpenseCategory.landPrep;
      case ActivityType.irrigation:
        return ExpenseCategory.irrigation;
      case ActivityType.spraying:
        return ExpenseCategory.pesticide;
      case ActivityType.fertilizing:
        return ExpenseCategory.fertilizer;
      case ActivityType.harvesting:
        return ExpenseCategory.harvesting;
      case ActivityType.sowing:
      case ActivityType.transplanting:
      case ActivityType.weeding:
      case ActivityType.pruning:
        return ExpenseCategory.labour;
      case null:
        return ExpenseCategory.other;
    }
  }
}

/// The whole record book, persisted as one JSON document.
class FarmBook {
  final List<FarmField> fields;
  final List<FarmRecord> records;

  const FarmBook({this.fields = const [], this.records = const []});

  FarmField? fieldById(String? id) {
    if (id == null) return null;
    for (final f in fields) {
      if (f.id == id) return f;
    }
    return null;
  }

  double get totalAcres => fields.fold(0, (sum, f) => sum + f.acres);

  Map<String, dynamic> toJson() => {
        'version': 1,
        'fields': fields.map((f) => f.toJson()).toList(),
        'records': records.map((r) => r.toJson()).toList(),
      };

  factory FarmBook.fromJson(Map<String, dynamic> json) => FarmBook(
        fields: ((json['fields'] as List?) ?? const [])
            .whereType<Map>()
            .map((m) => FarmField.fromJson(Map<String, dynamic>.from(m)))
            .toList(),
        records: ((json['records'] as List?) ?? const [])
            .whereType<Map>()
            .map((m) => FarmRecord.fromJson(Map<String, dynamic>.from(m)))
            .toList(),
      );
}

/// Season for a given date in the Indian cropping calendar.
Season seasonForDate(DateTime d) {
  if (d.month >= 6 && d.month <= 10) return Season.kharif;
  if (d.month >= 11 || d.month <= 2) return Season.rabi;
  return Season.summer;
}
