import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/constants/app_colors.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';
import '../widgets/record_tile.dart';

/// My Farm — all fields as big picture cards.
class MyFarmScreen extends ConsumerWidget {
  const MyFarmScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final book = ref.watch(farmRecordsProvider).book;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(title: t('myFarm')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFFE8F5E9),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Row(
              children: [
                const Text('🏡', style: TextStyle(fontSize: 40)),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    '${book.fields.length} ${t('field')} · ${qty(book.totalAcres)} ${t('acres')}',
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900),
                  ),
                ),
                SpeakButton(
                  text:
                      '${book.fields.length} ${t('field')}. ${qty(book.totalAcres)} ${t('acres')}.',
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          for (final f in book.fields) FieldCard(field: f, book: book),
          const SizedBox(height: 4),
          BigActionButton(
            key: const ValueKey('fr-myfarm-add'),
            label: t('addField'),
            icon: Icons.add_rounded,
            onPressed: () => context.push('/farm-records/field/new'),
          ),
        ],
      ),
    );
  }
}

/// "పొలం 01 – Paddy · 2 acres · Kharif · Active" card.
class FieldCard extends ConsumerWidget {
  final FarmField field;
  final FarmBook book;
  const FieldCard({super.key, required this.field, required this.book});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final s = field.currentSeason;
    final crop = cropById(s?.cropId ?? 'other');
    final records = book.recordsForSeason(s?.id);
    final totals = FarmTotals.of(records);

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: () => context.push('/farm-records/field/${field.id}'),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                Container(
                  width: 76,
                  height: 76,
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  alignment: Alignment.center,
                  child: Text(crop.emoji, style: const TextStyle(fontSize: 46)),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${t('field')} ${field.number.toString().padLeft(2, '0')} – ${t.crop(crop.id)}',
                        style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [
                          '${qty(field.acres)} ${t('acres')}',
                          if (s != null) '${seasonEmoji(s.season)} ${t.season(s.season)}',
                          if (field.treeCount != null) '🌳 ${field.treeCount}',
                        ].join(' · '),
                        style: const TextStyle(fontSize: 15, color: AppColors.textSecondary),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          _Pill(
                            text: s?.active == true ? t('active') : t('past'),
                            color: s?.active == true
                                ? AppColors.primaryGreen
                                : AppColors.textMuted,
                          ),
                          const SizedBox(width: 8),
                          if (totals.investment > 0)
                            Text('💸 ${rupees(totals.investment)}',
                                style: const TextStyle(
                                    fontSize: 14, fontWeight: FontWeight.w700)),
                        ],
                      ),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, size: 32, color: AppColors.textMuted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  final String text;
  final Color color;
  const _Pill({required this.text, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: color.withAlpha(30),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(text,
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: color)),
    );
  }
}

/// One field: its numbers, its seasons, its records, and quick add buttons.
class FieldDetailScreen extends ConsumerWidget {
  final String fieldId;
  const FieldDetailScreen({super.key, required this.fieldId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final state = ref.watch(farmRecordsProvider);
    final book = state.book;
    final field = book.fieldById(fieldId);

    if (field == null) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: FrAppBar(title: t('field')),
        body: Center(
          child: state.loaded
              ? const Text('🌾', style: TextStyle(fontSize: 64))
              : const CircularProgressIndicator(),
        ),
      );
    }

