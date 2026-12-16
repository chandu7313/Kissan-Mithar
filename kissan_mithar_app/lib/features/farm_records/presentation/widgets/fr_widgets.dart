import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/constants/app_colors.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/services/step_voice_guide_service.dart';
import '../farm_records_strings.dart';
import 'local_image_io.dart' if (dart.library.html) 'local_image_web.dart';

/// Speaks [text] in the farmer's language.
void frSpeak(WidgetRef ref, String text) {
  final t = ref.read(frTextProvider);
  StepVoiceGuideService().speakInLocale(text, t.ttsLocale);
}

/// App bar used across Farm Records: big title + back.
class FrAppBar extends ConsumerWidget implements PreferredSizeWidget {
  final String title;
  final List<Widget>? actions;
  const FrAppBar({super.key, required this.title, this.actions});

  @override
  Size get preferredSize => const Size.fromHeight(64);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return AppBar(
      backgroundColor: AppColors.background,
      elevation: 0,
      scrolledUnderElevation: 0,
      toolbarHeight: 64,
      leading: IconButton(
        iconSize: 30,
        icon: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary),
        onPressed: () {
          StepVoiceGuideService().stop();
          if (context.canPop()) {
            context.pop();
          } else {
            context.go('/farm-records');
          }
        },
      ),
      title: Text(
        title,
        style: const TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.w800,
          color: AppColors.primaryGreen,
        ),
      ),
      centerTitle: true,
      actions: actions,
    );
  }
}

/// Round 🔊 button that reads [text] aloud.
class SpeakButton extends ConsumerWidget {
  final String text;
  final Color color;
  const SpeakButton({super.key, required this.text, this.color = AppColors.primaryGreen});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Material(
      color: color.withAlpha(25),
      shape: const CircleBorder(),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: () => frSpeak(ref, text),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Icon(Icons.volume_up_rounded, color: color, size: 28),
        ),
      ),
    );
  }
}

/// A big question line with a 🔊 button next to it.
class QuestionHeader extends StatelessWidget {
  final String text;
  const QuestionHeader(this.text, {super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 12),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
              ),
            ),
          ),
          SpeakButton(text: text),
        ],
      ),
    );
  }
}

/// One choice in a picture grid.
class PictureChoice<T> {
  final T value;
  final String emoji;
  final String label;
  const PictureChoice(this.value, this.emoji, this.label);
}

/// Grid of big picture tiles. Tapping a tile also says its name aloud, so a
/// farmer who cannot read hears what they picked.
class PictureGrid<T> extends ConsumerWidget {
  final List<PictureChoice<T>> choices;
  final T? selected;
  final ValueChanged<T> onSelected;
  final int columns;
  final double emojiSize;

  /// For picking several at once; overrides [selected] when given.
  final bool Function(T value)? isSelected;

