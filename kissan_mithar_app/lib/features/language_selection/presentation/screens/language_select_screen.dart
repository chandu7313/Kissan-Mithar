import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../core/session/auth_status.dart';
import '../../../../core/voice/voice_bar.dart';
import '../../../../core/voice/voice_guide.dart';
import '../../../../core/voice/voice_prompts.g.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/widgets/large_button.dart';

/// The first question of the app: which language. Nothing is chosen until the farmer taps a
/// card. The voice says "Choose your language" in every language, then names each language
/// while its card lights up (lighting up never chooses it).
class LanguageSelectScreen extends ConsumerStatefulWidget {
  const LanguageSelectScreen({super.key});

  /// Cards in the order the voice names them (reading order on screen).
  static const List<AppLanguage> order = [
    AppLanguage.english,
    AppLanguage.telugu,
    AppLanguage.hindi,
    AppLanguage.kannada,
  ];

  /// The guide's lines: the question in each language, then each language's name with its card.
  static List<VoiceLine> introLines() => [
        for (final lang in order) VoiceLine.prompt('lang.intro', lang.code),
        for (final lang in order) VoiceLine.prompt('lang.name', lang.code, tag: lang.code),
      ];

  @override
  ConsumerState<LanguageSelectScreen> createState() => _LanguageSelectScreenState();
}

class _LanguageSelectScreenState extends ConsumerState<LanguageSelectScreen> {
  AppLanguage? _selected;
  late final VoiceGuide _guide;

  @override
  void initState() {
    super.initState();
    _guide = ref.read(voiceGuideProvider);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _guide.say(LanguageSelectScreen.introLines(), owner: this);
    });
  }

  @override
  void dispose() {
    _guide.stop(owner: this);
    super.dispose();
  }

  void _choose(AppLanguage lang) {
    setState(() => _selected = lang);
    // The screens below switch at once; the choice is saved when the farmer taps Continue.
    ref.read(languageNotifierProvider.notifier).setLanguage(lang, persist: false);
    _guide.say([VoiceLine.prompt('lang.selected', lang.code)], owner: this);
  }

  Future<void> _continue() async {
    final lang = _selected;
    if (lang == null) return;
    await _guide.stop(owner: this);
    await ref.read(languageNotifierProvider.notifier).setLanguage(lang);
    languageChosen.value = true;
    if (mounted) context.push('/auth/phone');
  }

  static String _letter(AppLanguage lang) {
    switch (lang) {
      case AppLanguage.telugu:
        return 'అ';
      case AppLanguage.hindi:
        return 'अ';
      case AppLanguage.english:
        return 'A';
      case AppLanguage.kannada:
        return 'ಅ';
    }
  }

  @override
  Widget build(BuildContext context) {
    final heard = ref.watch(voiceGuideProvider.select((g) => g.tag));
    final selected = _selected;
    final intro = VoicePromptTexts.prompts['lang.intro']!;
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 22.0, vertical: 18.0),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  const SizedBox(height: 8),
                  Text(
                    intro['en']!.replaceAll('.', ''),
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 30,
                      fontWeight: FontWeight.w800,
                      color: AppColors.primaryGreen,
                      height: 1.2,
                    ),
                  ),
                  const SizedBox(height: 10),
                  // The same question in each language, for whoever reads it.
                  Text(
                    [for (final code in ['te', 'hi', 'kn']) intro[code]!].join('\n'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textSecondary,
                      height: 1.45,
                    ),
                  ),
                  const SizedBox(height: 14),
                  VoiceControls(
                    onReplay: () => _guide.replay(owner: this),
                  ),
                  const SizedBox(height: 18),
                  GridView.count(
                    crossAxisCount: 2,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    mainAxisSpacing: 14,
                    crossAxisSpacing: 14,
                    childAspectRatio: 1.0,
                    children: [
                      for (final lang in LanguageSelectScreen.order)
                        _LanguageCard(
                          key: ValueKey('language-${lang.code}'),
                          language: lang,
                          letter: _letter(lang),
                          selected: lang == selected,
                          heard: lang.code == heard,
                          onTap: () => _choose(lang),
                        ),
                    ],
                  ),
                  const SizedBox(height: 28),
                  LargeButton(
                    // Before a choice there is no language to say it in.
                    label: selected == null ? 'Continue' : l10n.continueText,
                    disabledBackgroundColor: const Color(0xFFB9BFB9),
                    trailingIcon: const Icon(Icons.arrow_forward, color: Colors.white, size: 22),
                    onPressed: selected == null ? null : _continue,
                  ),
                  const SizedBox(height: 12),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _LanguageCard extends StatelessWidget {
  const _LanguageCard({
    super.key,
    required this.language,
    required this.letter,
    required this.selected,
    required this.heard,
    required this.onTap,
  });

  final AppLanguage language;
  final String letter;

  /// Chosen by the farmer (stays until another card is tapped).
  final bool selected;

  /// Its name is being said right now (lit up, not chosen).
  final bool heard;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    const gold = Color(0xFFF2B705);
    final foreground = selected ? Colors.white : AppColors.textPrimary;
    return Semantics(
      button: true,
      selected: selected,
      label: '${language.nativeName}, ${language.englishName}',
      child: AnimatedScale(
        scale: heard ? 1.06 : 1.0,
        duration: const Duration(milliseconds: 200),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(22),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              decoration: BoxDecoration(
                color: selected
                    ? AppColors.primaryGreen
                    : heard
                        ? const Color(0xFFFFF6D6)
                        : AppColors.surface,
                borderRadius: BorderRadius.circular(22),
                border: Border.all(
                  color: selected
                      ? AppColors.primaryGreen
                      : heard
                          ? gold
                          : AppColors.borderSubtle,
                  width: heard ? 4 : (selected ? 2.5 : 1.5),
                ),
                boxShadow: [
                  BoxShadow(
                    color: heard
                        ? gold.withAlpha(110)
                        : selected
                            ? AppColors.primaryGreen.withAlpha(60)
                            : Colors.black.withAlpha(10),
                    blurRadius: heard ? 22 : 14,
                    spreadRadius: heard ? 2 : 0,
                    offset: const Offset(0, 4),
                  ),
                ],
              ),
              child: Stack(
                children: [
                  if (selected)
                    Positioned(
                      top: 10,
                      right: 10,
                      child: Container(
                        key: const ValueKey('language-check'),
                        width: 30,
                        height: 30,
                        decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                        child: const Icon(Icons.check_rounded, color: AppColors.primaryGreen, size: 22),
                      ),
                    ),
                  if (heard && !selected)
                    const Positioned(
                      top: 10,
                      right: 10,
                      child: Icon(Icons.volume_up_rounded, color: Color(0xFFB58500), size: 26),
                    ),
                  Center(
                    child: Padding(
                      padding: const EdgeInsets.all(8),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 58,
                            height: 58,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: selected ? Colors.white.withAlpha(40) : const Color(0xFFEAF2EA),
                              shape: BoxShape.circle,
                            ),
                            child: Text(
                              letter,
                              style: TextStyle(
                                fontSize: 30,
                                fontWeight: FontWeight.w800,
                                height: 1.1,
                                color: selected ? Colors.white : AppColors.primaryGreen,
                              ),
                            ),
                          ),
                          const SizedBox(height: 10),
                          FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              language.nativeName,
                              style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: foreground),
                            ),
                          ),
                          if (language != AppLanguage.english) ...[
                            const SizedBox(height: 2),
                            Text(
                              language.englishName,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                                color: selected ? Colors.white70 : AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