    final current = field.currentSeason;
    final crop = cropById(current?.cropId ?? 'other');
    // Listed whole (tap opens the real entry); totals use each shared
    // expense's acre share only.
    final seasonRecords = book.recordsTouchingSeason(current?.id)
      ..sort((a, b) => b.date.compareTo(a.date));
    final totals = FarmTotals.of(book.recordsForSeason(current?.id));
    final title = '${t('field')} ${field.number.toString().padLeft(2, '0')}';

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(
        title: title,
        actions: [
          IconButton(
            iconSize: 28,
            tooltip: t('delete'),
            icon: const Icon(Icons.delete_outline_rounded, color: Color(0xFFC62828)),
            onPressed: () async {
              final ok = await confirmDelete(context, t);
              if (ok == true) {
                await ref.read(farmRecordsProvider.notifier).deleteField(field.id);
                if (context.mounted) context.pop();
              }
            },
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(22),
            ),
            child: Row(
              children: [
                Text(crop.emoji, style: const TextStyle(fontSize: 60)),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t.crop(crop.id),
                          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900)),
                      Text(
                        [
                          '${qty(field.acres)} ${t('acres')}',
                          if (current != null)
                            '${seasonEmoji(current.season)} ${t.season(current.season)} ${current.year}',
                        ].join(' · '),
                        style: const TextStyle(fontSize: 16, color: AppColors.textSecondary),
                      ),
                      if (field.treeCount != null || field.plantingYear != null)
                        Text(
                          [
                            if (field.treeCount != null) '🌳 ${field.treeCount} ${t('trees')}',
                            if (field.plantingYear != null)
                              '📅 ${DateTime.now().year - field.plantingYear!} ${t('years')}',
                          ].join(' · '),
                          style: const TextStyle(fontSize: 15, color: AppColors.textSecondary),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: BigFigure(
                  emoji: '💸',
                  label: t('investment'),
                  value: rupees(totals.investment),
                  color: const Color(0xFFD84315),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ProfitFigure(
                  t: t,
                  profit: totals.profit,
                  hasIncome: totals.hasIncome,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          // Quick add for this field.
          Row(
            children: [
              for (final (emoji, kind) in [
                ('💸', RecordKind.expense),
                ('👩‍🌾', RecordKind.activity),
                ('🧺', RecordKind.harvest),
                ('💰', RecordKind.sale),
              ])
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Material(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(16),
                        onTap: () => context
                            .push('/farm-records/add/${kind.name}?field=${field.id}'),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Column(
                            children: [
                              Text(emoji, style: const TextStyle(fontSize: 30)),
                              const SizedBox(height: 4),
                              Text(t.kind(kind),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 13, fontWeight: FontWeight.w800)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(56),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              side: const BorderSide(color: AppColors.primaryGreen, width: 1.5),
            ),
            icon: const Text('🔄', style: TextStyle(fontSize: 22)),
            label: Text(t('newSeason'),
                style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: AppColors.primaryGreen)),
            onPressed: () => context.push('/farm-records/field/${field.id}/season'),
          ),
          const SizedBox(height: 18),
          if (seasonRecords.isEmpty)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text('📒  ${t('noRecords')}',
                  style: const TextStyle(fontSize: 17, color: AppColors.textSecondary)),
            )
          else
            for (final r in seasonRecords)
              RecordTile(record: r, book: book, seasonId: current?.id),
          if (field.seasons.length > 1) ...[
            const SizedBox(height: 18),
            Text('🗂️  ${t('past')}',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            for (final s in field.seasons.reversed.where((s) => s.id != current?.id))
              _PastSeasonRow(season: s, book: book),
          ],
        ],
      ),
    );
  }
}

class _PastSeasonRow extends ConsumerWidget {
  final CropSeason season;
  final FarmBook book;
  const _PastSeasonRow({required this.season, required this.book});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final totals = FarmTotals.of(book.recordsForSeason(season.id));
    final isLoss = totals.profit < 0;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Text(cropById(season.cropId).emoji, style: const TextStyle(fontSize: 32)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              '${t.crop(season.cropId)}\n${t.season(season.season)} ${season.year}',
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
          ),
          Text(
            totals.hasIncome
                ? '${isLoss ? '📉' : '📈'} ${rupees(totals.profit.abs())}'
                : '⏳ —',
            style: TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w900,
              color: isLoss ? const Color(0xFFC62828) : AppColors.primaryGreen,
            ),
          ),
        ],
      ),
    );
  }
}
