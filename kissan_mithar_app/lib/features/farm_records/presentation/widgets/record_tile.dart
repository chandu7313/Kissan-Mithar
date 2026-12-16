import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../../core/constants/app_colors.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import 'fr_widgets.dart';

/// Spoken summary of a record, e.g. "Fertilizer. ₹4,000. Field 01 Paddy."
String describeRecord(FarmRecord r, FarmBook book, FrText t) {
  final parts = <String>[recordLabel(r, t)];
  if (r.workers != null) {
    parts.add('${r.workers} ${t('workers')} × ${r.days ?? 1} ${t('days')}');
  }
  if (r.quantity != null) {
    parts.add('${qty(r.quantity!)} ${t.unit(r.unit ?? QuantityUnit.quintal)}');
  }
  if (r.pricePerUnit != null) parts.add('${t('qPrice')} ${plainAmount(r.pricePerUnit!)}');
  final money = r.kind == RecordKind.sale ? r.income : r.spend;
  if (money > 0) parts.add('${plainAmount(money)} ₹');
  if (r.buyerName != null && r.buyerName!.isNotEmpty) parts.add(r.buyerName!);
  if (r.kind == RecordKind.sale && r.due > 0) {
    parts.add('${t('stillDue')} ${plainAmount(r.due)} ₹');
  }
  if (r.onCredit) {
    final shop = (r.shopName ?? '').isEmpty ? t('someShop') : r.shopName!;
    parts.add(t('youOweTo', [shop]));
    parts.add('${plainAmount(r.owed)} ₹');
  }
  if (r.isShared) {
    parts.add('${sharedLabel(r, book, t)}, ${t('splitByAcres')}');
  }
  final f = book.fieldById(r.fieldId);
  if (f != null) {
    final crop = f.currentSeason?.cropId;
    parts.add('${t('field')} ${f.number}${crop == null ? '' : ' ${t.crop(crop)}'}');
  }
  return parts.join('. ');
}

/// "Whole farm" or "3 fields" for an expense shared by fields.
String sharedLabel(FarmRecord r, FarmBook book, FrText t) {
  final ids = r.shares.map((s) => s.fieldId).toSet();
  final whole = book.fields.length > 1 && book.fields.every((f) => ids.contains(f.id));
  return whole ? t('wholeFarm') : t('fieldsCount', [ids.length]);
}

class RecordTile extends ConsumerWidget {
  final FarmRecord record;
  final FarmBook book;

