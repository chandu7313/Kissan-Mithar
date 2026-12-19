import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../shared/widgets/privacy_disclosure_dialog.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';
import '../widgets/local_image_io.dart'
    if (dart.library.html) '../widgets/local_image_web.dart';

enum _Step { field, saleType, category, labour, amount, quantity, price, finish }

/// Field-step tiles that are not a single field.
const _wholeFarm = '__whole_farm';
const _someFields = '__some_fields';

/// One screen for every kind of record. It walks the farmer through a few
/// picture steps; "Save" is available at any point so nothing is mandatory.
class AddRecordScreen extends ConsumerStatefulWidget {
  final RecordKind kind;
  final String? fieldId;
  final FarmRecord? prefill;

  /// Correcting a saved entry: [prefill] is that entry and Save replaces it.
  final bool editing;

  const AddRecordScreen({
    super.key,
    required this.kind,
    this.fieldId,
    this.prefill,
    this.editing = false,
  });

  @override
  ConsumerState<AddRecordScreen> createState() => _AddRecordScreenState();
}

class _AddRecordScreenState extends ConsumerState<AddRecordScreen> {
  int _stepIndex = 0;
  bool _saving = false;

  String? _fieldId;
  ExpenseCategory? _expense;
  ActivityType? _activity;
  ProblemType? _problem;
  String _amount = '';
  String _quantity = '';
  String _price = '';
  QuantityUnit _unit = QuantityUnit.quintal;
  double _workers = 0;
  double _days = 1;
  double _wage = 500;
  PaymentStatus? _payment;
  Grade? _grade;
  DateTime _date = DateTime.now();
  String? _photoPath;
  final _buyer = TextEditingController();
  final _shop = TextEditingController();
  String? _voiceText;

  /// Fields sharing this expense (2+ = shared by acres). Empty = one field.
  final Set<String> _splitIds = {};

  /// The farmer chose "Some fields" and is tapping fields one by one.
  bool _multiPick = false;

  /// Sale: true = whole lot for one price (orchard contract), false = by
  /// weight, null = not chosen yet (treated as by weight).
  bool? _lump;

  /// Sale on credit: advance / money already received.
  String _advance = '';

  RecordKind get kind => widget.kind;

  @override
  void initState() {
    super.initState();
    final p = widget.prefill;
    _fieldId = widget.fieldId ?? p?.fieldId;
    if (p != null) {
      _expense = p.expenseCategory;
      _activity = p.activityType;
      _problem = p.problemType;
      if (p.amount != null) _amount = qty(p.amount!);
      if (p.quantity != null) _quantity = qty(p.quantity!);
      if (p.pricePerUnit != null) _price = qty(p.pricePerUnit!);
      _unit = p.unit ?? QuantityUnit.quintal;
      if (p.workers != null) _workers = p.workers!.toDouble();
      if (p.days != null) _days = p.days!.toDouble();
      if (p.wagePerDay != null) _wage = p.wagePerDay!;
      _payment = p.paymentStatus;
      _buyer.text = p.buyerName ?? '';
      _shop.text = p.shopName ?? '';
      if (p.receivedAmount != null) _advance = qty(p.receivedAmount!);
      if (p.kind == RecordKind.sale) {
        _lump = p.lumpSum || (p.quantity == null && p.amount != null);
      }
      if (p.isShared) {
        _splitIds.addAll(p.shares.map((s) => s.fieldId));
        final all = ref.read(farmRecordsProvider).book.fields.map((f) => f.id);
        _multiPick = !all.every(_splitIds.contains);
      }
      _voiceText = p.voiceText;
      _grade = p.grade;
      _photoPath = p.photoPath;
      if (widget.editing) _date = p.date;
    }
    // With exactly one field there is nothing to choose.
    final fields = ref.read(farmRecordsProvider).book.fields;
    if (_fieldId == null && fields.length == 1) _fieldId = fields.first.id;
    WidgetsBinding.instance.addPostFrameCallback((_) => _speakQuestion());
  }

