import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/constants/app_colors.dart';
import '../../../core/localization/app_language.dart';
import '../../../core/voice/voice_bar.dart';
import '../../../core/voice/voice_guide.dart';
import '../../../core/voice/voice_prompts.g.dart';
import '../../../core/voice/voice_say_api.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/farmer_app_bar.dart';
import '../../../shared/widgets/large_button.dart';
import '../../../core/session/auth_status.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/onboarding_api.dart';
import 'name_step_controller.dart';

/// "Say your name": the first step after login. The farmer says their name (or types it after
/// trouble), sees and hears it read back, and confirms it before it is saved.
class NameOnboardingScreen extends ConsumerStatefulWidget {
  const NameOnboardingScreen({super.key});

  @override
  ConsumerState<NameOnboardingScreen> createState() => _NameOnboardingScreenState();
}

class _NameOnboardingScreenState extends ConsumerState<NameOnboardingScreen> with WidgetsBindingObserver {
  late final NameStepController _step;
  final TextEditingController _typed = TextEditingController();

  @override
  void initState() {
    super.initState();
    final auth = ref.read(authProvider.notifier);
    _step = NameStepController(
      lang: ref.read(languageNotifierProvider).code,
      guide: ref.read(voiceGuideProvider),
      recorder: ref.read(nameRecorderProvider),
      api: ref.read(onboardingApiProvider),
      sayApi: ref.read(voiceSayApiProvider),
      mic: ref.read(micPermissionProvider),
      onSaved: auth.nameConfirmed,
    )..addListener(_changed);
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _step.start();
    });
  }

  void _changed() {
    if (!mounted) return;
    if (_step.phase == NamePhase.done) {
      if (_step.nextStep == 'LOCATION') {
        ref.read(authProvider.notifier).continueOnboarding('LOCATION');
        context.go(onboardingPathFor('LOCATION'));
      } else {
        context.go('/notification-permission');
      }
      return;
    }
    setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Not "inactive": a permission question on screen makes the app inactive for a moment.
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      _step.pause();
    } else if (state == AppLifecycleState.resumed) {
      _step.recheckMic();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _step.removeListener(_changed);
    _step.dispose();
    _typed.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final step = _step;
    final Widget body;
    switch (step.phase) {
      case NamePhase.confirm:
        body = _confirmView(l10n, step);
      case NamePhase.typing:
        body = _typeView(l10n, step);
      case NamePhase.saving:
      case NamePhase.done:
        body = _busy(l10n.nameSaving);
      case NamePhase.starting:
      case NamePhase.ready:
      case NamePhase.listening:
      case NamePhase.understanding:
        body = _listenView(l10n, step);
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const FarmerAppBar(showTractorIcon: true, showBrandTitle: true, showLanguagePill: false),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (step.voiceText.isNotEmpty) VoiceBar(text: step.voiceText, onReplay: step.replay),
                  const SizedBox(height: 26),
                  body,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _title(String text) => Text(
    text,
    textAlign: TextAlign.center,
    style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: AppColors.textPrimary, height: 1.25),
  );

  Widget _message(String text, {Color color = AppColors.textSecondary}) => Text(
    text,
    textAlign: TextAlign.center,
    style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: color, height: 1.35),
  );

  Widget _busy(String text) => Column(
    children: [
      const SizedBox(height: 40),
      const SizedBox(width: 56, height: 56, child: CircularProgressIndicator(strokeWidth: 5)),
      const SizedBox(height: 24),
      _message(text),
    ],
  );

  String? _problemText(AppLocalizations l10n, NameStepController step) {
    switch (step.problem) {
      case NameProblem.micBlocked:
        return l10n.micBlocked;
      case NameProblem.notUnderstood:
        return VoicePromptTexts.prompts['name.not_understood']?[step.lang];
      case NameProblem.offline:
        return '${l10n.offlineTitle}. ${l10n.offlineHint}';
      case NameProblem.failed:
        return l10n.somethingWentWrong;
      case NameProblem.saveFailed:
        return l10n.nameSaveFailed;
      case NameProblem.invalidTyped:
        return l10n.nameInvalid;
      case NameProblem.micNeeded:
      case null:
        return null;
    }
  }

  Widget _typeLink(AppLocalizations l10n, NameStepController step) => step.canType
      ? Padding(
          padding: const EdgeInsets.only(top: 12),
          child: TextButton.icon(
            key: const ValueKey('name-type-instead'),
            onPressed: step.typeInstead,
            icon: const Icon(Icons.keyboard_rounded, size: 26),
            label: Text(l10n.nameTypeInstead, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          ),
        )
      : const SizedBox.shrink();

  Widget _listenView(AppLocalizations l10n, NameStepController step) {
    final listening = step.phase == NamePhase.listening;
    final understanding = step.phase == NamePhase.understanding;
    final problem = _problemText(l10n, step);
    final String status;
    if (listening) {
      status = l10n.nameListening;
    } else if (understanding) {
      status = l10n.nameUnderstanding;
    } else {
      status = l10n.nameTapMic;
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _title(VoicePromptTexts.prompts['name.prompt']?[step.lang] ?? ''),
        const SizedBox(height: 30),
        Center(
          child: understanding
              ? const SizedBox(
                  width: 150,
                  height: 150,
                  child: Padding(padding: EdgeInsets.all(40), child: CircularProgressIndicator(strokeWidth: 6)),
                )
              : _MicButton(
                  listening: listening,
                  level: step.level,
                  onTap: listening ? step.finishListening : step.listen,
                ),
        ),
        const SizedBox(height: 22),
        _message(status, color: listening ? AppColors.primaryGreen : AppColors.textPrimary),
        if (listening) ...[
          const SizedBox(height: 16),
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: LinearProgressIndicator(value: step.progress, minHeight: 10),
          ),
          const SizedBox(height: 20),
          LargeButton(
            key: const ValueKey('name-stop'),
            label: l10n.nameStop,
            leadingIcon: const Icon(Icons.stop_rounded, color: Colors.white, size: 26),
            backgroundColor: const Color(0xFFC0392B),
            onPressed: step.finishListening,
          ),
        ],
        if (problem != null && !listening && !understanding) ...[
          const SizedBox(height: 16),
          _message(problem, color: const Color(0xFFB3261E)),
        ],
        if (step.problem == NameProblem.micBlocked) ...[
          const SizedBox(height: 14),
          LargeButton(
            label: l10n.openSettings,
            isOutlined: true,
            leadingIcon: Icons.settings_rounded,
            onPressed: step.listen,
          ),
        ],
        if (!listening && !understanding) _typeLink(l10n, step),
      ],
    );
  }

  Widget _confirmView(AppLocalizations l10n, NameStepController step) {
    final name = step.heard?.name ?? '';
    final sentence = VoicePromptTexts.templates['name.confirm']?[step.lang] ?? '{name}?';
    final parts = sentence.split('{name}');
    const plain = TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: AppColors.textPrimary, height: 1.5);
    final problem = _problemText(l10n, step);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Icon(Icons.record_voice_over_rounded, size: 56, color: AppColors.primaryGreen),
        const SizedBox(height: 16),
        Text.rich(
          TextSpan(
            style: plain,
            children: [
              TextSpan(text: parts.first),
              TextSpan(
                text: name,
                style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: AppColors.primaryGreen),
              ),
              if (parts.length > 1) TextSpan(text: parts.sublist(1).join(name)),
            ],
          ),
          key: const ValueKey('name-heard'),
          textAlign: TextAlign.center,
        ),
        if (problem != null) ...[const SizedBox(height: 14), _message(problem, color: const Color(0xFFB3261E))],
        const SizedBox(height: 30),
        LargeButton(
          key: const ValueKey('name-yes'),
          label: l10n.nameYes,
          height: 64,
          leadingIcon: const Icon(Icons.check_circle_rounded, color: Colors.white, size: 28),
          onPressed: step.confirm,
        ),
        const SizedBox(height: 14),
        LargeButton(
          key: const ValueKey('name-say-again'),
          label: l10n.nameSayAgain,
          height: 64,
          isOutlined: true,
          leadingIcon: Icons.mic_rounded,
          onPressed: step.sayAgain,
        ),
        _typeLink(l10n, step),
      ],
    );
  }

  Widget _typeView(AppLocalizations l10n, NameStepController step) {
    final problem = _problemText(l10n, step);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _title(VoicePromptTexts.prompts['name.type_prompt']?[step.lang] ?? l10n.nameFieldHint),
        const SizedBox(height: 22),
        TextField(
          key: const ValueKey('name-field'),
          controller: _typed,
          autofocus: true,
          maxLength: 60,
          keyboardType: TextInputType.name,
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.done,
          onSubmitted: step.submitTyped,
          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
          decoration: InputDecoration(
            hintText: l10n.nameFieldHint,
            filled: true,
            fillColor: AppColors.surface,
            counterText: '',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)),
          ),
        ),
        if (problem != null) ...[const SizedBox(height: 10), _message(problem, color: const Color(0xFFB3261E))],
        const SizedBox(height: 22),
        LargeButton(
          key: const ValueKey('name-save'),
          label: l10n.save,
          height: 60,
          leadingIcon: const Icon(Icons.check_rounded, color: Colors.white, size: 26),
          onPressed: () => step.submitTyped(_typed.text),
        ),
        const SizedBox(height: 10),
        TextButton.icon(
          onPressed: step.speakInstead,
          icon: const Icon(Icons.mic_rounded, size: 26),
          label: Text(l10n.nameSpeakInstead, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        ),
      ],
    );
  }
}

/// The big microphone: tap to speak; while listening it grows with the farmer's voice, and a tap
/// stops it.
class _MicButton extends StatelessWidget {
  const _MicButton({required this.listening, required this.level, required this.onTap});

  final bool listening;
  final double level;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = listening ? const Color(0xFFC0392B) : AppColors.primaryGreen;
    return Semantics(
      button: true,
      label: listening ? 'Stop' : 'Microphone',
      child: SizedBox(
        width: 170,
        height: 170,
        child: Stack(
          alignment: Alignment.center,
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 120),
              width: listening ? 130 + 40 * level : 150,
              height: listening ? 130 + 40 * level : 150,
              decoration: BoxDecoration(shape: BoxShape.circle, color: color.withAlpha(listening ? 50 : 30)),
            ),
            Material(
              key: const ValueKey('name-mic'),
              color: color,
              shape: const CircleBorder(),
              elevation: 6,
              child: InkWell(
                customBorder: const CircleBorder(),
                onTap: onTap,
                child: SizedBox(
                  width: 120,
                  height: 120,
                  child: Icon(listening ? Icons.stop_rounded : Icons.mic_rounded, size: 64, color: Colors.white),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
