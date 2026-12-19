import 'dart:math' as math;

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart' show Ticker;
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../shared/widgets/privacy_disclosure_dialog.dart';
import '../../domain/models/ai_message.dart';
import '../../domain/models/ai_state.dart';
import '../providers/ai_assistant_provider.dart';

class AIAssistantScreen extends ConsumerStatefulWidget {
  const AIAssistantScreen({super.key});

  @override
  ConsumerState<AIAssistantScreen> createState() => _AIAssistantScreenState();
}

// A farm chat: a soft mint field behind the conversation, white KM 360 cards, light-green farmer
// bubbles, and one green accent for KM 360's own buttons.
const _canvas = Color(0xFFF1F8F2);
const _tint = Color(0xFFE7F3EA);
const _mine = Color(0xFFDDF3DF);
const _mineLine = Color(0xFFC6E8CA);
const _line = Color(0xFFE4E9E4);
const _emerald = Color(0xFF12A06A);
const _brand = LinearGradient(
  colors: [AppColors.primary, _emerald],
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
);
const _shadow = [
  BoxShadow(color: Color(0x120B3D1C), blurRadius: 24, offset: Offset(0, 8)),
];
const _softShadow = [
  BoxShadow(color: Color(0x100B3D1C), blurRadius: 12, offset: Offset(0, 3)),
];

/// "9:32 AM" under each message.
final _clock = DateFormat('h:mm a');