  /// On one crop's page: show a shared expense as that crop's share only.
  final String? seasonId;
  const RecordTile({
    super.key,
    required this.record,
    required this.book,
    this.seasonId,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final part = seasonId == null
        ? null
        : record.shares.where((s) => s.seasonId == seasonId).firstOrNull;
    // The money shown: this field's share of a shared expense, or all of it.
    final r = part == null ? record : record.portion(part);
    final field = part == null ? book.fieldById(r.fieldId) : null;
    final isIncome = r.kind == RecordKind.sale;
    final money = isIncome ? r.income : r.spend;
    final sub = <String>[
      DateFormat('d MMM').format(r.date),
      if (field != null) '${t('field')} ${field.number.toString().padLeft(2, '0')}',
      if (record.isShared)
        '${record.shares.length == book.fields.length ? '🏡' : '🔀'} ${sharedLabel(record, book, t)}'
            '${part == null ? '' : ' · ${rupees(record.spend)}'}',
      if (r.lumpSum) '🤝',
      if (r.quantity != null) '${qty(r.quantity!)} ${t.unit(r.unit ?? QuantityUnit.quintal)}',
    ].join(' · ');

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => _showDetails(context, ref),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  alignment: Alignment.center,
                  child: Text(recordEmoji(r), style: const TextStyle(fontSize: 28)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        recordLabel(r, t),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                      ),
                      Text(sub,
                          style: const TextStyle(
                              fontSize: 13, color: AppColors.textSecondary)),
                    ],
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    // Unpaid sale money is orange, not green: it is not in
                    // the farmer's hand yet.
                    if (money > 0)
                      Text(
                        '${isIncome ? '+' : '−'} ${rupees(money)}',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                          color: !isIncome
                              ? const Color(0xFFD84315)
                              : r.due > 0
                                  ? _dueColor
                                  : AppColors.primaryGreen,
                        ),
                      ),
                    if (r.owed > 0)
                      Container(
                        margin: const EdgeInsets.only(top: 2),
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFFCDD2),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '📒 ${t('youOwe')} ${rupees(r.owed)}',
                          style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w800,
                              color: _oweColor),
                        ),
                      ),
                    if (r.due > 0)
                      Container(
                        margin: const EdgeInsets.only(top: 2),
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFFE0B2),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '⏳ ${t('pending')} ${rupees(r.due)}',
                          style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w800,
                              color: _dueColor),
                        ),
                      ),
                    if (r.photoPath != null)
                      const Icon(Icons.receipt_long_rounded,
                          size: 18, color: AppColors.textMuted),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _showDetails(BuildContext context, WidgetRef ref) {
    final t = ref.read(frTextProvider);
    final spoken = describeRecord(record, book, t);
    frSpeak(ref, spoken);
    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.white,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Text(recordEmoji(record), style: const TextStyle(fontSize: 44)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(recordLabel(record, t),
                        style: const TextStyle(
                            fontSize: 24, fontWeight: FontWeight.w900)),
                  ),
                  SpeakButton(text: spoken),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                spoken,
                style: const TextStyle(fontSize: 18, height: 1.4),
              ),
              if (record.note != null && record.note!.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('“${record.note}”',
                    style: const TextStyle(
                        fontSize: 15, color: AppColors.textSecondary)),
              ],
              if (record.photoPath != null) ...[
                const SizedBox(height: 12),
                Center(child: billImage(record.photoPath!, size: 180)),
              ],
              const SizedBox(height: 16),
              if (record.outstanding > 0) ...[
                DueBanner(record: record),
                const SizedBox(height: 10),
                ReceiveButtons(record: record, onDone: () => Navigator.pop(ctx)),
                const SizedBox(height: 10),
              ],
              OutlinedButton.icon(
                key: const ValueKey('fr-edit-record'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(56),
                  foregroundColor: AppColors.primaryGreen,
                  side: const BorderSide(color: AppColors.primaryGreen, width: 2),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16)),
                ),
                icon: const Icon(Icons.edit_rounded, size: 26),
                label: Text(t('edit'),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                onPressed: () {
                  Navigator.pop(ctx);
                  context.push('/farm-records/add/${record.kind.name}?edit=1',
                      extra: record);
                },
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(56),
                  foregroundColor: const Color(0xFFC62828),
                  side: const BorderSide(color: Color(0xFFC62828)),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16)),
                ),
                icon: const Icon(Icons.delete_outline_rounded, size: 26),
                label: Text(t('delete'),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                onPressed: () async {
                  final ok = await confirmDelete(ctx, t);
                  if (ok == true) {
                    await ref.read(farmRecordsProvider.notifier).deleteRecord(record.id);
                    if (ctx.mounted) Navigator.pop(ctx);
                  }
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Big ✔/✖ confirm dialog for deleting.
Future<bool?> confirmDelete(BuildContext context, FrText t) {
  return showDialog<bool>(
    context: context,
    builder: (dctx) => AlertDialog(
      title: Row(
        children: [
          const Text('🗑️', style: TextStyle(fontSize: 32)),
          const SizedBox(width: 10),
          Expanded(child: Text(t('deleteAsk'))),
        ],
      ),
      actionsAlignment: MainAxisAlignment.spaceEvenly,
      actions: [
        IconButton.filledTonal(
          iconSize: 36,
          onPressed: () => Navigator.pop(dctx, false),
          icon: const Icon(Icons.close_rounded),
          tooltip: t('cancel'),
        ),
        IconButton.filled(
          iconSize: 36,
          style: IconButton.styleFrom(backgroundColor: const Color(0xFFC62828)),
          onPressed: () => Navigator.pop(dctx, true),
          icon: const Icon(Icons.delete_rounded),
          tooltip: t('delete'),
        ),
      ],
    ),
  );
}

const _dueColor = Color(0xFFE65100);
const _oweColor = Color(0xFFB71C1C);

/// Days since a sale whose money has not fully come.
int daysWaiting(FarmRecord r) => DateTime.now().difference(r.date).inDays;

/// "Ramesh rice mill still has to pay ₹1,38,000 · 28 days waiting".
/// Turns red after a month. For something bought on credit it reads the
/// other way: "You owe Sri Sai Fertilisers ₹8,000".
class DueBanner extends ConsumerWidget {
  final FarmRecord record;
  const DueBanner({super.key, required this.record});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final r = record;
    final days = daysWaiting(r);
    final owe = r.kind != RecordKind.sale;
    final late = days > 30;
    final color = owe
        ? _oweColor
        : late
            ? const Color(0xFFC62828)
            : _dueColor;
    final name = owe ? r.shopName : r.buyerName;
    final who = (name == null || name.isEmpty)
        ? t(owe ? 'someShop' : 'someBuyer')
        : name;
    final settled = owe ? (r.paidAmount ?? 0) : (r.receivedAmount ?? 0);
    return Container(
      key: ValueKey('fr-due-${r.id}'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: owe || late ? const Color(0xFFFFEBEE) : const Color(0xFFFFF3E0),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: color.withAlpha(120), width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${owe ? '📒 ' : ''}${t(owe ? 'youOweTo' : 'dueFrom', [who])}',
              style: TextStyle(
                  fontSize: 16, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 4),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(rupees(r.outstanding),
                      style: TextStyle(
                          fontSize: 32,
                          fontWeight: FontWeight.w900,
                          color: color)),
                ),
              ),
              Text('⏳ ${t(owe ? 'daysSince' : 'daysWaiting', [days])}',
                  style: TextStyle(
                      fontSize: 15, fontWeight: FontWeight.w800, color: color)),
            ],
          ),
          if (settled > 0)
            Text(
                '✅ ${owe ? t('paidSoFar', [rupees(r.paid)]) : t('receivedSoFar', [rupees(r.received)])}',
                style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryGreen)),
        ],
      ),
    );
  }
}

