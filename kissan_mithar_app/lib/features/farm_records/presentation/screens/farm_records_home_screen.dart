import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/constants/app_colors.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';
import '../widgets/record_tile.dart';

/// Farm Records home: one big microphone, four big numbers, picture buttons.
class FarmRecordsHomeScreen extends ConsumerWidget {
  const FarmRecordsHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final state = ref.watch(farmRecordsProvider);
    final book = state.book;
    final totals = FarmTotals.of(book.records);
    final recent = [...book.records]..sort((a, b) => b.date.compareTo(a.date));
    // Money not settled either way — buyers who still owe the farmer, shops
    // the farmer still owes — oldest (most worrying) first.
    final dues = book.records.where((r) => r.outstanding > 0).toList()
      ..sort((a, b) => a.date.compareTo(b.date));
    final isNew = book.fields.isEmpty;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(
        title: t('title'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: SpeakButton(text: '${t('title')}. ${t('slogan')}'),
          ),
        ],
      ),
      body: !state.loaded
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
              children: [
                const _SyncNotice(),
                // A new farmer sees one clear first step, not four zeros.
                if (isNew) ...[
                  _FirstStep(t: t),
                  const SizedBox(height: 16),
                ],
                _MicHero(t: t),
                const SizedBox(height: 16),
                for (final r in dues.take(3)) ...[
                  _DueCard(record: r),
                  const SizedBox(height: 12),
                ],
                if (!isNew) ...[
                  _BigNumbers(t: t, totals: totals),
                  if (totals.pendingPayments > 0 || totals.owed > 0) ...[
                    const SizedBox(height: 10),
                    MoneyToSettle(
                      t: t,
                      toReceive: totals.pendingPayments,
                      toPay: totals.owed,
                    ),
                  ],
                  const SizedBox(height: 20),
                ],
                _MenuGrid(t: t, hasFields: !isNew),
                if (!isNew) ...[
                  const SizedBox(height: 20),
                  _FieldStrip(t: t, book: book),
                ],
                const SizedBox(height: 20),
                Row(
                  children: [
                    const Text('🕘', style: TextStyle(fontSize: 22)),
                    const SizedBox(width: 8),
                    Text(t('recent'),
                        style: const TextStyle(
                            fontSize: 20, fontWeight: FontWeight.w800)),
                  ],
                ),
                const SizedBox(height: 8),
                if (recent.isEmpty)
                  _EmptyHint(emoji: '📒', text: t('noRecords'))
                else
                  for (final r in recent.take(5)) RecordTile(record: r, book: book),
              ],
            ),
    );
  }
}

class _MicHero extends StatelessWidget {
  final FrText t;
  const _MicHero({required this.t});

