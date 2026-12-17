import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../constants/app_colors.dart';
import 'voice_guide.dart';

/// "Listen again" and voice on/off, for any screen the voice guide speaks on.
class VoiceControls extends ConsumerWidget {
  const VoiceControls({super.key, required this.onReplay, this.direction = Axis.horizontal});

  /// Says the screen's words again.
  final VoidCallback onReplay;

  /// Side by side, or one above the other (beside a sentence, leaving it the width).
  final Axis direction;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final guide = ref.watch(voiceGuideProvider);
    final l10n = AppLocalizations.of(context)!;
    return Flex(
      direction: direction,
      mainAxisSize: MainAxisSize.min,
      children: [
        _RoundButton(
          key: const ValueKey('voice-replay'),
          icon: Icons.replay_rounded,
          label: l10n.voiceListenAgain,
          active: guide.speaking,
          onTap: onReplay,
        ),
        const SizedBox(width: 10, height: 8),
        _RoundButton(
          key: const ValueKey('voice-mute'),
          icon: guide.muted ? Icons.volume_off_rounded : Icons.volume_up_rounded,
          label: guide.muted ? l10n.voiceTurnOn : l10n.voiceTurnOff,
          active: false,
          onTap: () => guide.setMuted(!guide.muted),
        ),
      ],
    );
  }
}

/// The words the voice guide says on this screen, always shown as text too, with its controls.
class VoiceBar extends ConsumerWidget {
  const VoiceBar({super.key, required this.text, required this.onReplay});

  final String text;
  final VoidCallback onReplay;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final speaking = ref.watch(voiceGuideProvider.select((g) => g.speaking));
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
      decoration: BoxDecoration(
        color: speaking ? const Color(0xFFE8F3E9) : AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: speaking ? AppColors.primaryGreen : AppColors.borderSubtle,
          width: speaking ? 2 : 1.2,
        ),
      ),
      child: Row(
        children: [
          Icon(
            speaking ? Icons.graphic_eq_rounded : Icons.record_voice_over_rounded,
            color: AppColors.primaryGreen,
            size: 26,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w600,
                color: AppColors.textPrimary,
                height: 1.35,
              ),
            ),
          ),
          const SizedBox(width: 8),
          VoiceControls(onReplay: onReplay, direction: Axis.vertical),
        ],
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({super.key, required this.icon, required this.label, required this.active, required this.onTap});

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: label,
      child: Semantics(
        button: true,
        label: label,
        child: Material(
          color: active ? AppColors.primaryGreen : const Color(0xFFEAF2EA),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(
              width: 48,
              height: 48,
              child: Icon(icon, size: 26, color: active ? Colors.white : AppColors.primaryGreen),
            ),
          ),
        ),
      ),
    );
  }
}