  @override
  void dispose() {
    _buyer.dispose();
    _shop.dispose();
    super.dispose();
  }

  List<_Step> get _steps {
    final showField = widget.fieldId == null &&
        ref.read(farmRecordsProvider).book.fields.length > 1;
    return [
      if (showField) _Step.field,
      if (kind == RecordKind.sale) _Step.saleType,
      switch (kind) {
        RecordKind.expense => _Step.category,
        RecordKind.activity => _Step.category,
        RecordKind.problem => _Step.category,
        RecordKind.harvest => _Step.quantity,
        RecordKind.sale => _isLump ? _Step.amount : _Step.quantity,
      },
      if (kind == RecordKind.expense && _expense == ExpenseCategory.labour) _Step.labour,
      if (kind == RecordKind.expense ||
          kind == RecordKind.activity ||
          kind == RecordKind.problem)
        if (!(kind == RecordKind.expense && _expense == ExpenseCategory.labour))
          _Step.amount,
      if (kind == RecordKind.sale && !_isLump) _Step.price,
      _Step.finish,
    ];
  }

  _Step get _step {
    final s = _steps;
    return s[_stepIndex.clamp(0, s.length - 1)];
  }

  String _question(FrText t) {
    switch (_step) {
      case _Step.field:
        return _multiPick ? t('pickFields') : t('qWhichField');
      case _Step.saleType:
        return t('qHowSold');
      case _Step.category:
        return switch (kind) {
          RecordKind.activity => t('qWhatWork'),
          RecordKind.problem => t('qWhatProblem'),
          _ => t('qWhatExpense'),
        };
      case _Step.labour:
        return t('exp_labour');
      case _Step.amount:
        return kind == RecordKind.sale ? t('qDealMoney') : t('qHowMuchMoney');
      case _Step.quantity:
        return t('qHowMuchCrop');
      case _Step.price:
        return t('qPrice');
      case _Step.finish:
        return switch (kind) {
          RecordKind.sale => t('qPayment'),
          RecordKind.harvest => t('qQuality'),
          RecordKind.expense => t('qPaidNow'),
          _ => t('billPhoto'),
        };
    }
  }

  void _speakQuestion() {
    if (!mounted) return;
    frSpeak(ref, _question(ref.read(frTextProvider)));
  }

  void _next() {
    if (_stepIndex < _steps.length - 1) {
      setState(() => _stepIndex++);
      Future.delayed(const Duration(milliseconds: 700), _speakQuestion);
    }
  }

  void _back() {
    if (_stepIndex > 0) setState(() => _stepIndex--);
  }

  /// Pick and move on, so one tap does the job.
  void _pickAndAdvance(VoidCallback set) {
    setState(set);
    Future.delayed(const Duration(milliseconds: 350), () {
      if (mounted) _next();
    });
  }

  double get _labourTotal => _workers * _days * _wage;

  bool get _isLump => kind == RecordKind.sale && _lump == true;

  /// Shared by 2+ fields (only expenses can be shared).
  bool get _isShared => kind == RecordKind.expense && _splitIds.length >= 2;

  /// Field-step tile currently highlighted.
  String? _fieldTileSelected(FarmBook book) {
    if (_splitIds.isEmpty) return _fieldId;
    final all = book.fields.every((f) => _splitIds.contains(f.id));
    return all && !_multiPick ? _wholeFarm : _someFields;
  }

  void _onFieldTile(String id, FarmBook book) {
    if (id == _wholeFarm) {
      _pickAndAdvance(() {
        _multiPick = false;
        _fieldId = null;
        _splitIds
          ..clear()
          ..addAll(book.fields.map((f) => f.id));
      });
    } else if (id == _someFields) {
      setState(() {
        _multiPick = true;
        _fieldId = null;
        _splitIds.clear();
      });
      _speakQuestion();
    } else {
      _pickAndAdvance(() {
        _splitIds.clear();
        _fieldId = id;
      });
    }
  }

