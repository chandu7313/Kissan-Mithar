import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/constants/app_colors.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';

/// Builds the sentence the app reads aloud, so the farmer hears the result
/// without calculating anything.
String spokenReport(FarmTotals totals, FrText t) {
  final parts = [
    t('sayInvestment', [plainAmount(totals.investment)]),
    if (totals.productionQuintals > 0)
      t('sayProduction', [qty(totals.productionQuintals)]),
    t('sayIncome', [plainAmount(totals.income)]),
    if (totals.pendingPayments > 0)
      t('sayPending', [plainAmount(totals.pendingPayments)]),
    if (totals.hasIncome)
      totals.profit >= 0
          ? t('sayProfit', [plainAmount(totals.profit)])
          : t('sayLoss', [plainAmount(-totals.profit)]),
  ];
  return parts.join(' ');
}

/// My Reports — four big numbers first; simple bars below, no complex charts.
class ReportsScreen extends ConsumerStatefulWidget {
  const ReportsScreen({super.key});

  @override
  ConsumerState<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends ConsumerState<ReportsScreen> {
  /// null = whole farm, otherwise a crop season id.
  String? _seasonId;

  @override
  Widget build(BuildContext context) {
    final t = ref.watch(frTextProvider);
    final book = ref.watch(farmRecordsProvider).book;

    // Every crop season ever grown, newest first.
    final seasons = <(FarmField, CropSeason)>[
      for (final f in book.fields)
        for (final s in f.seasons) (f, s),
    ]..sort((a, b) => b.$2.startedOn.compareTo(a.$2.startedOn));

    final records = _seasonId == null
        ? book.records
        : book.records.where((r) => r.seasonId == _seasonId);
    final totals = FarmTotals.of(records);
    final spoken = spokenReport(totals, t);

    final categories = totals.byCategory.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    final maxCat = categories.isEmpty ? 1.0 : categories.first.value;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(title: '📊 ${t('reports')}'),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
        children: [
          // Which crop to show.
          SizedBox(
            height: 92,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                _FilterChip(
                  emoji: '🏡',
                  label: t('allFields'),
                  selected: _seasonId == null,
                  onTap: () => setState(() => _seasonId = null),
                ),
                for (final (_, s) in seasons)
                  _FilterChip(
                    emoji: cropById(s.cropId).emoji,
                    label: '${t.crop(s.cropId)}\n${t.season(s.season)} ${s.year}',
                    selected: _seasonId == s.id,
                    onTap: () => setState(() => _seasonId = s.id),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.45,
            children: [
              BigFigure(
                emoji: '💸',
                label: t('investment'),
                value: rupees(totals.investment),
                color: const Color(0xFFD84315),
              ),
              BigFigure(
                emoji: '🧺',
                imageAsset: 'assets/images/fr_harvest_bags.png',
                label: t('production'),
                value: '${qty(totals.productionQuintals)} ${t('unit_quintal')}',
                color: const Color(0xFF6D4C41),
              ),
              BigFigure(
                emoji: '💰',
                label: t('income'),
                value: rupees(totals.income),
                color: const Color(0xFF1565C0),
              ),
              ProfitFigure(
                t: t,
                profit: totals.profit,
                hasIncome: totals.hasIncome,
              ),
            ],
          ),
          const SizedBox(height: 12),
          BigActionButton(
            key: const ValueKey('fr-report-listen'),
            label: t('listen'),
            icon: Icons.volume_up_rounded,
            color: const Color(0xFF1565C0),
            onPressed: () => frSpeak(ref, spoken),
          ),
          if (totals.pendingPayments > 0) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF3E0),
                borderRadius: BorderRadius.circular(18),
              ),
              child: Row(
                children: [
                  const Text('⏳', style: TextStyle(fontSize: 30)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(t('pendingMoney'),
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                  ),
                  Text(rupees(totals.pendingPayments),
                      style: const TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFFE65100))),
                ],
              ),
            ),
          ],
          if (categories.isNotEmpty) ...[
            const SizedBox(height: 22),
            Text('💸  ${t('whereMoneyWent')}',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            for (final e in categories)
              _Bar(
                emoji: expenseEmoji(e.key),
                label: t.expense(e.key),
                value: e.value,
                fraction: e.value / maxCat,
              ),
          ],
          if (_seasonId == null && seasons.length > 1) ...[
            const SizedBox(height: 22),
            Text('🌾  ${t('byCrop')}',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            for (final (f, s) in seasons)
              _CropRow(
                field: f,
                season: s,
                totals: FarmTotals.of(book.records.where((r) => r.seasonId == s.id)),
              ),
          ],
        ],
      ),
    );
  }
}

class _FilterChip extends StatelessWidget {
  final String emoji;
  final String label;
  final bool selected;
  final VoidCallback onTap;
  const _FilterChip({
    required this.emoji,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Material(
        color: selected ? const Color(0xFFE8F5E9) : Colors.white,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minWidth: 92),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: selected ? AppColors.primaryGreen : AppColors.border,
                width: selected ? 2.5 : 1,
              ),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(emoji, style: const TextStyle(fontSize: 28)),
                Text(label,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, height: 1.1)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  final String emoji;
  final String label;
  final double value;
  final double fraction;
  const _Bar({
    required this.emoji,
    required this.label,
    required this.value,
    required this.fraction,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Text(emoji, style: const TextStyle(fontSize: 28)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(label,
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                    ),
                    Text(rupees(value),
                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
                  ],
                ),
                const SizedBox(height: 4),
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: LinearProgressIndicator(
                    value: fraction.clamp(0.02, 1.0),
                    minHeight: 12,
                    backgroundColor: AppColors.border,
                    color: const Color(0xFFD84315),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CropRow extends ConsumerWidget {
  final FarmField field;
  final CropSeason season;
  final FarmTotals totals;
  const _CropRow({required this.field, required this.season, required this.totals});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final isLoss = totals.profit < 0;
    Widget cell(String emoji, String v, Color c) => Expanded(
          child: Column(
            children: [
              Text(emoji, style: const TextStyle(fontSize: 18)),
              FittedBox(
                child: Text(v,
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: c)),
              ),
            ],
          ),
        );
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Text(cropById(season.cropId).emoji, style: const TextStyle(fontSize: 34)),
          const SizedBox(width: 8),
          SizedBox(
            width: 92,
            child: Text(
              '${t.crop(season.cropId)}\n${t.season(season.season)} ${season.year}',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, height: 1.2),
            ),
          ),
          cell('💸', rupees(totals.investment), const Color(0xFFD84315)),
          cell('💰', rupees(totals.income), const Color(0xFF1565C0)),
          cell(!totals.hasIncome ? '⏳' : (isLoss ? '📉' : '📈'),
              totals.hasIncome ? rupees(totals.profit.abs()) : '—',
              isLoss ? const Color(0xFFC62828) : AppColors.primaryGreen),
        ],
      ),
    );
  }
}