class _AIAssistantScreenState extends ConsumerState<AIAssistantScreen>
    with SingleTickerProviderStateMixin {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  final ImagePicker _picker = ImagePicker();
  final FocusNode _inputFocus = FocusNode();

  /// Voice first: the camera, the big mic and the keyboard button, until the farmer taps the
  /// keyboard to type.
  bool _typing = false;

  void _openKeyboard() {
    setState(() => _typing = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _inputFocus.requestFocus();
    });
  }

  /// The mic: tap to speak, tap again to send what was said.
  /// While KM 360 thinks the farmer may ask again: the mic stays on and the old answer is dropped.
  bool get _canAskAgain =>
      ref.read(aiAssistantProvider).state == AIAssistantState.processing;

  Future<void> _toggleMic(bool isListening) async {
    final notifier = ref.read(aiAssistantProvider.notifier);
    if (isListening) {
      notifier.stopListening();
      return;
    }
    final langCode = ref.read(languageNotifierProvider).code;
    final allowed = await PrivacyDisclosureDialog.ensureMicrophoneConsent(
      context,
      langCode: langCode,
    );
    if (!allowed || !mounted) return;
    _inputFocus.unfocus();
    if (_typing) setState(() => _typing = false);
    notifier.startListening();
  }

  /// Ripples around the mic while listening, and KM 360's face while it speaks.
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1600),
  );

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

  void _send() {
    final text = _input.text;
    final state = ref.read(aiAssistantProvider).state;
    // While KM 360 is thinking the farmer can already type the next answer; it is sent after.
    if (text.trim().isEmpty ||
        state == AIAssistantState.processing ||
        state == AIAssistantState.understanding) {
      return;
    }
    // No internet: the words stay in the box to send later.
    if (!ref.read(km360OnlineProvider)) {
      ref.read(aiAssistantProvider.notifier).offline();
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
    if (source == ImageSource.camera) {
      final allowed = await PrivacyDisclosureDialog.ensureCameraConsent(
        context,
        langCode: ref.read(languageNotifierProvider).code,
      );
      if (!allowed || !mounted) return;
    }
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
      if (n.direction == ScrollDirection.forward) {
        _follow = false; // up, to read
      }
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
    ref.watch(km360LanguageProvider);
    ref.watch(km360OnlineProvider);
    // Labels follow the language the farmer is actually talking in.
    final lang = ref.read(aiAssistantProvider.notifier).talkLanguage;
    final isListening = aiState.state == AIAssistantState.listening;
    final isProcessing =
        aiState.state == AIAssistantState.processing ||
        aiState.state == AIAssistantState.understanding;
    final messages = aiState.messages;
    final onlyGreeting = messages.length <= 1;
    // What the farmer is saying right now (before it is sent).
    final heard =
        (isListening || aiState.state == AIAssistantState.understanding)
        ? aiState.partialTranscript?.trim() ?? ''
        : '';
    // The reply being spoken right now: its face moves.
    final speakingIndex = aiState.state == AIAssistantState.aiSpeaking
        ? messages.lastIndexWhere((m) => !m.isUser)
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
    // The farmer's words appear at the bottom of the chat as they talk.
    ref.listen(aiAssistantProvider.select((s) => s.partialTranscript), (
      before,
      now,
    ) {
      if (now != null && (before == null || _follow)) _scrollToEnd();
    });

    // The conversation, with a "Today" chip wherever a new day starts.
    final chat = <Widget>[];
    DateTime? day;
    for (final (i, m) in messages.indexed) {
      // Before the first question the greeting sits in the welcome card instead.
      if (onlyGreeting && i == 0) continue;
      final d = DateUtils.dateOnly(m.timestamp);
      if (d != day) {
        day = d;
        chat.add(_dayChip(d, lang));
      }
      final prev = i > 0 ? messages[i - 1] : null;
      chat.add(
        _bubble(
          m,
          lang,
          live: i == speakingIndex,
          afterPhoto: prev != null && prev.isUser && prev.hasPhoto,
        ),
      );
    }

    return Scaffold(
      backgroundColor: _canvas,
      appBar: _header(aiState.state, lang, _lastReply(messages)),
      body: Stack(
        children: [
          const Positioned.fill(child: _FieldBackdrop()),
          SafeArea(
            top: false,
            child: Column(
              children: [
                Expanded(
                  child: NotificationListener<Notification>(
                    onNotification: _onListNote,
                    child: ListView(
                      controller: _scroll,
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 12),
                      children: [
                        if (onlyGreeting)
                          _welcomeCard(
                            lang,
                            messages.firstOrNull,
                            live: speakingIndex == 0,
                          ),
                        ...chat,
                        if (heard.isNotEmpty) _liveBubble(heard),
                        if (isProcessing) _thinkingBubble(),
                        if (onlyGreeting && !isProcessing && heard.isEmpty)
                          _buildShortcutsGrid(lang),
                      ],
                    ),
                  ),
                ),
                _typing
                    ? _composer(
                        lang,
                        isListening: isListening,
                        isProcessing: isProcessing,
                      )
                    : _voiceDock(
                        lang,
                        isListening: isListening,
                        isProcessing: isProcessing,
                      ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// KM 360's latest answer (not a notice or a card): what the speaker button says again.
  AIMessage? _lastReply(List<AIMessage> messages) {
    for (final m in messages.reversed) {
      if (!m.isUser && !m.isNotice && m.action == null && m.text.isNotEmpty) {
        return m;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- header

  /// తెలుగు, हिंदी or English: the language KM 360 talks in. Kept for next time.
  Widget _languageChoice(bool busy) {
    final chosen = ref.watch(km360LanguageProvider);
    return PopupMenuButton<AppLanguage>(
      key: const Key('km360_language'),
      enabled: !busy,
      tooltip: 'Language',
      initialValue: chosen,
      onSelected: (l) =>
          ref.read(km360LanguageChoiceProvider.notifier).choose(l),
      itemBuilder: (_) => [
        for (final l in km360Languages)
          PopupMenuItem(
            key: Key('km360_language_${l.code}'),
            value: l,
            child: Text(
              l.nativeName,
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
            ),
          ),
      ],
      child: Container(
        padding: const EdgeInsets.fromLTRB(10, 5, 4, 5),
        decoration: BoxDecoration(
          color: AppColors.primary.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              chosen.nativeName,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: busy ? AppColors.textSecondary : AppColors.primary,
              ),
            ),
            Icon(
              Icons.expand_more_rounded,
              size: 18,
              color: busy ? AppColors.textSecondary : AppColors.primary,
            ),
          ],
        ),
      ),
    );
  }

  PreferredSizeWidget _header(
    AIAssistantState state,
    AppLanguage lang,
    AIMessage? lastReply,
  ) {
    final dot = switch (state) {
      _ when !ref.read(km360OnlineProvider) => const Color(0xFF9E9E9E),
      AIAssistantState.listening => Colors.redAccent,
      AIAssistantState.aiSpeaking => AppColors.accentSunGold,
      AIAssistantState.processing ||
      AIAssistantState.understanding => Colors.orangeAccent,
      _ => const Color(0xFF34C759),
    };
    final speaking = state == AIAssistantState.aiSpeaking;
    final busy =
        state == AIAssistantState.listening ||
        state == AIAssistantState.processing ||
        state == AIAssistantState.understanding;
    final notifier = ref.read(aiAssistantProvider.notifier);
    return AppBar(
      toolbarHeight: 62,
      elevation: 0,
      scrolledUnderElevation: 0,
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      foregroundColor: AppColors.textPrimary,
      systemOverlayStyle: SystemUiOverlayStyle.dark,
      shape: const Border(bottom: BorderSide(color: _line)),
      leadingWidth: 48,
      leading: IconButton(
        key: const Key('km360_back'),
        tooltip: 'Back',
        icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 22),
        color: AppColors.primary,
        onPressed: _goBack,
      ),
      titleSpacing: 0,
      title: Row(
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              _face(42, live: speaking),
              Positioned(
                right: 1,
                bottom: 1,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 250),
                  width: 12,
                  height: 12,
                  decoration: BoxDecoration(
                    color: dot,
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2),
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
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Flexible(
                      child: Text(
                        'KM 360',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 18.5,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.3,
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ),
                    SizedBox(width: 5),
                    Icon(
                      Icons.verified_rounded,
                      size: 19,
                      color: AppColors.primary,
                    ),
                  ],
                ),
                const SizedBox(height: 1),
                _buildStateIndicator(state, lang),
              ],
            ),
          ),
        ],
      ),
      actions: [
        _languageChoice(busy),
        // Hears KM 360's latest answer again, or stops it while it speaks.
        IconButton(
          key: const Key('km360_speaker'),
          tooltip: speaking ? 'Stop' : 'Hear again',
          iconSize: 28,
          color: AppColors.primary,
          onPressed: speaking
              ? notifier.stopSpeaking
              : (busy || lastReply == null)
              ? null
              : () => notifier.sayAgain(lastReply.text),
          icon: Icon(
            speaking ? Icons.volume_off_rounded : Icons.volume_up_outlined,
          ),
        ),
        const SizedBox(width: 6),
      ],
    );
  }

  /// "Today", "Yesterday", or the date, between the messages of different days.
  Widget _dayChip(DateTime day, AppLanguage lang) {
    final today = DateUtils.dateOnly(DateTime.now());
    final label = day == today
        ? aiText('today', lang)
        : day == today.subtract(const Duration(days: 1))
        ? aiText('yesterday', lang)
        : DateFormat('d MMM yyyy').format(day);
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 10),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 5),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.92),
          borderRadius: BorderRadius.circular(12),
          boxShadow: _softShadow,
        ),
        child: Text(
          label,
          style: const TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
            color: AppColors.textSecondary,
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- welcome

  // ---------------------------------------------------------------- welcome

  /// Before the first question: KM 360's glowing face, the greeting in large type, and
  /// "Hear again".
  Widget _welcomeCard(
    AppLanguage lang,
    AIMessage? greeting, {
    bool live = false,
  }) {
    final text = greeting?.text ?? aiText('kmSubtitle', lang);
    // "Namaste!" becomes the headline; the rest of the greeting sits under it.
    final split = RegExp(
      r'^(.+?[!.?।])\s+(.+)$',
      dotAll: true,
    ).firstMatch(text);
    final headline = split?.group(1) ?? text;
    final body = split?.group(2);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 12, 4, 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  boxShadow: [
                    BoxShadow(
                      color: _emerald.withValues(alpha: 0.35),
                      blurRadius: 22,
                      spreadRadius: 1,
                    ),
                  ],
                ),
                child: _face(46, live: live),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: ShaderMask(
                  blendMode: BlendMode.srcIn,
                  shaderCallback: _brand.createShader,
                  child: Text(
                    headline,
                    style: const TextStyle(
                      fontSize: 26,
                      height: 1.2,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.6,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (body != null) ...[
            const SizedBox(height: 10),
            Text(
              body,
              style: const TextStyle(
                fontSize: 14.5,
                height: 1.45,
                color: AppColors.textSecondary,
              ),
            ),
          ],
          if (greeting != null) ...[
            const SizedBox(height: 10),
            _hearAgain(greeting.text, lang),
          ],
        ],
      ),
    );
  }

  /// "Hear again": KM 360 says [text] once more (it is kept, so it plays at once).
  Widget _hearAgain(String text, AppLanguage lang) {
    return Material(
      color: Colors.white,
      shape: const StadiumBorder(side: BorderSide(color: _line)),
      child: InkWell(
        key: const Key('km360_replay'),
        customBorder: const StadiumBorder(),
        onTap: () => ref.read(aiAssistantProvider.notifier).sayAgain(text),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.volume_up_rounded,
                size: 16,
                color: AppColors.primary,
              ),
              const SizedBox(width: 6),
              Text(
                aiText('hearAgain', lang),
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- chat

  /// KM 360's robot face on a soft round badge; it gently "breathes" while KM 360 speaks.
  Widget _face(double size, {bool live = false}) {
    final face = Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(size * 0.05),
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: _tint,
        border: Border.all(color: Colors.white, width: 2),
        boxShadow: _softShadow,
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

  /// The words the app sends with a photo the farmer did not caption; not shown under the photo.
  static final _photoOnly = {
    for (final l in AppLanguage.values) aiText('photoMessage', l),
  };

  Widget _bubble(
    AIMessage m,
    AppLanguage lang, {
    bool live = false,
    bool afterPhoto = false,
  }) {
    if (m.action != null) return _actionCard(m);
    if (m.isUser) return _mineBubble(m);
    if (m.isNotice) return _noticeBubble(m);
    return _replyBubble(m, lang, live: live, analysis: afterPhoto);
  }

  /// "9:32 AM", with read ticks on the farmer's own messages.
  Widget _stamp(DateTime t, {bool mine = false, bool onPhoto = false}) {
    final color = onPhoto ? Colors.white : AppColors.textSecondary;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(_clock.format(t), style: TextStyle(fontSize: 11.5, color: color)),
        if (mine) ...[
          const SizedBox(width: 3),
          Icon(
            Icons.done_all_rounded,
            size: 15,
            color: onPhoto ? Colors.white : AppColors.primary,
          ),
        ],
      ],
    );
  }

  /// The farmer's photo, with the time on it.
  Widget _photo(AIMessage m) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: Stack(
        children: [
          Image.memory(
            m.photo!,
            width: 250,
            height: 190,
            fit: BoxFit.cover,
            gaplessPlayback: true,
          ),
          Positioned(
            right: 8,
            bottom: 6,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.35),
                borderRadius: BorderRadius.circular(10),
              ),
              child: _stamp(m.timestamp, mine: true, onPhoto: true),
            ),
          ),
        ],
      ),
    );
  }

  /// What the farmer said or typed, on the right in light green; a photo shows as the photo.
  Widget _mineBubble(AIMessage m) {
    final caption = m.hasPhoto && _photoOnly.contains(m.text) ? null : m.text;
    final maxWidth = MediaQuery.sizeOf(context).width * 0.78;
    if (m.photo != null && caption == null) {
      return Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(19),
            border: Border.all(color: Colors.white, width: 3),
            boxShadow: _softShadow,
          ),
          child: _photo(m),
        ),
      );
    }
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        constraints: BoxConstraints(maxWidth: maxWidth),
        padding: m.photo != null
            ? const EdgeInsets.fromLTRB(4, 4, 4, 8)
            : const EdgeInsets.fromLTRB(14, 10, 12, 8),
        decoration: const BoxDecoration(
          color: _mine,
          border: Border.fromBorderSide(BorderSide(color: _mineLine)),
          borderRadius: BorderRadius.only(
            topLeft: Radius.circular(20),
            topRight: Radius.circular(20),
            bottomLeft: Radius.circular(20),
            bottomRight: Radius.circular(6),
          ),
          boxShadow: _softShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (m.photo != null)
              _photo(m)
            else if (m.hasPhoto)
              const Padding(
                padding: EdgeInsets.only(bottom: 4),
                child: Icon(
                  Icons.photo_rounded,
                  color: AppColors.primary,
                  size: 20,
                ),
              ),
            if (m.byVoice)
              const Padding(
                padding: EdgeInsets.only(bottom: 6),
                child: _VoiceTag(),
              ),
            if (caption != null)
              Padding(
                padding: m.photo != null
                    ? const EdgeInsets.fromLTRB(10, 8, 10, 0)
                    : EdgeInsets.zero,
                child: SelectableText(
                  caption,
                  style: const TextStyle(
                    fontSize: 15.5,
                    height: 1.45,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
            const SizedBox(height: 4),
            Padding(
              padding: EdgeInsets.only(right: m.photo != null ? 8 : 0),
              child: _stamp(m.timestamp, mine: true),
            ),
          ],
        ),
      ),
    );
  }

  /// A local notice (no connection, voice unavailable), not an answer.
  Widget _noticeBubble(AIMessage m) {
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF6E5),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFFFDDA6)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info_rounded, size: 18, color: Color(0xFFE08A00)),
          const SizedBox(width: 10),
          Expanded(
            child: SelectableText(
              m.text,
              style: const TextStyle(
                fontSize: 14.5,
                height: 1.45,
                color: AppColors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// KM 360's answer: its face, then a white card. An answer to a leaf photo is marked
  /// "Analysis result".
  Widget _replyBubble(
    AIMessage m,
    AppLanguage lang, {
    bool live = false,
    bool analysis = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(top: 6, bottom: 6, right: 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _face(36, live: live),
          const SizedBox(width: 8),
          Expanded(
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 12, 12, 8),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.only(
                  topLeft: Radius.circular(6),
                  topRight: Radius.circular(20),
                  bottomLeft: Radius.circular(20),
                  bottomRight: Radius.circular(20),
                ),
                border: Border.fromBorderSide(BorderSide(color: _line)),
                boxShadow: _softShadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (analysis) ...[
                    _analysisChip(lang),
                    const SizedBox(height: 8),
                  ],
                  SelectableText(
                    m.text,
                    style: const TextStyle(
                      fontSize: 15.5,
                      height: 1.5,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  // The time on the right; wraps on a narrow card or with large text.
                  SizedBox(
                    width: double.infinity,
                    child: Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      runSpacing: 4,
                      children: [_hearAgain(m.text, lang), _stamp(m.timestamp)],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _analysisChip(AppLanguage lang) {
    return Container(
      padding: const EdgeInsets.fromLTRB(6, 4, 12, 4),
      decoration: BoxDecoration(
        color: _tint,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(
            Icons.check_circle_rounded,
            size: 20,
            color: AppColors.primary,
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              aiText('analysisResult', lang),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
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
        children: [
          _face(36),
          const SizedBox(width: 8),
          Container(
            key: const Key('km360_thinking'),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            decoration: const BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.only(
                topLeft: Radius.circular(6),
                topRight: Radius.circular(20),
                bottomLeft: Radius.circular(20),
                bottomRight: Radius.circular(20),
              ),
              boxShadow: _softShadow,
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

    const pill = StadiumBorder();
    const pillText = TextStyle(fontSize: 14, fontWeight: FontWeight.w600);
    return Padding(
      padding: const EdgeInsets.only(left: 44, top: 4, bottom: 8),
      child: Container(
        key: Key('km360_action_${a.service}'),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: _line),
          boxShadow: _shadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    gradient: _brand,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(icon, color: Colors.white, size: 20),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    label('svc_', a.service),
                    style: const TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.2,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
            if (!open) ...[
              const SizedBox(height: 10),
              // Receipt-style rows: what KM 360 filled in, easy to check at a glance.
              for (final (i, d) in a.details.indexed) ...[
                if (i > 0) const Divider(height: 1, thickness: 1, color: _line),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        flex: 2,
                        child: Text(
                          label('d_', d.key),
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13,
                          ),
                        ),
                      ),
                      Expanded(
                        flex: 3,
                        child: Text(
                          label('v_', d.value),
                          textAlign: TextAlign.right,
                          style: const TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13.5,
                            color: AppColors.textPrimary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
            const SizedBox(height: 12),
            if (open)
              FilledButton.icon(
                key: const Key('km360_action_open'),
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  shape: pill,
                  minimumSize: const Size(0, 46),
                  textStyle: pillText,
                ),
                onPressed: a.route == null
                    ? null
                    : () => context.push(a.route!),
                icon: const Icon(Icons.open_in_new_rounded, size: 18),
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
                        shape: pill,
                        minimumSize: const Size(0, 46),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        textStyle: pillText,
                      ),
                      onPressed: () => notifier.confirmAction(a.id),
                      icon: const Icon(Icons.check_rounded, size: 18),
                      label: Text(aiText('btnConfirm', lang)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 2,
                    child: OutlinedButton(
                      key: const Key('km360_action_change'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.textPrimary,
                        side: const BorderSide(color: _line, width: 1.2),
                        shape: pill,
                        minimumSize: const Size(0, 46),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        textStyle: pillText,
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
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            padding: EdgeInsets.zero,
            // Fixed height, not a ratio: Telugu and Kannada lines are taller than English.
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              mainAxisExtent: 72,
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
            ),
            itemCount: shortcuts.length,
            itemBuilder: (context, index) {
              final item = shortcuts[index];
              final ask = item['ask'] as String?;
              final color = item['color'] as Color;
              // Each card shows the question it asks, so the farmer knows what to expect.
              final hint = ask ?? aiText('askDiseaseHint', lang);
              return Material(
                color: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(18),
                  side: const BorderSide(color: _line),
                ),
                child: InkWell(
                  borderRadius: BorderRadius.circular(18),
                  onTap: () => ask == null
                      ? _pickPhoto()
                      : ref.read(aiAssistantProvider.notifier).sendText(ask),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    child: Row(
                      children: [
                        Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            color: color.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(
                            item['icon'] as IconData,
                            color: color,
                            size: 21,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item['label'] as String,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Flexible(
                                child: Text(
                                  hint,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11.5,
                                    height: 1.3,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              ),
                            ],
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

  /// Typing: the camera, the text box with the mic inside it (back to speaking), and Send.
  Widget _composer(
    AppLanguage lang, {
    required bool isListening,
    required bool isProcessing,
  }) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          _roundButton(
            key: const Key('km360_photo'),
            tooltip: 'Leaf photo',
            icon: Icons.photo_camera_rounded,
            onPressed: isProcessing || isListening ? null : _pickPhoto,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              padding: const EdgeInsets.only(left: 14, right: 2),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(28),
                border: Border.all(
                  color: isListening
                      ? const Color(0xFFE53935).withValues(alpha: 0.5)
                      : _line,
                ),
                boxShadow: _shadow,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('km360_input'),
                      controller: _input,
                      focusNode: _inputFocus,
                      // Never switched off while KM 360 thinks: that would drop the keyboard.
                      minLines: 1,
                      maxLines: 4,
                      maxLength: 2000,
                      style: const TextStyle(fontSize: 15.5),
                      textInputAction: TextInputAction.send,
                      // Sending keeps the text box ready for the next answer ("weeding", "4 workers…").
                      onEditingComplete: _send,
                      decoration: InputDecoration(
                        hintText: aiText(
                          isListening ? 'statusListening' : 'typeHint',
                          lang,
                        ),
                        // One line, so the box stays slim on small phones.
                        hintMaxLines: 1,
                        hintStyle: TextStyle(
                          color: isListening
                              ? const Color(0xFFE53935)
                              : AppColors.textSecondary,
                        ),
                        counterText: '',
                        isDense: true,
                        border: InputBorder.none,
                        contentPadding: const EdgeInsets.symmetric(
                          vertical: 15,
                        ),
                      ),
                    ),
                  ),
                  _pillMic(
                    isListening: isListening,
                    isProcessing: isProcessing,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 8),
          _roundButton(
            key: const Key('km360_send'),
            tooltip: 'Send',
            icon: Icons.send_rounded,
            onPressed: isProcessing ? null : _send,
          ),
        ],
      ),
    );
  }

  /// Speaking (the default): the camera on the left, the big mic in the middle, the keyboard on the
  /// right. While KM 360 listens, voice waves ring the mic and the farmer's words show in the chat.
  Widget _voiceDock(
    AppLanguage lang, {
    required bool isListening,
    required bool isProcessing,
  }) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          _roundButton(
            key: const Key('km360_photo'),
            tooltip: aiText('lblPhoto', lang),
            icon: Icons.photo_camera_rounded,
            size: 50,
            onPressed: isProcessing || isListening ? null : _pickPhoto,
          ),
          const SizedBox(width: 30),
          _bigMic(isListening: isListening, isProcessing: isProcessing),
          const SizedBox(width: 30),
          _roundButton(
            key: const Key('km360_keyboard'),
            tooltip: aiText('lblType', lang),
            icon: Icons.keyboard_rounded,
            size: 50,
            onPressed: isListening ? null : _openKeyboard,
          ),
        ],
      ),
    );
  }

  /// The farmer's words while they talk, as their own bubble, until it is sent.
  Widget _liveBubble(String words) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        key: const Key('km360_heard'),
        margin: const EdgeInsets.symmetric(vertical: 6),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.78,
        ),
        padding: const EdgeInsets.fromLTRB(14, 10, 12, 10),
        decoration: BoxDecoration(
          color: _mine.withValues(alpha: 0.6),
          border: Border.all(color: _mineLine),
          borderRadius: const BorderRadius.only(
            topLeft: Radius.circular(20),
            topRight: Radius.circular(20),
            bottomLeft: Radius.circular(20),
            bottomRight: Radius.circular(6),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(top: 3, right: 8),
              child: Icon(
                Icons.mic_rounded,
                size: 17,
                color: Color(0xFFE53935),
              ),
            ),
            Flexible(
              child: Text(
                words,
                style: const TextStyle(
                  fontSize: 15.5,
                  height: 1.45,
                  color: AppColors.textPrimary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// The big mic in the middle; red with a stop sign, ringed by voice waves, while KM 360 listens.
  Widget _bigMic({required bool isListening, required bool isProcessing}) {
    const red = Color(0xFFE53935);
    final on = !isProcessing || _canAskAgain;
    return SizedBox(
      width: 84,
      height: 84,
      child: Stack(
        alignment: Alignment.center,
        clipBehavior: Clip.none,
        children: [
          // Voice waves all around the mic, as loud as the farmer.
          if (isListening)
            Positioned.fill(
              child: _VoiceWaves(
                key: const Key('km360_waves'),
                level: ref.read(aiAssistantProvider.notifier).voiceLevel,
                inner: 37,
              ),
            ),
          AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            width: 66,
            height: 66,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: on && !isListening ? _brand : null,
              color: isListening
                  ? red
                  : on
                  ? null
                  : const Color(0xFFC9D3CB),
              boxShadow: on
                  ? [
                      BoxShadow(
                        color: (isListening ? red : _emerald).withValues(
                          alpha: 0.35,
                        ),
                        blurRadius: 18,
                        offset: const Offset(0, 6),
                      ),
                    ]
                  : null,
            ),
            child: IconButton(
              key: const Key('km360_voice'),
              tooltip: isListening ? 'Stop' : 'Speak',
              onPressed: on ? () => _toggleMic(isListening) : null,
              icon: Icon(
                isListening ? Icons.stop_rounded : Icons.mic_rounded,
                size: 32,
                color: on ? Colors.white : Colors.white70,
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// A green round button; grey while it cannot be used.
  Widget _roundButton({
    required Key key,
    required String tooltip,
    required IconData icon,
    required VoidCallback? onPressed,
    double size = 48,
  }) {
    final on = onPressed != null;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: on ? _brand : null,
        color: on ? null : const Color(0xFFC9D3CB),
        boxShadow: on
            ? [
                BoxShadow(
                  color: _emerald.withValues(alpha: 0.3),
                  blurRadius: 12,
                  offset: const Offset(0, 4),
                ),
              ]
            : null,
      ),
      child: IconButton(
        key: key,
        tooltip: tooltip,
        onPressed: onPressed,
        icon: Icon(icon, size: 24, color: on ? Colors.white : Colors.white70),
      ),
    );
  }

  /// The mic inside the text box: tap to speak, tap again to send what was said.
  Widget _pillMic({required bool isListening, required bool isProcessing}) {
    const red = Color(0xFFE53935);
    return SizedBox(
      width: 46,
      height: 46,
      child: AnimatedBuilder(
        animation: _pulse,
        builder: (_, child) {
          final p = _pulse.value;
          return Stack(
            alignment: Alignment.center,
            children: [
              // A ripple while KM 360 is listening.
              if (isListening)
                Container(
                  width: 34 + 14 * p,
                  height: 34 + 14 * p,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: red.withValues(alpha: 0.22 * (1 - p)),
                  ),
                ),
              child!,
            ],
          );
        },
        child: IconButton(
          key: const Key('km360_voice'),
          tooltip: isListening ? 'Stop' : 'Speak',
          color: isListening ? red : AppColors.primary,
          onPressed: isProcessing && !_canAskAgain
              ? null
              : () => _toggleMic(isListening),
          icon: Icon(
            isListening ? Icons.stop_rounded : Icons.mic_rounded,
            size: 26,
          ),
        ),
      ),
    );
  }

  /// Under KM 360's name, like "typing…" in a chat app: what KM 360 is doing right now.
  Widget _buildStateIndicator(AIAssistantState state, AppLanguage lang) {
    var key = 'kmSubtitle';
    var color = AppColors.textSecondary;
    IconData? icon;

    if (!ref.read(km360OnlineProvider)) {
      key = 'statusOffline';
      color = const Color(0xFF8A8A8A);
      icon = Icons.wifi_off_rounded;
    } else if (state == AIAssistantState.interrupted) {
      key = 'statusStopped';
      icon = Icons.pause_circle_outline_rounded;
    } else if (state == AIAssistantState.listening) {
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

    return AnimatedSwitcher(
      key: const Key('km360_status'),
      duration: const Duration(milliseconds: 200),
      child: Row(
        key: ValueKey(key),
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 13, color: color),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              aiText(key, lang),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12,
                fontWeight: icon == null ? FontWeight.w400 : FontWeight.w600,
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
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: _emerald.withValues(alpha: 0.8),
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

/// Live voice waves around the mic: short bars all round it, longer the louder the farmer speaks,
/// moving round as new sound comes in.
class _VoiceWaves extends StatefulWidget {
  const _VoiceWaves({super.key, required this.level, required this.inner});

  /// 0 (quiet) to 1 (loud), from the recorder or the phone's speech recognition.
  final ValueListenable<double> level;

  /// Where the bars start, from the middle of the mic.
  final double inner;

  @override
  State<_VoiceWaves> createState() => _VoiceWavesState();
}

class _VoiceWavesState extends State<_VoiceWaves>
    with SingleTickerProviderStateMixin {
  static const _count = 36;
  final _bars = List<double>.filled(_count, 0, growable: true);
  final _random = math.Random();
  late final Ticker _ticker = createTicker(_tick);
  Duration _last = Duration.zero;
  double _smooth = 0;

  @override
  void initState() {
    super.initState();
    _ticker.start();
  }

  void _tick(Duration elapsed) {
    // A new bar about 14 times a second: smooth to the eye, light on an old phone.
    if (elapsed - _last < const Duration(milliseconds: 70)) return;
    _last = elapsed;
    final now = widget.level.value;
    _smooth = now > _smooth ? now : _smooth * 0.6 + now * 0.4;
    setState(() {
      _bars.removeAt(0);
      _bars.add(_smooth * (0.55 + 0.45 * _random.nextDouble()));
    });
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      CustomPaint(painter: _WavesPainter(List.of(_bars), inner: widget.inner));
}

class _WavesPainter extends CustomPainter {
  _WavesPainter(this.bars, {required this.inner});
  final List<double> bars;
  final double inner;

  @override
  void paint(Canvas canvas, Size size) {
    final centre = size.center(Offset.zero);
    final paint = Paint()
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 3.2;
    for (var i = 0; i < bars.length; i++) {
      final angle = -math.pi / 2 + 2 * math.pi * i / bars.length;
      final dir = Offset(math.cos(angle), math.sin(angle));
      // A short tick when quiet, up to 16 points when loud.
      final length = 2 + bars[i] * 14;
      paint.color = const Color(
        0xFFE53935,
      ).withValues(alpha: 0.35 + 0.6 * bars[i].clamp(0.0, 1.0));
      canvas.drawLine(
        centre + dir * inner,
        centre + dir * (inner + length),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_WavesPainter old) => true;
}

/// A mic and a small sound wave on a message the farmer spoke.
class _VoiceTag extends StatelessWidget {
  const _VoiceTag();

  static const _bars = [
    6,
    10,
    15,
    9,
    17,
    12,
    7,
    13,
    19,
    11,
    8,
    16,
    10,
    6,
    13,
    17,
    9,
    7,
    14,
    10,
    6,
    9,
  ];

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 28,
          height: 28,
          decoration: const BoxDecoration(
            shape: BoxShape.circle,
            color: AppColors.primary,
          ),
          child: const Icon(
            Icons.mic_none_rounded,
            size: 17,
            color: Colors.white,
          ),
        ),
        const SizedBox(width: 8),
        for (final h in _bars)
          Container(
            width: 3,
            height: h.toDouble(),
            margin: const EdgeInsets.symmetric(horizontal: 1.2),
            decoration: BoxDecoration(
              color: AppColors.primary.withValues(alpha: 0.75),
              borderRadius: BorderRadius.circular(2),
            ),
          ),
      ],
    );
  }
}

/// A soft mint sky over gentle green fields, behind the conversation.
class _FieldBackdrop extends StatelessWidget {
  const _FieldBackdrop();

  @override
  Widget build(BuildContext context) =>
      const RepaintBoundary(child: CustomPaint(painter: _FieldPainter()));
}

class _FieldPainter extends CustomPainter {
  const _FieldPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.drawRect(
      rect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFF5FAF5), Color(0xFFE8F3E9)],
        ).createShader(rect),
    );
    void hill(double top, double height, Color color, double phase) {
      final path = Path()..moveTo(0, size.height * top);
      for (var x = 0.0; x <= size.width + 8; x += 8) {
        path.lineTo(
          x,
          size.height * top -
              height * math.sin(x / size.width * math.pi * 1.6 + phase),
        );
      }
      path
        ..lineTo(size.width, size.height)
        ..lineTo(0, size.height)
        ..close();
      canvas.drawPath(path, Paint()..color = color);
    }

    hill(0.60, 26, const Color(0x0D2E7D32), 0.3);
    hill(0.73, 20, const Color(0x122E7D32), 2.1);
    hill(0.86, 16, const Color(0x182E7D32), 4.0);
  }

  @override
  bool shouldRepaint(_FieldPainter oldDelegate) => false;
}