  /// Each sharing field's part, by acres. Keeps the acres saved before for
  /// a field when correcting an entry.
  List<CostShare> _shares(FarmBook book) {
    final old = widget.editing ? widget.prefill?.shares ?? const <CostShare>[] : const <CostShare>[];
    return [
      for (final f in book.fields)
        if (_splitIds.contains(f.id))
          CostShare(
            fieldId: f.id,
            acres: old.where((s) => s.fieldId == f.id).firstOrNull?.acres ?? f.acres,
          ),
    ];
  }

  double? get _amountValue {
    if (kind == RecordKind.expense && _expense == ExpenseCategory.labour) {
      return _labourTotal > 0 ? _labourTotal : double.tryParse(_amount);
    }
    return double.tryParse(_amount);
  }

  double? get _saleTotal {
    final q = double.tryParse(_quantity);
    final p = double.tryParse(_price);
    if (q == null || p == null) return null;
    return q * p;
  }

  Future<void> _takePhoto() async {
    if (!kIsWeb) {
      final allowed = await PrivacyDisclosureDialog.ensureCameraConsent(
        context,
        langCode: ref.read(languageNotifierProvider).code,
      );
      if (!allowed || !mounted) return;
    }
    try {
      final picked = await ImagePicker().pickImage(
        source: kIsWeb ? ImageSource.gallery : ImageSource.camera,
        imageQuality: 60,
        maxWidth: 1600,
      );
      if (picked == null) return;
      final kept = await keepPhoto(picked.path);
      if (mounted) setState(() => _photoPath = kept);
    } catch (e) {
      debugPrint('[FarmRecords] photo failed: $e');
    }
  }

