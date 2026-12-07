import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';

/// Entry card for Farm Records on the app home screen.
class FarmRecordsHomeCard extends ConsumerWidget {
  const FarmRecordsHomeCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final book = ref.watch(farmRecordsProvider).book;
    final totals = FarmTotals.of(book.records);
    final hasData = book.records.isNotEmpty;

    return Material(
      borderRadius: BorderRadius.circular(22),
      color: const Color(0xFFFFF8E1),
      child: InkWell(
        key: const ValueKey('home-farm-records'),
        borderRadius: BorderRadius.circular(22),
        onTap: () => context.push('/farm-records'),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: const Color(0xFFF9A825), width: 1.5),
          ),
          child: Row(
            children: [
              Container(
                width: 68,
                height: 68,
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: const Text('📒', style: TextStyle(fontSize: 38)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t('title'),
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                        color: Color(0xFF5D4037),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      hasData
                          ? '💸 ${rupees(totals.investment)}   💰 ${rupees(totals.income)}'
                          : '🌱 💸 🧺 💰 📊',
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ),
              Container(
                width: 48,
                height: 48,
                decoration: const BoxDecoration(
                  color: Color(0xFF1B6327),
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.mic_rounded, color: Colors.white, size: 28),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