/// "All money came" / "Part came" for a sale on credit, or "Paid in full" /
/// "Paid some" for something bought on credit.
class ReceiveButtons extends ConsumerWidget {
  final FarmRecord record;
  final VoidCallback? onDone;
  const ReceiveButtons({super.key, required this.record, this.onDone});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final owe = record.kind != RecordKind.sale;
    return Row(
      children: [
        Expanded(
          flex: 3,
          child: BigActionButton(
            key: ValueKey('fr-paid-${record.id}'),
            label: t(owe ? 'paidAll' : 'markPaid'),
            color: owe ? _oweColor : AppColors.primaryGreen,
            icon: Icons.check_circle_rounded,
            onPressed: () {
              ref.read(farmRecordsProvider.notifier).markPaid(record.id);
              frSpeak(ref, t('saySaved'));
              onDone?.call();
            },
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          flex: 2,
          child: SizedBox(
            height: 64,
            child: OutlinedButton(
              key: ValueKey('fr-part-${record.id}'),
              style: OutlinedButton.styleFrom(
                foregroundColor: owe ? _oweColor : AppColors.primaryGreen,
                side: BorderSide(
                    color: owe ? _oweColor : AppColors.primaryGreen, width: 2),
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(18)),
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
              onPressed: () async {
                final ok = await showPartPaymentSheet(context, ref, record);
                if (ok == true) onDone?.call();
              },
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(t(owe ? 'paidPart' : 'partPaid'),
                    maxLines: 1,
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.w800)),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Number pad sheet: "How much money came?" (sale) or "How much did you
/// pay?" (bought on credit).
Future<bool?> showPartPaymentSheet(
    BuildContext context, WidgetRef ref, FarmRecord record) {
  final t = ref.read(frTextProvider);
  final owe = record.kind != RecordKind.sale;
  final question = t(owe ? 'qHowMuchPaid' : 'qHowMuchCame');
  frSpeak(ref, question);
  var value = '';
  return showModalBottomSheet<bool>(
    context: context,
    // Above the app's bottom tabs, so Save is never hidden.
    useRootNavigator: true,
    isScrollControlled: true,
    backgroundColor: AppColors.background,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheet) {
        final amount = double.tryParse(value) ?? 0;
        return SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                QuestionHeader(question),
                Text(
                    '${t(owe ? 'stillToPay' : 'stillDue')}: ${rupees(record.outstanding)}',
                    style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: owe ? _oweColor : _dueColor)),
                const SizedBox(height: 10),
                BigNumberPad(
                  value: value,
                  prefix: '₹ ',
                  quickAdds: owe ? const [500, 1000, 5000] : const [1000, 10000, 50000],
                  onChanged: (v) => setSheet(() => value = v),
                ),
                const SizedBox(height: 12),
                BigActionButton(
                  key: const ValueKey('fr-part-save'),
                  label: t('save'),
                  icon: Icons.check_rounded,
                  onPressed: amount <= 0
                      ? null
                      : () async {
                          final n = ref.read(farmRecordsProvider.notifier);
                          if (owe) {
                            await n.payShop(record.id, amount);
                          } else {
                            await n.receivePayment(record.id, amount);
                          }
                          frSpeak(ref, t('saySaved'));
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        },
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}