  Future<void> _pickDate() async {
    final d = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(DateTime.now().year - 5),
      lastDate: DateTime.now(),
    );
    if (d != null) setState(() => _date = d);
  }

  /// Something worth keeping has been entered. Stops empty ₹0 entries.
  bool get _canSave {
    switch (kind) {
      case RecordKind.expense:
        return (_amountValue ?? 0) > 0;
      case RecordKind.activity:
        return _activity != null;
      case RecordKind.problem:
        return _problem != null;
      case RecordKind.harvest:
        return (double.tryParse(_quantity) ?? 0) > 0;
      case RecordKind.sale:
        return _isLump
            ? (double.tryParse(_amount) ?? 0) > 0
            : (double.tryParse(_quantity) ?? 0) > 0;
    }
  }

  /// What still has to be filled in before Save works.
  String _missingHint(FrText t) => switch (kind) {
        RecordKind.expense => t('enterAmountFirst'),
        RecordKind.activity => t('qWhatWork'),
        RecordKind.problem => t('qWhatProblem'),
        RecordKind.sale when _isLump => t('enterAmountFirst'),
        RecordKind.harvest || RecordKind.sale => t('qHowMuchCrop'),
      };

  Future<void> _save() async {
    if (_saving || !_canSave) return;
    setState(() => _saving = true);
    final t = ref.read(frTextProvider);
    final isLabour = kind == RecordKind.expense && _expense == ExpenseCategory.labour;
    final old = widget.editing ? widget.prefill : null;
    final book = ref.read(farmRecordsProvider).book;
    final isSale = kind == RecordKind.sale;
    final isExpense = kind == RecordKind.expense;
    final pending = _payment == PaymentStatus.pending;
    final advance = double.tryParse(_advance) ?? 0;
    final shop = _shop.text.trim();
    final record = FarmRecord(
      id: old?.id ?? newId('rec'),
      kind: kind,
      date: _date,
      fieldId: _isShared
          ? null
          : (isExpense && _splitIds.length == 1 ? _splitIds.first : _fieldId),
      shares: _isShared ? _shares(book) : const [],
      expenseCategory: kind == RecordKind.expense ? (_expense ?? ExpenseCategory.other) : null,
      activityType: kind == RecordKind.activity ? _activity : null,
      problemType: kind == RecordKind.problem ? _problem : null,
      amount: isSale
          ? (_isLump ? double.tryParse(_amount) : _saleTotal)
          : _amountValue,
      quantity: _isLump ? null : double.tryParse(_quantity),
      unit: (isSale && !_isLump) || kind == RecordKind.harvest ? _unit : null,
      pricePerUnit: isSale && !_isLump ? double.tryParse(_price) : null,
      lumpSum: _isLump,
      workers: isLabour && _workers > 0 ? _workers.round() : null,
      days: isLabour && _workers > 0 ? _days.round() : null,
      wagePerDay: isLabour && _workers > 0 ? _wage : null,
      buyerName: _buyer.text.trim().isEmpty ? null : _buyer.text.trim(),
      paymentStatus: isSale
          ? (_payment ?? PaymentStatus.paid)
          : (isExpense && pending ? PaymentStatus.pending : null),
      receivedAmount: isSale && pending && advance > 0 ? advance : null,
      shopName: isExpense && pending && shop.isNotEmpty ? shop : null,
      paidAmount: isExpense && pending ? old?.paidAmount : null,
      grade: _grade,
      note: old?.note,
      photoPath: _photoPath,
      voiceText: _voiceText,
    );
    final notifier = ref.read(farmRecordsProvider.notifier);
    if (old != null) {
      await notifier.updateRecord(record);
    } else {
      await notifier.addRecord(record);
    }
    frSpeak(ref, t('saySaved'));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(t('saved'), style: const TextStyle(fontSize: 18)),
        backgroundColor: AppColors.primaryGreen,
        duration: const Duration(seconds: 2),
      ),
    );
    if (context.canPop()) {
      context.pop(true);
    } else {
      context.go('/farm-records');
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = ref.watch(frTextProvider);
    final book = ref.watch(farmRecordsProvider).book;
    final steps = _steps;
    final isLast = _stepIndex >= steps.length - 1;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(title: '${kindEmoji(kind)} ${t.kind(kind)}'),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          _Progress(current: _stepIndex, total: steps.length),
          _ChosenSoFar(
            t: t,
            book: book,
            fieldId: _fieldId,
            sharedLabel: _splitIds.length >= 2 && kind == RecordKind.expense
                ? (book.fields.every((f) => _splitIds.contains(f.id))
                    ? '🏡 ${t('wholeFarm')}'
                    : '🔀 ${t('fieldsCount', [_splitIds.length])}')
                : null,
            emoji: _expense != null
                ? expenseEmoji(_expense!)
                : _activity != null
                    ? activityEmoji(_activity!)
                    : _problem != null
                        ? problemEmoji(_problem!)
                        : _isLump
                            ? '🤝'
                            : null,
            label: _expense != null
                ? t.expense(_expense!)
                : _activity != null
                    ? t.activity(_activity!)
                    : _problem != null
                        ? t.problem(_problem!)
                        : _isLump
                            ? t('lumpSale')
                            : null,
          ),
          QuestionHeader(_question(t)),
          _buildStep(t, book),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          child: Row(
            children: [
              if (_stepIndex > 0)
                Padding(
                  padding: const EdgeInsets.only(right: 10),
                  child: SizedBox(
                    height: 64,
                    width: 64,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        padding: EdgeInsets.zero,
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(18)),
                      ),
                      onPressed: _back,
                      child: const Icon(Icons.arrow_back_rounded, size: 30),
                    ),
                  ),
                ),
              if (!isLast) ...[
                Expanded(
                  child: SizedBox(
                    height: 64,
                    child: OutlinedButton.icon(
                      key: const ValueKey('fr-save-early'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.primaryGreen,
                        side: const BorderSide(color: AppColors.primaryGreen, width: 2),
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(18)),
                      ),
                      onPressed: _saving || !_canSave ? null : _save,
                      icon: const Icon(Icons.check_rounded, size: 28),
                      label: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(t('save'),
                            maxLines: 1,
                            style: const TextStyle(
                                fontSize: 18, fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: BigActionButton(
                    key: const ValueKey('fr-next'),
                    label: t('next'),
                    icon: Icons.arrow_forward_rounded,
                    onPressed: _next,
                  ),
                ),
              ] else
                Expanded(
                  child: BigActionButton(
                    key: const ValueKey('fr-save'),
                    label: _canSave ? t('save') : _missingHint(t),
                    icon: _canSave ? Icons.check_rounded : Icons.edit_rounded,
                    onPressed: _saving || !_canSave ? null : _save,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStep(FrText t, FarmBook book) {
    switch (_step) {
      case _Step.field:
        final fieldTiles = [
          for (final f in book.fields)
            PictureChoice(
              f.id,
              cropById(f.currentSeason?.cropId ?? 'other').emoji,
              '${t('field')} ${f.number.toString().padLeft(2, '0')}\n'
                  '${t.crop(f.currentSeason?.cropId ?? 'other')}',
            ),
        ];
        // Only expenses (rent, watchman, a tractor for all fields) are shared.
        if (kind != RecordKind.expense) {
          return PictureGrid<String>(
            columns: 2,
            emojiSize: 44,
            choices: fieldTiles,
            selected: _fieldId,
            onSelected: (id) => _pickAndAdvance(() => _fieldId = id),
          );
        }
        if (_multiPick) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              PictureGrid<String>(
                columns: 2,
                emojiSize: 44,
                choices: fieldTiles,
                isSelected: _splitIds.contains,
                onSelected: (id) => setState(() {
                  if (!_splitIds.remove(id)) _splitIds.add(id);
                }),
              ),
              const SizedBox(height: 12),
              _SplitPreview(
                t: t,
                book: book,
                fieldIds: _splitIds,
                amount: _amountValue,
              ),
            ],
          );
        }
        return PictureGrid<String>(
          columns: 2,
          emojiSize: 44,
          choices: [
            PictureChoice(_wholeFarm, '🏡',
                '${t('wholeFarm')}\n${qty(book.totalAcres)} ${t('acres')}'),
            ...fieldTiles,
            PictureChoice(_someFields, '🔀', t('manyFields')),
          ],
          selected: _fieldTileSelected(book),
          onSelected: (id) => _onFieldTile(id, book),
        );

      case _Step.saleType:
        return PictureGrid<bool>(
          columns: 2,
          emojiSize: 48,
          choices: [
            PictureChoice(false, '⚖️', t('byWeight')),
            PictureChoice(true, '🤝', t('lumpSale')),
          ],
          selected: _lump,
          onSelected: (v) => _pickAndAdvance(() => _lump = v),
        );

      case _Step.category:
        switch (kind) {
          case RecordKind.activity:
            return PictureGrid<ActivityType>(
              choices: [
                for (final a in ActivityType.values)
                  PictureChoice(a, activityEmoji(a), t.activity(a)),
              ],
              selected: _activity,
              onSelected: (a) => _pickAndAdvance(() => _activity = a),
            );
          case RecordKind.problem:
            return PictureGrid<ProblemType>(
              choices: [
                for (final p in ProblemType.values)
                  PictureChoice(p, problemEmoji(p), t.problem(p)),
              ],
              selected: _problem,
              onSelected: (p) => _pickAndAdvance(() => _problem = p),
            );
          default:
            return PictureGrid<ExpenseCategory>(
              choices: [
                for (final c in ExpenseCategory.values)
                  PictureChoice(c, expenseEmoji(c), t.expense(c)),
              ],
              selected: _expense,
              onSelected: (c) => _pickAndAdvance(() => _expense = c),
            );
        }

      case _Step.labour:
        return Column(
          children: [
            BigStepper(
              label: t('workers'),
              emoji: '👩‍🌾',
              value: _workers,
              presets: const [5, 10, 15, 20],
              onChanged: (v) => setState(() => _workers = v),
            ),
            const SizedBox(height: 10),
            BigStepper(
              label: t('days'),
              emoji: '📅',
              value: _days,
              min: 1,
              onChanged: (v) => setState(() => _days = v),
            ),
            const SizedBox(height: 10),
            BigStepper(
              label: t('wage'),
              emoji: '💵',
              value: _wage,
              step: 50,
              presets: const [300, 400, 500, 600],
              format: (v) => rupees(v),
              onChanged: (v) => setState(() => _wage = v),
            ),
            const SizedBox(height: 12),
            _TotalBanner(label: t('total'), value: rupees(_amountValue ?? 0)),
          ],
        );

      case _Step.amount:
        return BigNumberPad(
          value: _amount,
          prefix: '₹ ',
          quickAdds: _isLump ? const [10000, 50000, 100000] : const [500, 1000, 5000],
          onChanged: (v) => setState(() => _amount = v),
        );

      case _Step.quantity:
        return Column(
          children: [
            _UnitChips(
              t: t,
              selected: _unit,
              onSelected: (u) => setState(() => _unit = u),
            ),
            const SizedBox(height: 12),
            BigNumberPad(
              value: _quantity,
              allowDecimal: true,
              suffix: t.unit(_unit),
              onChanged: (v) => setState(() => _quantity = v),
            ),
          ],
        );

      case _Step.price:
        final total = _saleTotal;
        return Column(
          children: [
            BigNumberPad(
              value: _price,
              prefix: '₹ ',
              suffix: '/ ${t.unit(_unit)}',
              onChanged: (v) => setState(() => _price = v),
            ),
            if (total != null) ...[
              const SizedBox(height: 12),
              _TotalBanner(
                label: '${t('total')} ($_quantity ${t.unit(_unit)})',
                value: rupees(total),
              ),
            ],
          ],
        );

      case _Step.finish:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (kind == RecordKind.expense) ...[
              if (_isShared && (_amountValue ?? 0) > 0) ...[
                _SplitPreview(
                  t: t,
                  book: book,
                  fieldIds: _splitIds,
                  amount: _amountValue,
                ),
                const SizedBox(height: 16),
              ],
              PictureGrid<PaymentStatus>(
                columns: 2,
                emojiSize: 44,
                choices: [
                  PictureChoice(PaymentStatus.paid, '✅', t('paidNow')),
                  PictureChoice(PaymentStatus.pending, '📒', t('payLater')),
                ],
                selected: _payment,
                onSelected: (p) => setState(() => _payment = p),
              ),
              if (_payment == PaymentStatus.pending) ...[
                const SizedBox(height: 16),
                _NamePicker(
                  t: t,
                  controller: _shop,
                  emoji: '🏪',
                  question: t('qShop'),
                  names: book.knownNames(shops: true),
                  onChanged: () => setState(() {}),
                ),
              ],
              const SizedBox(height: 16),
            ],
            if (kind == RecordKind.sale) ...[
              PictureGrid<PaymentStatus>(
                columns: 2,
                emojiSize: 44,
                choices: [
                  PictureChoice(PaymentStatus.paid, '✅', t('paid')),
                  PictureChoice(PaymentStatus.pending, '⏳', t('pending')),
                ],
                selected: _payment,
                onSelected: (p) => setState(() => _payment = p),
              ),
              if (_payment == PaymentStatus.pending) ...[
                const SizedBox(height: 16),
                QuestionHeader(t('qAdvance')),
                BigNumberPad(
                  value: _advance,
                  prefix: '₹ ',
                  quickAdds: const [10000, 25000, 50000],
                  onChanged: (v) => setState(() => _advance = v),
                ),
              ],
              const SizedBox(height: 16),
              _NamePicker(
                t: t,
                controller: _buyer,
                emoji: '🧑‍💼',
                question: t('qBuyer'),
                names: book.knownNames(shops: false),
                onChanged: () => setState(() {}),
              ),
              const SizedBox(height: 16),
            ],
            if (kind == RecordKind.harvest) ...[
              PictureGrid<Grade>(
                choices: [
                  PictureChoice(Grade.a, '⭐⭐⭐', t.grade(Grade.a)),
                  PictureChoice(Grade.b, '⭐⭐', t.grade(Grade.b)),
                  PictureChoice(Grade.c, '⭐', t.grade(Grade.c)),
                ],
                emojiSize: 22,
                selected: _grade,
                onSelected: (g) => setState(() => _grade = g),
              ),
              const SizedBox(height: 16),
            ],
            Row(
              children: [
                Expanded(
                  child: _BigTileButton(
                    emoji: _photoPath == null ? '📷' : '✅',
                    label: kind == RecordKind.problem ? t('photo') : t('billPhoto'),
                    onTap: _takePhoto,
                    child: _photoPath == null ? null : billImage(_photoPath!, size: 56),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _BigTileButton(
                    emoji: '📅',
                    label: _isToday(_date) ? t('today') : DateFormat('d MMM yyyy').format(_date),
                    onTap: _pickDate,
                  ),
                ),
              ],
            ),
            if (_voiceText != null) ...[
              const SizedBox(height: 12),
              Text('🎤 “$_voiceText”',
                  style: const TextStyle(fontSize: 15, color: AppColors.textSecondary)),
            ],
          ],
        );
    }
  }

  bool _isToday(DateTime d) {
    final n = DateTime.now();
    return d.year == n.year && d.month == n.month && d.day == n.day;
  }
}