  const PictureGrid({
    super.key,
    required this.choices,
    required this.onSelected,
    this.selected,
    this.isSelected,
    this.columns = 3,
    this.emojiSize = 40,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      itemCount: choices.length,
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: columns,
        mainAxisSpacing: 12,
        crossAxisSpacing: 12,
        childAspectRatio: columns >= 3 ? 0.9 : 1.25,
      ),
      itemBuilder: (context, i) {
        final c = choices[i];
        final isSel = isSelected?.call(c.value) ?? c.value == selected;
        return Material(
          color: isSel ? const Color(0xFFE8F5E9) : Colors.white,
          borderRadius: BorderRadius.circular(20),
          child: InkWell(
            key: ValueKey('choice-${c.value}'),
            borderRadius: BorderRadius.circular(20),
            onTap: () {
              HapticFeedback.selectionClick();
              frSpeak(ref, c.label);
              onSelected(c.value);
            },
            child: Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: isSel ? AppColors.primaryGreen : AppColors.border,
                  width: isSel ? 3 : 1.2,
                ),
              ),
              padding: const EdgeInsets.all(6),
              child: Stack(
                children: [
                  Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(c.emoji, style: TextStyle(fontSize: emojiSize)),
                        const SizedBox(height: 6),
                        Text(
                          c.label,
                          textAlign: TextAlign.center,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                            height: 1.15,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (isSel)
                    const Positioned(
                      top: 0,
                      right: 0,
                      child: Icon(Icons.check_circle_rounded,
                          color: AppColors.primaryGreen, size: 24),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Large numeric keypad so the farmer never needs the phone keyboard.
class BigNumberPad extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  final bool allowDecimal;
  final String prefix;
  final String suffix;
  final List<int> quickAdds;

  const BigNumberPad({
    super.key,
    required this.value,
    required this.onChanged,
    this.allowDecimal = false,
    this.prefix = '',
    this.suffix = '',
    this.quickAdds = const [],
  });

  void _press(String k) {
    HapticFeedback.lightImpact();
    if (k == '⌫') {
      if (value.isNotEmpty) onChanged(value.substring(0, value.length - 1));
      return;
    }
    if (k == '.') {
      if (!allowDecimal || value.contains('.')) return;
      onChanged(value.isEmpty ? '0.' : '$value.');
      return;
    }
    if (value.replaceAll('.', '').length >= 9) return;
    if (value == '0') {
      onChanged(k);
    } else {
      onChanged('$value$k');
    }
  }

  @override
  Widget build(BuildContext context) {
    final display = value.isEmpty ? '0' : value;
    final keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', allowDecimal ? '.' : 'C', '0', '⌫'];
    return Column(
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.primaryGreen, width: 2),
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              '$prefix$display${suffix.isEmpty ? '' : ' $suffix'}',
              key: const ValueKey('numberpad-display'),
              style: const TextStyle(
                fontSize: 40,
                fontWeight: FontWeight.w900,
                color: AppColors.textPrimary,
              ),
            ),
          ),
        ),
        if (quickAdds.isNotEmpty) ...[
          const SizedBox(height: 10),
          Row(
            children: [
              for (final q in quickAdds)
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        padding: const EdgeInsets.symmetric(horizontal: 6),
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14)),
                        side: const BorderSide(color: AppColors.primaryGreen),
                      ),
                      onPressed: () {
                        final cur = double.tryParse(value) ?? 0;
                        onChanged(qty(cur + q));
                      },
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                        '+${plainAmount(q.toDouble())}',
                        maxLines: 1,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: AppColors.primaryGreen,
                        ),
                      ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
        const SizedBox(height: 10),
        GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: 2.0,
          children: [
            for (final k in keys)
              Material(
                color: k == '⌫' || k == 'C' ? const Color(0xFFFFF3E0) : Colors.white,
                borderRadius: BorderRadius.circular(14),
                child: InkWell(
                  key: ValueKey('key-$k'),
                  borderRadius: BorderRadius.circular(14),
                  onTap: () => k == 'C' ? onChanged('') : _press(k),
                  child: Center(
                    child: k == '⌫' || k == 'C'
                        ? Icon(
                            k == '⌫'
                                ? Icons.backspace_rounded
                                : Icons.delete_sweep_rounded,
                            size: 28)
                        : Text(
                            k,
                            style: const TextStyle(
                              fontSize: 28,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// − value + stepper with large buttons.
class BigStepper extends StatelessWidget {
  final String label;
  final String emoji;
  final double value;
  final double step;
  final double min;
  final ValueChanged<double> onChanged;
  final String Function(double)? format;

  /// One-tap values, so "20 workers" is not twenty taps on +.
  final List<double> presets;

  const BigStepper({
    super.key,
    required this.label,
    required this.emoji,
    required this.value,
    required this.onChanged,
    this.step = 1,
    this.min = 0,
    this.format,
    this.presets = const [],
  });

  @override
  Widget build(BuildContext context) {
    Widget btn(IconData icon, VoidCallback onTap, String key) => Material(
          color: AppColors.primaryGreen,
          shape: const CircleBorder(),
          child: InkWell(
            key: ValueKey(key),
            customBorder: const CircleBorder(),
            onTap: () {
              HapticFeedback.lightImpact();
              onTap();
            },
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Icon(icon, color: Colors.white, size: 30),
            ),
          ),
        );

    final box = Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Text(emoji, style: const TextStyle(fontSize: 34)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label,
                    style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textSecondary)),
                Text(
                  format != null ? format!(value) : qty(value),
                  style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900),
                ),
              ],
            ),
          ),
          btn(Icons.remove_rounded, () {
            final v = value - step;
            onChanged(v < min ? min : v);
          }, 'stepper-minus-$label'),
          const SizedBox(width: 12),
          btn(Icons.add_rounded, () => onChanged(value + step), 'stepper-plus-$label'),
        ],
      ),
    );
    if (presets.isEmpty) return box;
    return Column(
      children: [
        box,
        const SizedBox(height: 6),
        Row(
          children: [
            for (final p in presets)
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: OutlinedButton(
                    key: ValueKey('preset-$label-${p.round()}'),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(46),
                      padding: EdgeInsets.zero,
                      backgroundColor:
                          p == value ? const Color(0xFFE8F5E9) : Colors.white,
                      side: BorderSide(
                        color: p == value
                            ? AppColors.primaryGreen
                            : AppColors.border,
                        width: p == value ? 2 : 1,
                      ),
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: () {
                      HapticFeedback.selectionClick();
                      onChanged(p);
                    },
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        format != null ? format!(p) : qty(p),
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// Wide primary button at the bottom of entry screens.
class BigActionButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback? onPressed;
  final Color color;

  const BigActionButton({
    super.key,
    required this.label,
    required this.icon,
    required this.onPressed,
    this.color = AppColors.primaryGreen,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 64,
      child: ElevatedButton.icon(
        style: ElevatedButton.styleFrom(
          backgroundColor: color,
          foregroundColor: Colors.white,
          disabledBackgroundColor: Colors.grey.shade300,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          textStyle: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              fontFamilyFallback: AppTheme.indicFonts),
        ),
        onPressed: onPressed,
        icon: Icon(icon, size: 30),
        // Telugu words like "తర్వాత" must not break over two lines.
        label: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(label, maxLines: 1, softWrap: false),
        ),
      ),
    );
  }
}

/// One of the four big report figures.
class BigFigure extends StatelessWidget {
  final String emoji;
  final String? imageAsset;
  final String label;
  final String value;
  final Color color;

  const BigFigure({
    super.key,
    required this.emoji,
    this.imageAsset,
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color.withAlpha(22),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withAlpha(80), width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (imageAsset != null)
                ClipOval(
                  child: Image.asset(
                    imageAsset!,
                    width: 30,
                    height: 30,
                    fit: BoxFit.cover,
                    errorBuilder: (context, error, stackTrace) =>
                        Text(emoji, style: const TextStyle(fontSize: 26)),
                  ),
                )
              else
                Text(emoji, style: const TextStyle(fontSize: 26)),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: color,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              style: const TextStyle(
                fontSize: 26,
                fontWeight: FontWeight.w900,
                color: AppColors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Shows a saved bill photo from a local path (or blob URL on web).
Widget billImage(String path, {double size = 64}) =>
    ClipRRect(borderRadius: BorderRadius.circular(10), child: localImage(path, size));

/// The profit / loss figure. Shows "—" until something has been sold, so a
/// farmer is not shown a scary "loss" in the middle of the season.
class ProfitFigure extends StatelessWidget {
  final FrText t;
  final double profit;
  final bool hasIncome;
  const ProfitFigure({
    super.key,
    required this.t,
    required this.profit,
    required this.hasIncome,
  });

  @override
  Widget build(BuildContext context) {
    final isLoss = hasIncome && profit < 0;
    return BigFigure(
      key: const ValueKey('fr-profit-figure'),
      emoji: !hasIncome ? '⏳' : (isLoss ? '📉' : '📈'),
      imageAsset: isLoss ? null : 'assets/images/fr_profit_happy.png',
      label: isLoss ? t('loss') : t('profit'),
      value: hasIncome ? rupees(profit.abs()) : '—',
      color: isLoss ? const Color(0xFFC62828) : AppColors.primaryGreen,
    );
  }
}

/// Money not settled yet, side by side: what buyers still owe the farmer and
/// what the farmer still owes shops. Hidden when both are zero.
class MoneyToSettle extends StatelessWidget {
  final FrText t;
  final double toReceive;
  final double toPay;
  const MoneyToSettle({
    super.key,
    required this.t,
    required this.toReceive,
    required this.toPay,
  });

  @override
  Widget build(BuildContext context) {
    if (toReceive <= 0 && toPay <= 0) return const SizedBox.shrink();
    return Row(
      key: const ValueKey('fr-money-to-settle'),
      children: [
        Expanded(
          child: BigFigure(
            key: const ValueKey('fr-to-receive'),
            emoji: '⏳',
            label: t('toReceive'),
            value: rupees(toReceive),
            color: const Color(0xFFE65100),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: BigFigure(
            key: const ValueKey('fr-to-pay'),
            emoji: '📒',
            label: t('youOwe'),
            value: rupees(toPay),
            color: const Color(0xFFB71C1C),
          ),
        ),
      ],
    );
  }
}
