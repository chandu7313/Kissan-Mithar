import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
  final f = book.fieldById(r.fieldId);
  if (f != null) {
    final crop = f.currentSeason?.cropId;
    parts.add('${t('field')} ${f.number}${crop == null ? '' : ' ${t.crop(crop)}'}');
  }
  return parts.join('. ');
}

class RecordTile extends ConsumerWidget {
  final FarmRecord record;
  final FarmBook book;
  const RecordTile({super.key, required this.record, required this.book});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final r = record;
    final field = book.fieldById(r.fieldId);
    final isIncome = r.kind == RecordKind.sale;
    final money = isIncome ? r.income : r.spend;
    final sub = <String>[
      DateFormat('d MMM').format(r.date),
      if (field != null) '${t('field')} ${field.number.toString().padLeft(2, '0')}',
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
                    if (money > 0)
                      Text(
                        '${isIncome ? '+' : '−'} ${rupees(money)}',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                          color: isIncome
                              ? AppColors.primaryGreen
                              : const Color(0xFFD84315),
                        ),
                      ),
                    if (r.paymentStatus == PaymentStatus.pending)
                      Text('⏳ ${t('pending')}',
                          style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFFE65100))),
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
      backgroundColor: Colors.white,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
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
              if (record.paymentStatus == PaymentStatus.pending) ...[
                BigActionButton(
                  label: t('markPaid'),
                  icon: Icons.check_circle_rounded,
                  onPressed: () {
                    ref.read(farmRecordsProvider.notifier).markPaid(record.id);
                    Navigator.pop(ctx);
                  },
                ),
                const SizedBox(height: 10),
              ],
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
