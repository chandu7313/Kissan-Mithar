import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/localization/app_language.dart';
import '../../../../core/session/auth_status.dart';
import '../../../../core/voice/greeting_voice.dart';
import '../../../../core/voice/voice_bar.dart';
import '../../../../core/voice/voice_guide.dart';
import '../../../../core/voice/voice_prompts.g.dart';
import '../../../auth/providers/auth_provider.dart';

/// "Welcome to Kissan Mithar, Ramulu garu!" at the top of home: always shown, and said once
/// each time the app is opened (with the farmer's name when the voice can say it).
class HomeGreeting extends ConsumerStatefulWidget {
  const HomeGreeting({super.key});

  /// Said once per app start (not every time home is shown again).
  static bool greetedThisLaunch = false;

  @override
  ConsumerState<HomeGreeting> createState() => _HomeGreetingState();
}

class _HomeGreetingState extends ConsumerState<HomeGreeting> {
  List<VoiceLine> _lines = const [];
  late final VoiceGuide _guide = ref.read(voiceGuideProvider);

  static String? _farmerName(String? name) {
    final clean = name?.trim() ?? '';
    // 'farmer' is the placeholder before a name was confirmed.
    return clean.length < 2 || clean.toLowerCase() == 'farmer' ? null : clean;
  }

  @override
  void initState() {
    super.initState();
    if (!HomeGreeting.greetedThisLaunch && authStatus.value == AuthStatus.signedIn) {
      HomeGreeting.greetedThisLaunch = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_greet()));
    }
  }

  Future<void> _greet() async {
    final lang = ref.read(languageNotifierProvider).code;
    final name = _farmerName(ref.read(authProvider).userName);
    final lines = name == null
        ? [VoiceLine.prompt('home.welcome', lang)]
        : await ref.read(greetingVoiceProvider).lines(name, lang);
    if (!mounted) return;
    _lines = lines;
    await _guide.say(lines, owner: this);
  }

  Future<void> _replay() async {
    if (_lines.isEmpty) {
      await _greet();
      return;
    }
    await _guide.say(_lines, owner: this);
  }

  @override
  void dispose() {
    unawaited(_guide.stop(owner: this));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lang = ref.watch(languageNotifierProvider).code;
    final name = _farmerName(ref.watch(authProvider.select((s) => s.userName)));
    final text = name == null ? (VoicePromptTexts.prompts['home.welcome']?[lang] ?? '') : GreetingVoice.text(lang, name);
    return Container(
      key: const Key('home-greeting'),
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
      decoration: BoxDecoration(
        color: const Color(0xFFE8F5E9),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Color(0xFF1B6327), height: 1.3),
            ),
          ),
          VoiceControls(onReplay: () => unawaited(_replay())),
        ],
      ),
    );
  }
}