class _Progress extends StatelessWidget {
  final int current;
  final int total;
  const _Progress({required this.current, required this.total});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: LinearProgressIndicator(
          minHeight: 10,
          value: (current + 1) / total,
          backgroundColor: AppColors.border,
          color: AppColors.primaryGreen,
        ),
      ),
    );
  }
}

class _ChosenSoFar extends StatelessWidget {
  final FrText t;
  final FarmBook book;
  final String? fieldId;
  final String? emoji;
  final String? label;
  final String? sharedLabel;

  const _ChosenSoFar({
    required this.t,
    required this.book,
    required this.fieldId,
    this.emoji,
    this.label,
    this.sharedLabel,
  });

  @override
  Widget build(BuildContext context) {
    final f = book.fieldById(fieldId);
    if (f == null && emoji == null && sharedLabel == null) {
      return const SizedBox.shrink();
    }
    final cropId = f?.currentSeason?.cropId ?? 'other';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFE8F5E9),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Wrap(
        spacing: 14,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (sharedLabel != null)
            Text(sharedLabel!,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          if (f != null)
            Text(
              '${cropById(cropId).emoji} ${t('field')} ${f.number.toString().padLeft(2, '0')} · ${t.crop(cropId)}',
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
            ),
          if (emoji != null)
            Text('$emoji $label',
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }
}

class _UnitChips extends StatelessWidget {
  final FrText t;
  final QuantityUnit selected;
  final ValueChanged<QuantityUnit> onSelected;
  const _UnitChips({required this.t, required this.selected, required this.onSelected});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final u in QuantityUnit.values)
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 3),
              child: ChoiceChip(
                key: ValueKey('unit-${u.name}'),
                showCheckmark: false,
                padding: const EdgeInsets.symmetric(vertical: 10),
                selectedColor: const Color(0xFFE8F5E9),
                side: BorderSide(
                  color: u == selected ? AppColors.primaryGreen : AppColors.border,
                  width: u == selected ? 2 : 1,
                ),
                label: SizedBox(
                  width: double.infinity,
                  child: Column(
                    children: [
                      Text(unitEmoji(u), style: const TextStyle(fontSize: 22)),
                      Text(t.unit(u),
                          textAlign: TextAlign.center,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                    ],
                  ),
                ),
                selected: u == selected,
                onSelected: (_) => onSelected(u),
              ),
            ),
          ),
      ],
    );
  }
}

