import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../core/services/step_voice_guide_service.dart';
import '../../../../shared/widgets/privacy_disclosure_dialog.dart';
import '../../domain/farm_record_models.dart';
import '../../domain/voice_record_parser.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';
import '../widgets/record_tile.dart';

enum _VoiceStage { idle, listening, understood, notUnderstood }

/// Speak and Record:
/// 1. tap mic  2. app asks "what to record?"  3. farmer speaks
/// 4. speech → structured record  5. app reads it back
/// 6. farmer confirms or changes  7. saved.
class VoiceRecordScreen extends ConsumerStatefulWidget {
  const VoiceRecordScreen({super.key});

  @override
  ConsumerState<VoiceRecordScreen> createState() => _VoiceRecordScreenState();
}

class _VoiceRecordScreenState extends ConsumerState<VoiceRecordScreen>
    with SingleTickerProviderStateMixin {
  final SpeechToText _speech = SpeechToText();
  bool? _speechAvailable;
  _VoiceStage _stage = _VoiceStage.idle;
  String _heard = '';
  FarmRecord? _draft;
  bool _showTyping = false;
  final _typed = TextEditingController();
  late final AnimationController _pulse;

  @override
  void initState() {
    super.initState();
    _pulse = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    )..repeat(reverse: true);
  }

  Future<bool> _ensureSpeechInitialized() async {
    if (_speechAvailable == true) return true;
    bool ok = false;
    try {
      ok = await _speech.initialize(
        onStatus: (s) {
          if ((s == 'done' || s == 'notListening') &&
              _stage == _VoiceStage.listening) {
            _finish();
          }
        },
        onError: (_) {
          if (_stage == _VoiceStage.listening) _finish();
        },
      );
    } catch (_) {
      ok = false;
    }
    if (mounted) setState(() => _speechAvailable = ok);
    return ok;
  }

  @override
  void dispose() {
    _pulse.dispose();
    _typed.dispose();
    _speech.cancel();
    super.dispose();
  }

  Future<void> _startListening() async {
    final langCode = ref.read(languageNotifierProvider).code;
    final allowed = await PrivacyDisclosureDialog.ensureMicrophoneConsent(
      context,
      langCode: langCode,
    );
    if (!allowed || !mounted) return;
    final ok = await _ensureSpeechInitialized();
    final t = ref.read(frTextProvider);
    if (!ok) {
      frSpeak(ref, t('voiceUnavailable'));
      setState(() => _showTyping = true);
      return;
    }
    setState(() {
      _stage = _VoiceStage.listening;
      _heard = '';
      _draft = null;
    });
    // Ask the question, then listen.
    frSpeak(ref, t('qWhatToRecord'));
    await Future.delayed(const Duration(milliseconds: 1700));
    if (!mounted || _stage != _VoiceStage.listening) return;
    await StepVoiceGuideService().stop();
    try {
      await _speech.listen(
        listenOptions: SpeechListenOptions(
          localeId: t.listenLocale,
          listenFor: const Duration(seconds: 30),
          pauseFor: const Duration(seconds: 4),
        ),
        onResult: (r) {
          if (!mounted) return;
          setState(() => _heard = r.recognizedWords);
          if (r.finalResult) _finish();
        },
      );
    } catch (_) {
      _finish();
    }
  }

  Future<void> _stopListening() async {
    await _speech.stop();
    _finish();
  }

  void _finish() {
    if (!mounted || _stage != _VoiceStage.listening) return;
    _understand(_heard);
  }

  /// Steps 3–5: words → record → read back.
  void _understand(String words) {
    final t = ref.read(frTextProvider);
    final book = ref.read(farmRecordsProvider).book;
    final parsed = parseFarmSpeech(words);
    if (!parsed.understood) {
      setState(() => _stage = _VoiceStage.notUnderstood);
      frSpeak(ref, t('didntUnderstand'));
      return;
    }
    final field = _matchField(book, parsed.cropId);
    final draft = FarmRecord(
      id: newId('rec'),
      kind: parsed.kind!,
      date: DateTime.now(),
      fieldId: field?.id,
      expenseCategory: parsed.expense,
      activityType: parsed.activity,
      problemType: parsed.problem,
      amount: parsed.amount,
      quantity: parsed.quantity,
      unit: parsed.unit,
      pricePerUnit: parsed.pricePerUnit,
      workers: parsed.workers,
      days: parsed.days,
      wagePerDay: parsed.wagePerDay,
      // Credit purchase → still owed. Sale with an advance → rest still due.
      paymentStatus: parsed.payLater ||
              (parsed.kind == RecordKind.sale && parsed.advance != null)
          ? PaymentStatus.pending
          : parsed.kind == RecordKind.sale
              ? PaymentStatus.paid
              : null,
      receivedAmount: parsed.advance,
      lumpSum: parsed.lumpSum,
      voiceText: words,
    );
    setState(() {
      _heard = words;
      _draft = draft;
      _stage = _VoiceStage.understood;
    });
    frSpeak(ref, '${describeRecord(draft, book, t)}. ${t('isThisRight')}');
  }

  /// The field growing the crop the farmer named, or the only field.
  FarmField? _matchField(FarmBook book, String? cropId) {
    if (cropId != null) {
      for (final f in book.fields) {
        if (f.currentSeason?.cropId == cropId) return f;
      }
    }
    return book.fields.length == 1 ? book.fields.first : null;
  }

  Future<void> _confirm() async {
    final d = _draft;
    if (d == null) return;
    final t = ref.read(frTextProvider);
    await ref.read(farmRecordsProvider.notifier).addRecord(d);
    frSpeak(ref, t('saySaved'));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(t('saved'), style: const TextStyle(fontSize: 18)),
        backgroundColor: AppColors.primaryGreen,
      ),
    );
    setState(() {
      _stage = _VoiceStage.idle;
      _draft = null;
      _heard = '';
      _typed.clear();
    });
  }

  Future<void> _edit() async {
    final d = _draft;
    if (d == null) return;
    final saved = await context.push<bool>(
      '/farm-records/add/${d.kind.name}',
      extra: d,
    );
    if (saved == true && mounted) {
      setState(() {
        _stage = _VoiceStage.idle;
        _draft = null;
        _heard = '';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = ref.watch(frTextProvider);
    final book = ref.watch(farmRecordsProvider).book;
    final listening = _stage == _VoiceStage.listening;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(title: t('speakRecord')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
        children: [
          Text(
            listening ? t('listening') : t('qWhatToRecord'),
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 24),
          Center(
            child: AnimatedBuilder(
              animation: _pulse,
              builder: (context, child) => Transform.scale(
                scale: listening ? 1 + _pulse.value * 0.08 : 1,
                child: child,
              ),
              child: GestureDetector(
                key: const ValueKey('fr-voice-mic'),
                onTap: listening ? _stopListening : _startListening,
                child: Container(
                  width: 170,
                  height: 170,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: listening ? const Color(0xFFC62828) : AppColors.primaryGreen,
                    boxShadow: [
                      BoxShadow(
                        color: (listening ? const Color(0xFFC62828) : AppColors.primaryGreen)
                            .withAlpha(90),
                        blurRadius: 30,
                        spreadRadius: 6,
                      ),
                    ],
                  ),
                  child: Icon(
                    listening ? Icons.stop_rounded : Icons.mic_rounded,
                    color: Colors.white,
                    size: 96,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 16),
          if (_stage == _VoiceStage.idle)
            Text(
              t('tapMic'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 18, color: AppColors.textSecondary),
            ),
          if (_heard.isNotEmpty && _stage != _VoiceStage.understood) ...[
            const SizedBox(height: 8),
            Text(
              '“$_heard”',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 20, fontStyle: FontStyle.italic),
            ),
          ],
          if (_stage == _VoiceStage.notUnderstood) ...[
            const SizedBox(height: 16),
            _Notice(emoji: '🤔', text: t('didntUnderstand')),
          ],
          if (_stage == _VoiceStage.understood && _draft != null) ...[
            const SizedBox(height: 8),
            _UnderstoodCard(draft: _draft!, book: book, heard: _heard),
            const SizedBox(height: 16),
            BigActionButton(
              key: const ValueKey('fr-voice-confirm'),
              label: t('yes'),
              icon: Icons.check_circle_rounded,
              onPressed: _confirm,
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _SecondaryButton(
                    icon: Icons.edit_rounded,
                    label: t('edit'),
                    onTap: _edit,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _SecondaryButton(
                    icon: Icons.mic_rounded,
                    label: t('tryAgain'),
                    onTap: _startListening,
                  ),
                ),
              ],
            ),
          ],
          if (_stage == _VoiceStage.idle || _stage == _VoiceStage.notUnderstood) ...[
            const SizedBox(height: 28),
            _Examples(t: t),
          ],
          if (_speechAvailable == false && !_showTyping) ...[
            const SizedBox(height: 16),
            _Notice(emoji: '🔇', text: t('voiceUnavailable')),
          ],
          const SizedBox(height: 12),
          Center(
            child: TextButton.icon(
              onPressed: () => setState(() => _showTyping = !_showTyping),
              icon: const Icon(Icons.keyboard_rounded),
              label: const Text('⌨️'),
            ),
          ),
          if (_showTyping)
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const ValueKey('fr-voice-typed'),
                    controller: _typed,
                    style: const TextStyle(fontSize: 18),
                    decoration: InputDecoration(
                      filled: true,
                      fillColor: Colors.white,
                      hintText: t('ex2'),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)),
                    ),
                    onSubmitted: _understand,
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  key: const ValueKey('fr-voice-typed-go'),
                  iconSize: 30,
                  onPressed: () => _understand(_typed.text),
                  icon: const Icon(Icons.arrow_forward_rounded),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _UnderstoodCard extends ConsumerWidget {
  final FarmRecord draft;
  final FarmBook book;
  final String heard;
  const _UnderstoodCard({required this.draft, required this.book, required this.heard});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    final field = book.fieldById(draft.fieldId);
    final money = draft.kind == RecordKind.sale ? draft.income : draft.spend;

    Widget row(String emoji, String text) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(
            children: [
              SizedBox(width: 44, child: Text(emoji, style: const TextStyle(fontSize: 28))),
              Expanded(
                child: Text(text,
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        );

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.primaryGreen, width: 2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('“$heard”',
                    style: const TextStyle(
                        fontSize: 15,
                        fontStyle: FontStyle.italic,
                        color: AppColors.textSecondary)),
              ),
              SpeakButton(text: '${describeRecord(draft, book, t)}. ${t('isThisRight')}'),
            ],
          ),
          const Divider(height: 20),
          row(kindEmoji(draft.kind), t.kind(draft.kind)),
          if (draft.expenseCategory != null || draft.activityType != null || draft.problemType != null)
            row(recordEmoji(draft), recordLabel(draft, t)),
          if (field != null)
            row(cropById(field.currentSeason?.cropId ?? 'other').emoji,
                '${t('field')} ${field.number.toString().padLeft(2, '0')} · ${t.crop(field.currentSeason?.cropId ?? 'other')}'),
          if (draft.quantity != null)
            row(unitEmoji(draft.unit ?? QuantityUnit.quintal),
                '${qty(draft.quantity!)} ${t.unit(draft.unit ?? QuantityUnit.quintal)}'),
          if (draft.pricePerUnit != null)
            row('🏷️', '${rupees(draft.pricePerUnit!)} / ${t.unit(draft.unit ?? QuantityUnit.quintal)}'),
          if (money > 0) row(draft.kind == RecordKind.sale ? '💰' : '💸', rupees(money)),
          if (draft.lumpSum) row('🤝', t('lumpSale')),
          if ((draft.receivedAmount ?? 0) > 0)
            row('✅', t('receivedSoFar', [rupees(draft.received)])),
          if (draft.due > 0) row('⏳', '${t('stillDue')}: ${rupees(draft.due)}'),
          if (draft.onCredit) row('📒', t('payLater')),
        ],
      ),
    );
  }
}

class _SecondaryButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  const _SecondaryButton({required this.icon, required this.label, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 58,
      child: OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.primaryGreen,
          side: const BorderSide(color: AppColors.primaryGreen, width: 1.5),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        ),
        onPressed: onTap,
        icon: Icon(icon, size: 26),
        label: Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  final String emoji;
  final String text;
  const _Notice({required this.emoji, required this.text});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF3E0),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Text(emoji, style: const TextStyle(fontSize: 30)),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 17))),
        ],
      ),
    );
  }
}

class _Examples extends ConsumerWidget {
  final FrText t;
  const _Examples({required this.t});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final examples = [
      ('🧪', t('ex1')),
      ('👩‍🌾', t('ex4')),
      ('👩‍🌾', t('ex2')),
      ('💰', t('ex3')),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('💬  ${t('exampleSay')}',
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        for (final (emoji, text) in examples)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Material(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => frSpeak(ref, text),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Text(emoji, style: const TextStyle(fontSize: 26)),
                      const SizedBox(width: 10),
                      Expanded(child: Text(text, style: const TextStyle(fontSize: 17))),
                      const Icon(Icons.volume_up_rounded, color: AppColors.primaryGreen),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
