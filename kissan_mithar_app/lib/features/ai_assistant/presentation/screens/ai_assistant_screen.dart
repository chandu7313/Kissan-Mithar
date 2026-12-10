import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../domain/models/ai_message.dart';
import '../../domain/models/ai_state.dart';
import '../providers/ai_assistant_provider.dart';

class AIAssistantScreen extends ConsumerStatefulWidget {
  const AIAssistantScreen({super.key});

  @override
  ConsumerState<AIAssistantScreen> createState() => _AIAssistantScreenState();
}

class _AIAssistantScreenState extends ConsumerState<AIAssistantScreen>
    with SingleTickerProviderStateMixin {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  final ImagePicker _picker = ImagePicker();
  final FocusNode _inputFocus = FocusNode();

  /// Ripples around the mic while listening, and KM 360's face while it speaks.
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1600),
  );

  /// Voice first: only the mic shows until the farmer taps the keyboard button.
  bool _typing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _animate(ref.read(aiAssistantProvider).state);
    });
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    _inputFocus.dispose();
    _pulse.dispose();
    super.dispose();
  }

  /// Moves only while KM 360 listens or speaks (and never when the phone asks for less motion).
  void _animate(AIAssistantState state) {
    final on =
        (state == AIAssistantState.listening ||
            state == AIAssistantState.aiSpeaking) &&
        !(MediaQuery.maybeDisableAnimationsOf(context) ?? false);
    if (on && !_pulse.isAnimating) {
      _pulse.repeat();
    } else if (!on && _pulse.isAnimating) {
      _pulse.stop();
      _pulse.value = 0;
    }
  }

  void _setTyping(bool typing) {
    setState(() => _typing = typing);
    if (typing) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _inputFocus.requestFocus();
      });
    } else {
      _inputFocus.unfocus();
    }
  }

  void _send() {
    final text = _input.text;
    final state = ref.read(aiAssistantProvider).state;
    // While KM 360 is thinking the farmer can already type the next answer; it is sent after.
    if (text.trim().isEmpty ||
        state == AIAssistantState.processing ||
        state == AIAssistantState.understanding) {
      return;
    }
    _input.clear();
    ref.read(aiAssistantProvider.notifier).sendText(text);
  }

  Future<void> _pickPhoto() async {
    final talk = ref.read(aiAssistantProvider.notifier).talkLanguage;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Wrap(
            children: [
              ListTile(
                leading: const Icon(
                  Icons.photo_camera_rounded,
                  color: AppColors.primary,
                ),
                title: Text(aiText('camera', talk)),
                onTap: () => Navigator.pop(ctx, ImageSource.camera),
              ),
              ListTile(
                leading: const Icon(
                  Icons.photo_library_rounded,
                  color: AppColors.primary,
                ),
                title: Text(aiText('gallery', talk)),
                onTap: () => Navigator.pop(ctx, ImageSource.gallery),
              ),
            ],
          ),
        ),
      ),
    );
    if (source == null) return;
    try {
      // Small enough to upload quickly on a village connection, sharp enough for the disease model.
      final file = await _picker.pickImage(
        source: source,
        maxWidth: 1280,
        maxHeight: 1280,
        imageQuality: 80,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      final text = _input.text;
      _input.clear();
      await ref.read(aiAssistantProvider.notifier).sendText(text, photo: bytes);
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not open the camera or gallery.')),
      );
    }
  }

  /// The chat stays on the newest message (a reply and its card) until the farmer scrolls up
  /// to read; scrolling back to the bottom pins it again.
  bool _follow = false;

  void _scrollToEnd() {
    _follow = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
  }

  bool _onListNote(Notification n) {
    if (!_scroll.hasClients) return false;
    final p = _scroll.position;
    final atEnd = p.maxScrollExtent - p.pixels < 2;
    if (n is UserScrollNotification) {
      if (n.direction == ScrollDirection.forward)
        _follow = false; // up, to read
    } else if (n is ScrollEndNotification) {
      // The list only learns its full length as new items are laid out, so the end can move
      // while scrolling there.
      if (atEnd) {
        _follow = true;
      } else if (_follow) {
        _scrollToEnd();
      }
    } else if (n is ScrollMetricsNotification &&
        _follow &&
        !atEnd &&
        !p.isScrollingNotifier.value) {
      p.jumpTo(p.maxScrollExtent); // a card or the bottom panel changed size
    }
    return false;
  }

  void _goBack() {
    ref.read(aiAssistantProvider.notifier).stopSpeaking();
    // Opened from a link or after a browser refresh there is no screen to go back to.
    if (context.canPop()) {
      context.pop();
    } else {
      context.go('/home');
    }
  }

  @override
  Widget build(BuildContext context) {
    final aiState = ref.watch(aiAssistantProvider);
    ref.watch(languageProvider);
    // Labels follow the language the farmer is actually talking in.
    final lang = ref.read(aiAssistantProvider.notifier).talkLanguage;
    final isListening = aiState.state == AIAssistantState.listening;
    final isProcessing =
        aiState.state == AIAssistantState.processing ||
        aiState.state == AIAssistantState.understanding;
    final isSpeaking = aiState.state == AIAssistantState.aiSpeaking;
    final onlyGreeting = aiState.messages.length <= 1;
    // The reply being spoken right now: its face moves.
    final speakingIndex = isSpeaking
        ? aiState.messages.lastIndexWhere((m) => !m.isUser)
        : -1;

    // Follow the conversation once it starts; the greeting screen stays at the top.
    ref.listen(aiAssistantProvider.select((s) => s.messages.length), (
      _,
      count,
    ) {
      if (count > 1) _scrollToEnd();
    });
    ref.listen(
      aiAssistantProvider.select((s) => s.state),
      (_, state) => _animate(state),
    );

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: _header(aiState.state, lang),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: NotificationListener<Notification>(
                onNotification: _onListNote,
                child: ListView(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
                  children: [
                    // Before the first question the greeting sits in the welcome card,
                    // so the topic tiles fit on the screen too.
                    if (onlyGreeting)
                      _welcomeCard(
                        lang,
                        aiState.messages.firstOrNull,
                        live: speakingIndex == 0,
                      ),
                    for (final (i, m) in aiState.messages.indexed)
                      if (!onlyGreeting || i > 0)
                        _bubble(m, lang, live: i == speakingIndex),
                    if (isProcessing) _thinkingBubble(),
                    if (onlyGreeting && !isProcessing)
                      _buildShortcutsGrid(lang),
                  ],
                ),
              ),
            ),
            _inputPanel(
              aiState.state,
              lang,
              isListening: isListening,
              isProcessing: isProcessing,
              isSpeaking: isSpeaking,
            ),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- header

  PreferredSizeWidget _header(AIAssistantState state, AppLanguage lang) {
    final dot = switch (state) {
      AIAssistantState.listening => Colors.redAccent,
      AIAssistantState.aiSpeaking => AppColors.accentSunGold,
      AIAssistantState.processing ||
      AIAssistantState.understanding => Colors.orangeAccent,
      _ => const Color(0xFF7CDA6E),
    };
    return AppBar(
      toolbarHeight: 68,
      elevation: 0,
      foregroundColor: Colors.white,
      systemOverlayStyle: SystemUiOverlayStyle.light,
      flexibleSpace: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            colors: [AppColors.darkGreen, AppColors.lightGreenCard],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.vertical(bottom: Radius.circular(22)),
        ),
      ),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(22)),
      ),
      backgroundColor: Colors.transparent,
      leading: IconButton(
        icon: const Icon(Icons.arrow_back),
        color: Colors.white,
        onPressed: _goBack,
      ),
      titleSpacing: 0,
      title: Row(
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: Colors.white,
                  border: Border.all(color: Colors.white, width: 2),
                ),
                child: ClipOval(
                  child: Image.asset(
                    'assets/images/ai-bot.png',
                    fit: BoxFit.cover,
                  ),
                ),
              ),
              Positioned(
                right: -1,
                bottom: -1,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 250),
                  width: 13,
                  height: 13,
                  decoration: BoxDecoration(
                    color: dot,
                    shape: BoxShape.circle,
                    border: Border.all(color: AppColors.darkGreen, width: 2),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  'KM 360',
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                    letterSpacing: 0.3,
                  ),
                ),
                Text(
                  aiText('kmSubtitle', lang),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    color: Colors.white.withValues(alpha: 0.85),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------- welcome

  Widget _welcomeCard(
    AppLanguage lang,
    AIMessage? greeting, {
    bool live = false,
  }) {
    return Container(
      // Grows with the text: Telugu and Kannada lines can wrap more than English.
      constraints: const BoxConstraints(minHeight: 150),
      margin: const EdgeInsets.only(bottom: 4),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        image: const DecorationImage(
          // Decoded small: it is shown about 400 points wide.
          image: ResizeImage(
            AssetImage('assets/images/farmer-talk-with-aibot.png'),
            width: 900,
          ),
          fit: BoxFit.cover,
          alignment: Alignment.centerRight,
        ),
        boxShadow: [
          BoxShadow(
            color: AppColors.darkGreen.withValues(alpha: 0.16),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 12, 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: LinearGradient(
            colors: [
              Colors.white.withValues(alpha: 0.97),
              Colors.white.withValues(alpha: 0.9),
              Colors.white.withValues(alpha: 0.0),
            ],
            stops: const [0.0, 0.5, 0.78],
          ),
        ),
        child: Row(
          children: [
            Expanded(
              flex: 58,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _face(30, live: live),
                      const SizedBox(width: 8),
                      const Text(
                        'KM 360',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: AppColors.darkGreen,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    greeting?.text ?? aiText('kmSubtitle', lang),
                    style: const TextStyle(
                      fontSize: 15.5,
                      height: 1.42,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  if (greeting != null)
                    TextButton.icon(
                      key: const Key('km360_replay'),
                      style: TextButton.styleFrom(
                        foregroundColor: AppColors.primary,
                        visualDensity: VisualDensity.compact,
                        padding: EdgeInsets.zero,
                      ),
                      onPressed: () => ref
                          .read(aiAssistantProvider.notifier)
                          .sayAgain(greeting.text),
                      icon: const Icon(Icons.volume_up_rounded, size: 18),
                      label: Text(
                        aiText('hearAgain', lang),
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    )
                  else
                    const SizedBox(height: 8),
                ],
              ),
            ),
            const Spacer(flex: 42),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- chat

  /// KM 360's face: gently "breathes" while it speaks, ripples while it listens.
  Widget _face(double size, {bool live = false}) {
    final face = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white,
        border: Border.all(
          color: AppColors.primary.withValues(alpha: 0.25),
          width: 1.5,
        ),
      ),
      child: ClipOval(
        child: Image.asset('assets/images/ai-bot.png', fit: BoxFit.cover),
      ),
    );
    if (!live) return face;
    return AnimatedBuilder(
      animation: _pulse,
      builder: (_, child) => Transform.scale(
        scale: 1 + 0.06 * math.sin(_pulse.value * 2 * math.pi).abs(),
        child: child,
      ),
      child: face,
    );
  }

  Widget _bubble(AIMessage m, AppLanguage lang, {bool live = false}) {
    if (m.action != null) return _actionCard(m);
    if (m.isUser) {
      return Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.only(top: 6, bottom: 6, left: 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              colors: [AppColors.lightGreenCard, AppColors.primary],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.only(
              topLeft: Radius.circular(20),
              topRight: Radius.circular(20),
              bottomLeft: Radius.circular(20),
              bottomRight: Radius.circular(6),
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (m.hasPhoto)
                const Padding(
                  padding: EdgeInsets.only(bottom: 4),
                  child: Icon(
                    Icons.photo_rounded,
                    color: Colors.white,
                    size: 22,
                  ),
                ),
              SelectableText(
                m.text,
                style: const TextStyle(
                  fontSize: 16.5,
                  height: 1.4,
                  color: Colors.white,
                ),
              ),
            ],
          ),
        ),
      );
    }

    final notice = m.isNotice;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          _face(32, live: live),
          const SizedBox(width: 8),
          Flexible(
            child: Container(
              margin: const EdgeInsets.only(right: 28),
              padding: const EdgeInsets.fromLTRB(16, 12, 12, 6),
              decoration: BoxDecoration(
                color: notice ? const Color(0xFFFFF4E0) : Colors.white,
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(20),
                  topRight: Radius.circular(20),
                  bottomLeft: Radius.circular(6),
                  bottomRight: Radius.circular(20),
                ),
                border: Border.all(
                  color: notice
                      ? const Color(0xFFFFD699)
                      : AppColors.borderSubtle,
                ),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.04),
                    blurRadius: 10,
                    offset: const Offset(0, 3),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (notice)
                        const Padding(
                          padding: EdgeInsets.only(right: 8, top: 2),
                          child: Icon(
                            Icons.info_rounded,
                            size: 20,
                            color: Color(0xFFE08A00),
                          ),
                        ),
                      Flexible(
                        child: Padding(
                          padding: const EdgeInsets.only(right: 4),
                          child: SelectableText(
                            m.text,
                            style: const TextStyle(
                              fontSize: 16.5,
                              height: 1.45,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (!notice)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton.icon(
                        key: const Key('km360_replay'),
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                        ),
                        onPressed: () => ref
                            .read(aiAssistantProvider.notifier)
                            .sayAgain(m.text),
                        icon: const Icon(Icons.volume_up_rounded, size: 18),
                        label: Text(
                          aiText('hearAgain', lang),
                          style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    )
                  else
                    const SizedBox(height: 6),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _thinkingBubble() {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          _face(32),
          const SizedBox(width: 8),
          Container(
            key: const Key('km360_thinking'),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(20),
                topRight: Radius.circular(20),
                bottomLeft: Radius.circular(6),
                bottomRight: Radius.circular(20),
              ),
              border: Border.all(color: AppColors.borderSubtle),
            ),
            child: const _ThinkingDots(),
          ),
        ],
      ),
    );
  }

  /// A request KM 360 filled in (confirm / change), or an app section to open.
  Widget _actionCard(AIMessage m) {
    final a = m.action!;
    final lang = ref.read(aiAssistantProvider.notifier).talkLanguage;
    final notifier = ref.read(aiAssistantProvider.notifier);
    String label(String prefix, String key) {
      final t = aiText('$prefix$key', lang);
      return t == '$prefix$key' ? key : t;
    }

    final status = m.actionStatus;
    final open = !a.isSubmit;
    final canAnswer =
        a.isSubmit &&
        (status == ActionStatus.waiting || status == ActionStatus.failed);
    final icon = switch (a.service) {
      'LABOUR' => Icons.groups_rounded,
      'EXPERT_CALL' => Icons.support_agent_rounded,
      'DISEASE_HELP' => Icons.healing_rounded,
      'FERTILIZER_PLAN' => Icons.science_rounded,
      'SELL_CROP' => Icons.storefront_rounded,
      'MACHINERY' => Icons.agriculture_rounded,
      _ => Icons.open_in_new_rounded,
    };

    Widget statusLine() {
      switch (status) {
        case ActionStatus.sending:
          return Row(
            children: [
              const SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              const SizedBox(width: 8),
              Text(aiText('stSending', lang)),
            ],
          );
        case ActionStatus.sent:
          return Row(
            children: [
              const Icon(Icons.check_circle_rounded, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  aiText('stSent', lang) +
                      ((m.reference ?? '').isNotEmpty &&
                              m.reference!.length <= 20
                          ? ' • ${aiText('reference', lang)}: ${m.reference}'
                          : ''),
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            ],
          );
        case ActionStatus.failed:
          return Text(
            aiText('stFailed', lang),
            style: const TextStyle(color: Colors.redAccent),
          );
        case ActionStatus.cancelled:
        case ActionStatus.replaced:
          return Text(
            aiText('stCancelled', lang),
            style: const TextStyle(color: AppColors.textSecondary),
          );
        case ActionStatus.waiting:
          return const SizedBox.shrink();
      }
    }

    final buttonShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(14),
    );
    return Padding(
      padding: const EdgeInsets.only(left: 40, right: 12, top: 6, bottom: 6),
      child: Container(
        key: Key('km360_action_${a.service}'),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: AppColors.primary.withValues(alpha: 0.3)),
          boxShadow: [
            BoxShadow(
              color: AppColors.darkGreen.withValues(alpha: 0.08),
              blurRadius: 14,
              offset: const Offset(0, 5),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(9),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.1),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(icon, color: AppColors.primary, size: 22),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    label('svc_', a.service),
                    style: const TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
            if (!open) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Column(
                  children: [
                    for (final d in a.details)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              width: 110,
                              child: Text(
                                label('d_', d.key),
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 14,
                                ),
                              ),
                            ),
                            Expanded(
                              child: Text(
                                label('v_', d.value),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 15,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 12),
            if (open)
              FilledButton.icon(
                key: const Key('km360_action_open'),
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  shape: buttonShape,
                  minimumSize: const Size(0, 46),
                ),
                onPressed: a.route == null
                    ? null
                    : () => context.push(a.route!),
                icon: const Icon(Icons.open_in_new_rounded),
                label: Text(aiText('btnOpen', lang)),
              )
            else if (canAnswer)
              Row(
                children: [
                  // Confirm is the main step, so it gets the wider button.
                  Expanded(
                    flex: 3,
                    child: FilledButton.icon(
                      key: const Key('km360_action_confirm'),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        shape: buttonShape,
                        minimumSize: const Size(0, 48),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        textStyle: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      onPressed: () => notifier.confirmAction(a.id),
                      icon: const Icon(Icons.check_rounded),
                      label: Text(aiText('btnConfirm', lang)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 2,
                    child: OutlinedButton(
                      key: const Key('km360_action_change'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.primary,
                        side: const BorderSide(color: AppColors.primary),
                        shape: buttonShape,
                        minimumSize: const Size(0, 48),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        textStyle: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      onPressed: () => notifier.cancelAction(a.id),
                      child: Text(aiText('btnChange', lang)),
                    ),
                  ),
                ],
              ),
            if (!open) ...[const SizedBox(height: 6), statusLine()],
          ],
        ),
      ),
    );
  }

  /// Each tile asks a KM 360 model directly; the Disease tile opens the camera for a leaf photo.
  Widget _buildShortcutsGrid(AppLanguage lang) {
    // Questions are asked in the farmer's language, so KM 360 answers in it too.
    final shortcuts = <Map<String, Object?>>[
      {
        'icon': Icons.grass_rounded,
        'label': aiText('tileCrop', lang),
        'color': AppColors.primaryGreen,
        'ask': aiText('askCrop', lang),
      },
      {
        'icon': Icons.bug_report_rounded,
        'label': aiText('tileDisease', lang),
        'color': const Color(0xFFD84315),
        'ask': null,
      },
      {
        'icon': Icons.science_rounded,
        'label': aiText('tileFertilizer', lang),
        'color': AppColors.secondary,
        'ask': aiText('askFertilizer', lang),
      },
      {
        'icon': Icons.terrain_rounded,
        'label': aiText('tileSoil', lang),
        'color': AppColors.tertiary,
        'ask': aiText('askSoil', lang),
      },
      {
        'icon': Icons.water_drop_rounded,
        'label': aiText('tileWater', lang),
        'color': AppColors.weatherBlue,
        'ask': aiText('askWater', lang),
      },
      {
        'icon': Icons.bar_chart_rounded,
        'label': aiText('tileYield', lang),
        'color': const Color(0xFF6D4C41),
        'ask': aiText('askYield', lang),
      },
      {
        'icon': Icons.wb_sunny_rounded,
        'label': aiText('tileWeather', lang),
        'color': const Color(0xFFEF8F00),
        'ask': aiText('askWeather', lang),
      },
      {
        'icon': Icons.storefront_rounded,
        'label': aiText('tileMandi', lang),
        'color': const Color(0xFFC77700),
        'ask': aiText('askMandi', lang),
      },
    ];

    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 10),
            child: Text(
              aiText('askAbout', lang),
              style: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
              ),
            ),
          ),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            padding: EdgeInsets.zero,
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 4,
              childAspectRatio: 0.86,
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
            ),
            itemCount: shortcuts.length,
            itemBuilder: (context, index) {
              final item = shortcuts[index];
              final ask = item['ask'] as String?;
              final color = item['color'] as Color;
              return Material(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                child: InkWell(
                  borderRadius: BorderRadius.circular(18),
                  onTap: () => ask == null
                      ? _pickPhoto()
                      : ref.read(aiAssistantProvider.notifier).sendText(ask),
                  child: Ink(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: color.withValues(alpha: 0.18)),
                      gradient: LinearGradient(
                        colors: [
                          color.withValues(alpha: 0.10),
                          color.withValues(alpha: 0.03),
                        ],
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                      ),
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          padding: const EdgeInsets.all(9),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            shape: BoxShape.circle,
                            boxShadow: [
                              BoxShadow(
                                color: color.withValues(alpha: 0.18),
                                blurRadius: 8,
                                offset: const Offset(0, 3),
                              ),
                            ],
                          ),
                          child: Icon(
                            item['icon'] as IconData,
                            color: color,
                            size: 26,
                          ),
                        ),
                        const SizedBox(height: 7),
                        // Gives way (ends in …) rather than overflowing when a label wraps.
                        Flexible(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Text(
                              item['label'] as String,
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textPrimary,
                              ),
                              textAlign: TextAlign.center,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------- input

  Widget _inputPanel(
    AIAssistantState state,
    AppLanguage lang, {
    required bool isListening,
    required bool isProcessing,
    required bool isSpeaking,
  }) {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.06),
            blurRadius: 24,
            offset: const Offset(0, -6),
          ),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          _buildStateIndicator(state, lang),
          const SizedBox(height: 6),
          if (_typing)
            _typingRow(lang, isProcessing: isProcessing)
          else
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _sideButton(
                  key: const Key('km360_keyboard'),
                  icon: Icons.keyboard_rounded,
                  label: aiText('lblType', lang),
                  tooltip: 'Type',
                  onPressed: isListening
                      ? null
                      : () {
                          if (isSpeaking) {
                            ref
                                .read(aiAssistantProvider.notifier)
                                .stopSpeaking();
                          }
                          _setTyping(true);
                        },
                ),
                const SizedBox(width: 26),
                _micButton(
                  lang,
                  isListening: isListening,
                  isProcessing: isProcessing,
                  isSpeaking: isSpeaking,
                ),
                const SizedBox(width: 26),
                _sideButton(
                  key: const Key('km360_photo'),
                  icon: Icons.add_a_photo_rounded,
                  label: aiText('lblPhoto', lang),
                  tooltip: 'Leaf photo',
                  onPressed: isProcessing || isListening ? null : _pickPhoto,
                ),
              ],
            ),
        ],
      ),
    );
  }

  /// A round button with its name under it, so farmers who read little still know what it does.
  Widget _sideButton({
    required Key key,
    required IconData icon,
    required String label,
    required String tooltip,
    required VoidCallback? onPressed,
  }) {
    return SizedBox(
      width: 70,
      child: Column(
        children: [
          const SizedBox(height: 10),
          Material(
            color: AppColors.background,
            shape: CircleBorder(
              side: BorderSide(
                color: onPressed == null
                    ? AppColors.borderSubtle
                    : AppColors.primary.withValues(alpha: 0.25),
              ),
            ),
            child: IconButton(
              key: key,
              tooltip: tooltip,
              iconSize: 27,
              padding: const EdgeInsets.all(13),
              onPressed: onPressed,
              color: AppColors.primary,
              icon: Icon(icon),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
              color: onPressed == null
                  ? AppColors.textMuted
                  : AppColors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }

  Widget _micButton(
    AppLanguage lang, {
    required bool isListening,
    required bool isProcessing,
    required bool isSpeaking,
  }) {
    final colors = isListening
        ? const [Color(0xFFFF6B5E), Color(0xFFE53935)]
        : const [Color(0xFF43A047), AppColors.darkGreen];
    const size = 78.0;
    return Column(
      children: [
        GestureDetector(
          onTap: isProcessing
              ? null
              : () {
                  final notifier = ref.read(aiAssistantProvider.notifier);
                  if (isListening) {
                    notifier.stopListening();
                  } else if (isSpeaking) {
                    notifier.stopSpeaking();
                  } else {
                    notifier.startListening();
                  }
                },
          child: SizedBox(
            width: size + 26,
            height: size + 26,
            child: AnimatedBuilder(
              animation: _pulse,
              builder: (_, child) {
                final t = _pulse.value;
                return Stack(
                  alignment: Alignment.center,
                  children: [
                    // Two ripples, half a beat apart, while KM 360 is listening.
                    if (isListening)
                      for (final phase in const [0.0, 0.5])
                        Builder(
                          builder: (_) {
                            final p = (t + phase) % 1.0;
                            return Container(
                              width: size + 26 * p,
                              height: size + 26 * p,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: colors.last.withValues(
                                  alpha: 0.28 * (1 - p),
                                ),
                              ),
                            );
                          },
                        ),
                    child!,
                  ],
                );
              },
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 300),
                width: size,
                height: size,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: LinearGradient(
                    colors: isProcessing
                        ? [Colors.grey.shade400, Colors.grey.shade500]
                        : colors,
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: colors.last.withValues(alpha: 0.35),
                      blurRadius: 18,
                      offset: const Offset(0, 6),
                    ),
                  ],
                ),
                child: Icon(
                  isListening
                      ? Icons.stop_rounded
                      : (isSpeaking
                            ? Icons.volume_off_rounded
                            : Icons.mic_rounded),
                  color: Colors.white,
                  size: 40,
                ),
              ),
            ),
          ),
        ),
        Text(
          aiText(isListening || isSpeaking ? 'lblStop' : 'lblSpeak', lang),
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w800,
            color: isListening ? const Color(0xFFE53935) : AppColors.darkGreen,
          ),
        ),
      ],
    );
  }

  Widget _typingRow(AppLanguage lang, {required bool isProcessing}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(30),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          IconButton(
            key: const Key('km360_voice'),
            tooltip: 'Speak',
            onPressed: isProcessing
                ? null
                : () {
                    _setTyping(false);
                    ref.read(aiAssistantProvider.notifier).startListening();
                  },
            color: AppColors.primary,
            icon: const Icon(Icons.mic_rounded, size: 27),
          ),
          IconButton(
            key: const Key('km360_photo'),
            tooltip: 'Leaf photo',
            onPressed: isProcessing ? null : _pickPhoto,
            color: AppColors.primary,
            icon: const Icon(Icons.add_a_photo_rounded, size: 25),
          ),
          Expanded(
            child: TextField(
              key: const Key('km360_input'),
              controller: _input,
              focusNode: _inputFocus,
              // Never switched off while KM 360 thinks: that would drop the keyboard.
              minLines: 1,
              maxLines: 4,
              maxLength: 2000,
              style: const TextStyle(fontSize: 16),
              textInputAction: TextInputAction.send,
              // Sending keeps the text box ready for the next answer ("weeding", "4 workers…").
              onEditingComplete: _send,
              decoration: InputDecoration(
                hintText: aiText('typeHint', lang),
                counterText: '',
                isDense: true,
                border: InputBorder.none,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: 12,
                ),
              ),
            ),
          ),
          IconButton.filled(
            key: const Key('km360_send'),
            tooltip: 'Send',
            style: IconButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
            onPressed: isProcessing ? null : _send,
            icon: const Icon(Icons.send_rounded, size: 22),
          ),
        ],
      ),
    );
  }

  Widget _buildStateIndicator(AIAssistantState state, AppLanguage lang) {
    var key = 'statusIdle';
    var color = AppColors.textSecondary;
    var icon = Icons.touch_app_rounded;

    if (state == AIAssistantState.listening) {
      key = 'statusListening';
      color = const Color(0xFFE53935);
      icon = Icons.hearing_rounded;
    } else if (state == AIAssistantState.understanding) {
      key = 'statusUnderstanding';
      color = const Color(0xFFE08A00);
      icon = Icons.auto_awesome_rounded;
    } else if (state == AIAssistantState.aiSpeaking) {
      key = 'statusSpeaking';
      color = AppColors.primary;
      icon = Icons.graphic_eq_rounded;
    } else if (state == AIAssistantState.processing) {
      key = 'statusThinking';
      color = const Color(0xFFE08A00);
      icon = Icons.auto_awesome_rounded;
    }

    return AnimatedContainer(
      key: const Key('km360_status'),
      duration: const Duration(milliseconds: 250),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 17, color: color),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              aiText(key, lang),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
                color: color,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Three dots that rise in turn while KM 360 thinks.
class _ThinkingDots extends StatefulWidget {
  const _ThinkingDots();

  @override
  State<_ThinkingDots> createState() => _ThinkingDotsState();
}

class _ThinkingDotsState extends State<_ThinkingDots>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (_, _) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < 3; i++)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 3),
              child: Transform.translate(
                offset: Offset(
                  0,
                  -4 * math.sin(((_c.value - i * 0.18) % 1.0) * math.pi),
                ),
                child: Container(
                  width: 9,
                  height: 9,
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.75),
                    shape: BoxShape.circle,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