class _TotalBanner extends StatelessWidget {
  final String label;
  final String value;
  const _TotalBanner({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.primaryGreen,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        children: [
          const Text('🧮', style: TextStyle(fontSize: 30)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(label,
                style: const TextStyle(
                    color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
          ),
          Text(value,
              key: const ValueKey('fr-total'),
              style: const TextStyle(
                  color: Colors.white, fontSize: 28, fontWeight: FontWeight.w900)),
        ],
      ),
    );
  }
}

class _BigTileButton extends StatelessWidget {
  final String emoji;
  final String label;
  final VoidCallback onTap;
  final Widget? child;
  const _BigTileButton({
    required this.emoji,
    required this.label,
    required this.onTap,
    this.child,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Container(
          height: 120,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              child ?? Text(emoji, style: const TextStyle(fontSize: 40)),
              const SizedBox(height: 6),
              Text(label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Field 01 · 2 acres → ₹4,000" for each field sharing an expense.
class _SplitPreview extends StatelessWidget {
  final FrText t;
  final FarmBook book;
  final Set<String> fieldIds;
  final double? amount;
  const _SplitPreview({
    required this.t,
    required this.book,
    required this.fieldIds,
    required this.amount,
  });

  @override
  Widget build(BuildContext context) {
    final fields = book.fields.where((f) => fieldIds.contains(f.id)).toList();
    if (fields.length < 2) return const SizedBox.shrink();
    final acres = fields.fold(0.0, (sum, f) => sum + f.acres);
    return Container(
      key: const ValueKey('fr-split-preview'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('🔀 ${t('splitByAcres')}',
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          for (final f in fields)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(
                children: [
                  Text(cropById(f.currentSeason?.cropId ?? 'other').emoji,
                      style: const TextStyle(fontSize: 22)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${t('field')} ${f.number.toString().padLeft(2, '0')} · '
                      '${qty(f.acres)} ${t('acres')}',
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                    ),
                  ),
                  if ((amount ?? 0) > 0)
                    Text(
                      rupees(acres <= 0
                          ? amount! / fields.length
                          : amount! * f.acres / acres),
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// Pick a shop or buyer used before with one tap; type only a new name.
class _NamePicker extends StatelessWidget {
  final FrText t;
  final TextEditingController controller;
  final String emoji;
  final String question;
  final List<String> names;
  final VoidCallback onChanged;
  const _NamePicker({
    required this.t,
    required this.controller,
    required this.emoji,
    required this.question,
    required this.names,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    final current = controller.text.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('$emoji $question',
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        if (names.isNotEmpty) ...[
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final n in names.take(6))
                ChoiceChip(
                  key: ValueKey('fr-name-$n'),
                  showCheckmark: false,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                  selectedColor: const Color(0xFFE8F5E9),
                  side: BorderSide(
                    color: n == current ? AppColors.primaryGreen : AppColors.border,
                    width: n == current ? 2 : 1,
                  ),
                  label: Text(n,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                  selected: n == current,
                  onSelected: (_) {
                    controller.text = n == current ? '' : n;
                    onChanged();
                  },
                ),
            ],
          ),
          const SizedBox(height: 10),
        ],
        TextField(
          controller: controller,
          onChanged: (_) => onChanged(),
          style: const TextStyle(fontSize: 20),
          decoration: InputDecoration(
            prefixIcon: Padding(
              padding: const EdgeInsets.all(12),
              child: Text(emoji, style: const TextStyle(fontSize: 24)),
            ),
            hintText: names.isEmpty ? question : t('newName'),
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)),
          ),
        ),
      ],
    );
  }
}
