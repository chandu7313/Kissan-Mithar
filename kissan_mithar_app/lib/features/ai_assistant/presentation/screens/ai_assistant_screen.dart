import 'package:flutter/material.dart';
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

class _AIAssistantScreenState extends ConsumerState<AIAssistantScreen> {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  final ImagePicker _picker = ImagePicker();
  final FocusNode _inputFocus = FocusNode();

  /// Voice first: only the mic shows until the farmer taps the keyboard button.
  bool _typing = false;

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    _inputFocus.dispose();
    super.dispose();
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
    if (text.trim().isEmpty) return;
    _input.clear();
    ref.read(aiAssistantProvider.notifier).sendText(text);
  }

  Future<void> _pickPhoto() async {
    final talk = ref.read(aiAssistantProvider.notifier).talkLanguage;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_rounded),
              title: Text(aiText('camera', talk)),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_rounded),
              title: Text(aiText('gallery', talk)),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
          ],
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

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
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

    // Follow the conversation once it starts; the greeting screen stays at the top.
    ref.listen(aiAssistantProvider.select((s) => s.messages.length), (
      _,
      count,
    ) {
      if (count > 1) _scrollToEnd();
    });

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text(
          'KM 360',
          style: TextStyle(
            fontWeight: FontWeight.bold,
            color: AppColors.textPrimary,
          ),
        ),
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: AppColors.textPrimary),
          onPressed: () {
            ref.read(aiAssistantProvider.notifier).stopSpeaking();
            context.pop();
          },
        ),
      ),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                children: [
                  if (onlyGreeting) _buildStatusArea(aiState.state),
                  for (final m in aiState.messages) _bubble(m),
                  if (isProcessing) _thinkingBubble(),
                  if (onlyGreeting && !isProcessing) _buildShortcutsGrid(lang),
                ],
              ),
            ),

            // Input area: type, attach a leaf photo, or speak.
            Container(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(24),
                  topRight: Radius.circular(24),
                ),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withAlpha(10),
                    blurRadius: 20,
                    offset: const Offset(0, -5),
                  ),
                ],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _buildStateIndicator(aiState.state, lang),
                  const SizedBox(height: 10),
                  if (_typing)
                    Row(
                      children: [
                        IconButton(
                          key: const Key('km360_voice'),
                          tooltip: 'Speak',
                          onPressed: isProcessing
                              ? null
                              : () {
                                  _setTyping(false);
                                  ref
                                      .read(aiAssistantProvider.notifier)
                                      .startListening();
                                },
                          icon: const Icon(
                            Icons.mic_rounded,
                            color: AppColors.secondary,
                            size: 28,
                          ),
                        ),
                        IconButton(
                          key: const Key('km360_photo'),
                          tooltip: 'Leaf photo',
                          onPressed: isProcessing ? null : _pickPhoto,
                          icon: const Icon(
                            Icons.add_a_photo_rounded,
                            color: AppColors.primary,
                            size: 28,
                          ),
                        ),
                        Expanded(
                          child: TextField(
                            key: const Key('km360_input'),
                            controller: _input,
                            focusNode: _inputFocus,
                            enabled: !isProcessing,
                            minLines: 1,
                            maxLines: 4,
                            maxLength: 2000,
                            textInputAction: TextInputAction.send,
                            onSubmitted: (_) => _send(),
                            decoration: InputDecoration(
                              hintText: aiText('typeHint', lang),
                              counterText: '',
                              isDense: true,
                              filled: true,
                              fillColor: AppColors.background,
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 12,
                              ),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(24),
                                borderSide: BorderSide.none,
                              ),
                            ),
                          ),
                        ),
                        IconButton(
                          key: const Key('km360_send'),
                          tooltip: 'Send',
                          onPressed: isProcessing ? null : _send,
                          icon: const Icon(
                            Icons.send_rounded,
                            color: AppColors.primary,
                            size: 28,
                          ),
                        ),
                      ],
                    )
                  else
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Material(
                          color: AppColors.background,
                          shape: const CircleBorder(),
                          child: IconButton(
                            key: const Key('km360_keyboard'),
                            tooltip: 'Type',
                            iconSize: 28,
                            padding: const EdgeInsets.all(12),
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
                            icon: const Icon(
                              Icons.keyboard_rounded,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 28),
                        GestureDetector(
                          onTap: isProcessing
                              ? null
                              : () {
                                  final notifier = ref.read(
                                    aiAssistantProvider.notifier,
                                  );
                                  if (isListening) {
                                    notifier.stopListening();
                                  } else if (isSpeaking) {
                                    notifier.stopSpeaking();
                                  } else {
                                    notifier.startListening();
                                  }
                                },
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            width: 72,
                            height: 72,
                            decoration: BoxDecoration(
                              color: isListening
                                  ? Colors.redAccent
                                  : AppColors.secondary,
                              shape: BoxShape.circle,
                              boxShadow: [
                                BoxShadow(
                                  color:
                                      (isListening
                                              ? Colors.redAccent
                                              : AppColors.secondary)
                                          .withOpacity(0.4),
                                  blurRadius: isListening ? 30 : 15,
                                  spreadRadius: isListening ? 8 : 2,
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
                              size: 38,
                            ),
                          ),
                        ),
                        const SizedBox(width: 28),
                        Material(
                          color: AppColors.background,
                          shape: const CircleBorder(),
                          child: IconButton(
                            key: const Key('km360_photo'),
                            tooltip: 'Leaf photo',
                            iconSize: 28,
                            padding: const EdgeInsets.all(12),
                            onPressed: isProcessing || isListening
                                ? null
                                : _pickPhoto,
                            icon: const Icon(
                              Icons.add_a_photo_rounded,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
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
                      ((m.reference ?? '').isNotEmpty && m.reference!.length <= 20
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

    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        key: Key('km360_action_${a.service}'),
        margin: const EdgeInsets.symmetric(vertical: 5),
        padding: const EdgeInsets.all(14),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.of(context).size.width * 0.85,
        ),
        decoration: BoxDecoration(
          color: const Color(0xFFF1F8E9),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.primary.withValues(alpha: 0.35)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label('svc_', a.service),
              style: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            if (!open) ...[
              const SizedBox(height: 8),
              for (final d in a.details)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 110,
                        child: Text(
                          label('d_', d.key),
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                      Expanded(
                        child: Text(
                          label('v_', d.value),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 10),
            if (open)
              FilledButton.icon(
                key: const Key('km360_action_open'),
                onPressed: a.route == null ? null : () => context.push(a.route!),
                icon: const Icon(Icons.open_in_new_rounded),
                label: Text(aiText('btnOpen', lang)),
              )
            else if (canAnswer)
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  FilledButton.icon(
                    key: const Key('km360_action_confirm'),
                    onPressed: () => notifier.confirmAction(a.id),
                    icon: const Icon(Icons.check_rounded),
                    label: Text(aiText('btnConfirm', lang)),
                  ),
                  OutlinedButton(
                    key: const Key('km360_action_change'),
                    onPressed: () => notifier.cancelAction(a.id),
                    child: Text(aiText('btnChange', lang)),
                  ),
                ],
              ),
            if (!open) ...[const SizedBox(height: 6), statusLine()],
          ],
        ),
      ),
    );
  }

  Widget _bubble(AIMessage m) {
    if (m.action != null) return _actionCard(m);
    final user = m.isUser;
    final bg = user
        ? AppColors.primary
        : m.isNotice
        ? const Color(0xFFFFF3E0)
        : Colors.white;
    final fg = user ? Colors.white : AppColors.textPrimary;
    return Align(
      alignment: user ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 5),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.of(context).size.width * 0.8,
        ),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(user ? 16 : 4),
            bottomRight: Radius.circular(user ? 4 : 16),
          ),
          border: user ? null : Border.all(color: const Color(0xFFE9E8E1)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (m.hasPhoto)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Icon(Icons.photo_rounded, color: fg, size: 22),
              ),
            SelectableText(
              m.text,
              style: TextStyle(fontSize: 15, height: 1.35, color: fg),
            ),
          ],
        ),
      ),
    );
  }

  Widget _thinkingBubble() {
    return const Align(
      alignment: Alignment.centerLeft,
      child: Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: SizedBox(
          width: 24,
          height: 24,
          child: CircularProgressIndicator(strokeWidth: 2.5),
        ),
      ),
    );
  }

  Widget _buildStatusArea(AIAssistantState state) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: state == AIAssistantState.aiSpeaking
                  ? const Color(0xFFE3F2FD)
                  : Colors.white,
              shape: BoxShape.circle,
              border: Border.all(
                color: state == AIAssistantState.aiSpeaking
                    ? const Color(0xFFBBDEFB)
                    : Colors.grey.shade200,
                width: 3,
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withAlpha(15),
                  blurRadius: 10,
                  offset: const Offset(0, 4),
                ),
              ],
            ),
            child: ClipOval(
              child: Image.asset(
                'assets/images/ai-bot.png',
                width: 88,
                height: 88,
                fit: BoxFit.cover,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStateIndicator(AIAssistantState state, AppLanguage lang) {
    String key = 'statusIdle';
    Color color = AppColors.textSecondary;

    if (state == AIAssistantState.listening) {
      key = 'statusListening';
      color = Colors.redAccent;
    } else if (state == AIAssistantState.understanding) {
      key = 'statusUnderstanding';
      color = Colors.orange;
    } else if (state == AIAssistantState.aiSpeaking) {
      key = 'statusSpeaking';
      color = AppColors.secondary;
    } else if (state == AIAssistantState.processing) {
      key = 'statusThinking';
      color = Colors.orange;
    }

    return Text(
      aiText(key, lang),
      key: const Key('km360_status'),
      textAlign: TextAlign.center,
      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: color),
    );
  }

  /// Each tile asks a KM 360 model directly; the Disease tile opens the camera for a leaf photo.
  Widget _buildShortcutsGrid(AppLanguage lang) {
    // Questions are asked in the farmer's language, so KM 360 answers in it too.
    final shortcuts = <Map<String, Object?>>[
      {
        'icon': Icons.grass,
        'label': aiText('tileCrop', lang),
        'color': AppColors.primaryGreen,
        'ask': aiText('askCrop', lang),
      },
      {
        'icon': Icons.bug_report,
        'label': aiText('tileDisease', lang),
        'color': Colors.redAccent,
        'ask': null,
      },
      {
        'icon': Icons.science,
        'label': aiText('tileFertilizer', lang),
        'color': Colors.blue,
        'ask': aiText('askFertilizer', lang),
      },
      {
        'icon': Icons.terrain,
        'label': aiText('tileSoil', lang),
        'color': Colors.brown,
        'ask': aiText('askSoil', lang),
      },
      {
        'icon': Icons.water_drop,
        'label': aiText('tileWater', lang),
        'color': Colors.lightBlue,
        'ask': aiText('askWater', lang),
      },
      {
        'icon': Icons.bar_chart,
        'label': aiText('tileYield', lang),
        'color': AppColors.tertiary,
        'ask': aiText('askYield', lang),
      },
      {
        'icon': Icons.wb_sunny,
        'label': aiText('tileWeather', lang),
        'color': Colors.orange,
        'ask': aiText('askWeather', lang),
      },
      {
        'icon': Icons.storefront,
        'label': aiText('tileMandi', lang),
        'color': AppColors.accentSunGold,
        'ask': aiText('askMandi', lang),
      },
    ];

    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.only(top: 16),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 4,
        childAspectRatio: 0.8,
        crossAxisSpacing: 12,
        mainAxisSpacing: 16,
      ),
      itemCount: shortcuts.length,
      itemBuilder: (context, index) {
        final item = shortcuts[index];
        final ask = item['ask'] as String?;
        return InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => ask == null
              ? _pickPhoto()
              : ref.read(aiAssistantProvider.notifier).sendText(ask),
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: (item['color'] as Color).withOpacity(0.1),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  item['icon'] as IconData,
                  color: item['color'] as Color,
                  size: 28,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                item['label'] as String,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textPrimary,
                ),
                textAlign: TextAlign.center,
                maxLines: 1,
              ),
            ],
          ),
        );
      },
    );
  }
}