  @override
  Widget build(BuildContext context) {
    return Material(
      borderRadius: BorderRadius.circular(18),
      color: AppColors.primaryGreen,
      child: InkWell(
        key: const ValueKey('fr-mic-hero'),
        borderRadius: BorderRadius.circular(18),
        onTap: () => context.push('/farm-records/voice'),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            gradient: const LinearGradient(
              colors: [Color(0xFF1B6327), Color(0xFF2E7D32)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t('speakRecord'),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      t('slogan'),
                      style: TextStyle(
                        color: Colors.white.withAlpha(225),
                        fontSize: 12,
                        height: 1.25,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Container(
                width: 52,
                height: 52,
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.mic_rounded,
                  color: AppColors.primaryGreen,
                  size: 30,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BigNumbers extends StatelessWidget {
  final FrText t;
  final FarmTotals totals;
  const _BigNumbers({required this.t, required this.totals});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(20),
      onTap: () => context.push('/farm-records/reports'),
      child: Column(
        children: [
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
                child: BigFigure(
                  emoji: '🧺',
                  imageAsset: 'assets/images/fr_harvest_bags.png',
                  label: t('production'),
                  value: '${qty(totals.productionQuintals)} ${t('unit_quintal')}',
                  color: const Color(0xFF6D4C41),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: BigFigure(
                  emoji: '💰',
                  label: t('income'),
                  value: rupees(totals.income),
                  color: const Color(0xFF1565C0),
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
        ],
      ),
    );
  }
}

class _MenuGrid extends StatelessWidget {
  final FrText t;
  final bool hasFields;
  const _MenuGrid({required this.t, required this.hasFields});

  @override
  Widget build(BuildContext context) {
    final items = <(String, String?, String, String, Color)>[
      ('🌾', 'assets/images/fr_my_farm.png', t('myFarm'), '/farm-records/farm', const Color(0xFF2E7D32)),
      ('💸', null, t('expense'), '/farm-records/add/expense', const Color(0xFFD84315)),
      ('👩‍🌾', 'assets/images/fr_work.png', t('activity'), '/farm-records/add/activity', const Color(0xFF00897B)),
      ('🧺', 'assets/images/fr_harvest_bags.png', t('harvest'), '/farm-records/add/harvest', const Color(0xFF6D4C41)),
      ('💰', 'assets/images/fr_sale_money.png', t('sale'), '/farm-records/add/sale', const Color(0xFF1565C0)),
      ('🐛', 'assets/images/fr_pest_bottle.png', t('problem'), '/farm-records/add/problem', const Color(0xFF8E24AA)),
    ];
    final grid = GridView.count(
      crossAxisCount: 3,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 12,
      crossAxisSpacing: 12,
      childAspectRatio: 0.85,
      children: [
        for (final (emoji, imageAsset, label, route, color) in items)
          Material(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            elevation: 1,
            shadowColor: Colors.black12,
            child: InkWell(
              key: ValueKey('fr-menu-$route'),
              borderRadius: BorderRadius.circular(20),
              onTap: () {
                // Records need a field first; send new farmers to add one.
                final needsField = route.startsWith('/farm-records/add/');
                context.push(needsField && !hasFields
                    ? '/farm-records/field/new'
                    : route);
              },
              child: Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(20),
                  border: Border(bottom: BorderSide(color: color, width: 5)),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: color.withAlpha(30),
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: imageAsset != null
                          ? ClipOval(
                              child: Image.asset(
                                imageAsset,
                                width: 62,
                                height: 62,
                                fit: BoxFit.cover,
                                errorBuilder: (context, error, stackTrace) =>
                                    Text(emoji, style: const TextStyle(fontSize: 30)),
                              ),
                            )
                          : Text(emoji, style: const TextStyle(fontSize: 32)),
                    ),
                    const SizedBox(height: 6),
                    Flexible(
                      child: Text(
                        label,
                        textAlign: TextAlign.center,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w800,
                          height: 1.15,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
    return Column(
      children: [
        grid,
        const SizedBox(height: 12),
        BigActionButton(
          key: const ValueKey('fr-menu-reports'),
          label: t('reports'),
          icon: Icons.bar_chart_rounded,
          color: const Color(0xFFF9A825),
          onPressed: () => context.push('/farm-records/reports'),
        ),
      ],
    );
  }
}

class _FieldStrip extends StatelessWidget {
  final FrText t;
  final FarmBook book;
  const _FieldStrip({required this.t, required this.book});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            ClipOval(
              child: Image.asset(
                'assets/images/fr_my_farm.png',
                width: 26,
                height: 26,
                fit: BoxFit.cover,
                errorBuilder: (context, error, stackTrace) =>
                    const Text('🌾', style: TextStyle(fontSize: 22)),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                '${t('myFarm')} · ${qty(book.totalAcres)} ${t('acres')}',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: 146,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              for (final f in book.fields) FieldMiniCard(field: f),
              _AddFieldCard(label: t(book.fields.isEmpty ? 'noFields' : 'addField')),
            ],
          ),
        ),
      ],
    );
  }
}

/// Compact field card: crop picture, field number, acres.
class FieldMiniCard extends ConsumerWidget {
  final FarmField field;
  const FieldMiniCard({super.key, required this.field});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final s = field.currentSeason;
    final crop = cropById(s?.cropId ?? 'other');
    return Padding(
      padding: const EdgeInsets.only(right: 10),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () => context.push('/farm-records/field/${field.id}'),
          child: Container(
            width: 120,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(crop.emoji, style: const TextStyle(fontSize: 36)),
                const SizedBox(height: 4),
                Text(
                  '${t('field')} ${field.number.toString().padLeft(2, '0')}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
                ),
                Text(
                  t.crop(crop.id),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                ),
                Text(
                  '${qty(field.acres)} ${t('acres')}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AddFieldCard extends StatelessWidget {
  final String label;
  const _AddFieldCard({required this.label});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xFFE8F5E9),
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        key: const ValueKey('fr-add-field'),
        borderRadius: BorderRadius.circular(18),
        onTap: () => context.push('/farm-records/field/new'),
        child: Container(
          width: 120,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.primaryGreen, width: 2),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.add_circle_rounded,
                  color: AppColors.primaryGreen, size: 44),
              const SizedBox(height: 6),
              Text(
                label,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: AppColors.primaryGreen,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _EmptyHint extends StatelessWidget {
  final String emoji;
  final String text;
  const _EmptyHint({required this.emoji, required this.text});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        children: [
          Text(emoji, style: const TextStyle(fontSize: 36)),
          const SizedBox(width: 12),
          Expanded(
            child: Text(text,
                style: const TextStyle(
                    fontSize: 17, color: AppColors.textSecondary)),
          ),
        ],
      ),
    );
  }
}

/// Shown only until the first field is added.
class _FirstStep extends StatelessWidget {
  final FrText t;
  const _FirstStep({required this.t});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xFFFFF8E1),
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        key: const ValueKey('fr-first-step'),
        borderRadius: BorderRadius.circular(20),
        onTap: () => context.push('/farm-records/field/new'),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: const Color(0xFFF9A825), width: 2),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: Color(0xFFF9A825),
                      shape: BoxShape.circle,
                    ),
                    child: const Text('1',
                        style: TextStyle(
                            color: Colors.white,
                            fontSize: 24,
                            fontWeight: FontWeight.w900)),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(t('firstStep'),
                        style: const TextStyle(
                            fontSize: 22, fontWeight: FontWeight.w900)),
                  ),
                  SpeakButton(text: '${t('firstStep')}. ${t('firstStepHint')}'),
                ],
              ),
              const SizedBox(height: 8),
              Text(t('firstStepHint'),
                  style: const TextStyle(
                      fontSize: 16,
                      height: 1.35,
                      color: AppColors.textSecondary)),
              const SizedBox(height: 14),
              BigActionButton(
                label: t('addField'),
                icon: Icons.add_rounded,
                onPressed: () => context.push('/farm-records/field/new'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Money a buyer still owes (or the farmer owes a shop), with one-tap
/// "settled" buttons.
class _DueCard extends StatelessWidget {
  final FarmRecord record;
  const _DueCard({required this.record});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DueBanner(record: record),
        const SizedBox(height: 8),
        ReceiveButtons(record: record),
      ],
    );
  }
}

/// One-time notice for logged-in farmers that their book is copied to their
/// account. Nothing is sent before they have seen it. Opening Farm Records also
/// sends any changes that could not be sent earlier (no signal).
class _SyncNotice extends ConsumerStatefulWidget {
  const _SyncNotice();

  @override
  ConsumerState<_SyncNotice> createState() => _SyncNoticeState();
}

class _SyncNoticeState extends ConsumerState<_SyncNotice> {
  bool _show = false;

  @override
  void initState() {
    super.initState();
    _check();
  }

  Future<void> _check() async {
    final sync = ref.read(farmRecordsSyncProvider);
    if (sync.currentUserId() == null) return; // guests: records stay on the phone
    final seen = await sync.noticeSeen();
    if (!mounted) return;
    if (seen) {
      ref.read(farmRecordsProvider.notifier).syncNow();
    } else {
      setState(() => _show = true);
    }
  }

  Future<void> _accept() async {
    setState(() => _show = false);
    await ref.read(farmRecordsSyncProvider).markNoticeSeen();
    await ref.read(farmRecordsProvider.notifier).syncNow();
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    final t = ref.watch(frTextProvider);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Container(
        key: const Key('fr-sync-notice'),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xFFE8F5E9),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFA5D6A7)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(top: 2, right: 10),
              child: Icon(Icons.cloud_done_outlined, color: Color(0xFF2E7D32)),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(t('syncNotice'), style: const TextStyle(fontSize: 15, height: 1.4)),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      SpeakButton(text: t('syncNotice')),
                      const Spacer(),
                      FilledButton(onPressed: _accept, child: Text(t('ok'))),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
