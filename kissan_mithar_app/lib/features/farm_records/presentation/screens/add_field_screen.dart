import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/constants/app_colors.dart';
import '../../domain/farm_record_models.dart';
import '../../providers/farm_records_provider.dart';
import '../farm_records_strings.dart';
import '../widgets/fr_widgets.dart';

/// Picture-by-picture wizard to register a field: crop → season → acres.
///
/// With [existingFieldId] it starts a new season on that field instead
/// (crop → season only).
class AddFieldScreen extends ConsumerStatefulWidget {
  final String? existingFieldId;
  const AddFieldScreen({super.key, this.existingFieldId});

  @override
  ConsumerState<AddFieldScreen> createState() => _AddFieldScreenState();
}

enum _Step { crop, season, size }

class _AddFieldScreenState extends ConsumerState<AddFieldScreen> {
  _Step _step = _Step.crop;
  String? _cropId;
  Season? _season;
  double _acres = 1;
  double _trees = 0;
  double _plantingYear = DateTime.now().year.toDouble();
  bool _saving = false;

  bool get _isNewSeason => widget.existingFieldId != null;
  bool get _isOrchard => _season == Season.orchard;

  @override
  void initState() {
    super.initState();
    _season = seasonForDate(DateTime.now());
    WidgetsBinding.instance.addPostFrameCallback((_) => _speakQuestion());
  }

  String _question(FrText t) {
    switch (_step) {
      case _Step.crop:
        return t('qWhichCrop');
      case _Step.season:
        return t('qWhichSeason');
      case _Step.size:
        return t('qHowManyAcres');
    }
  }

  void _speakQuestion() {
    if (!mounted) return;
    frSpeak(ref, _question(ref.read(frTextProvider)));
  }

  void _goTo(_Step s) {
    setState(() => _step = s);
    Future.delayed(const Duration(milliseconds: 900), _speakQuestion);
  }

  void _onCrop(String id) {
    setState(() {
      _cropId = id;
      if (cropById(id).isOrchard) _season = Season.orchard;
    });
    if (cropById(id).isOrchard) {
      if (_isNewSeason) {
        _save();
      } else {
        _goTo(_Step.size);
      }
    } else {
      _goTo(_Step.season);
    }
  }

  void _onSeason(Season s) {
    setState(() => _season = s);
    if (_isNewSeason) {
      _save();
    } else {
      _goTo(_Step.size);
    }
  }

  Future<void> _save() async {
    if (_saving || _cropId == null || _season == null) return;
    setState(() => _saving = true);
    final notifier = ref.read(farmRecordsProvider.notifier);
    final t = ref.read(frTextProvider);
    String fieldId;
    if (_isNewSeason) {
      await notifier.startNewSeason(
        fieldId: widget.existingFieldId!,
        cropId: _cropId!,
        season: _season!,
      );
      fieldId = widget.existingFieldId!;
    } else {
      final f = await notifier.addField(
        cropId: _cropId!,
        season: _season!,
        acres: _acres,
        treeCount: _isOrchard && _trees > 0 ? _trees.round() : null,
        plantingYear: _isOrchard ? _plantingYear.round() : null,
      );
      fieldId = f.id;
    }
    frSpeak(ref, t('saySaved'));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(t('saved'), style: const TextStyle(fontSize: 18)),
        backgroundColor: AppColors.primaryGreen,
      ),
    );
    context.pushReplacement('/farm-records/field/$fieldId');
  }

  @override
  Widget build(BuildContext context) {
    final t = ref.watch(frTextProvider);
    final steps = _isNewSeason ? 2 : 3;
    final idx = _step.index + 1;

    Widget body;
    switch (_step) {
      case _Step.crop:
        body = PictureGrid<String>(
          choices: [
            for (final c in kCrops) PictureChoice(c.id, c.emoji, t.crop(c.id)),
          ],
          selected: _cropId,
          onSelected: _onCrop,
        );
        break;
      case _Step.season:
        body = PictureGrid<Season>(
          columns: 2,
          emojiSize: 52,
          choices: [
            for (final s in Season.values)
              PictureChoice(s, seasonEmoji(s), t.season(s)),
          ],
          selected: _season,
          onSelected: _onSeason,
        );
        break;
      case _Step.size:
        body = Column(
          children: [
            BigStepper(
              label: t('acres'),
              emoji: '📐',
              value: _acres,
              step: 0.5,
              min: 0.5,
              onChanged: (v) => setState(() => _acres = v),
            ),
            if (_isOrchard) ...[
              const SizedBox(height: 12),
              BigStepper(
                label: t('trees'),
                emoji: '🌳',
                value: _trees,
                step: 10,
                onChanged: (v) => setState(() => _trees = v),
              ),
              const SizedBox(height: 12),
              BigStepper(
                label: t('plantedYear'),
                emoji: '📅',
                value: _plantingYear,
                min: 1950,
                onChanged: (v) => setState(() {
                  _plantingYear = v > DateTime.now().year
                      ? DateTime.now().year.toDouble()
                      : v;
                }),
              ),
            ],
          ],
        );
        break;
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FrAppBar(title: _isNewSeason ? t('newSeason') : t('addField')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          _StepDots(current: idx, total: steps),
          if (_cropId != null && _step != _Step.crop)
            _Summary(
              cropId: _cropId!,
              season: _step == _Step.size ? _season : null,
              onTap: () => _goTo(_Step.crop),
            ),
          QuestionHeader(_question(t)),
          body,
        ],
      ),
      bottomNavigationBar: _step == _Step.size
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: BigActionButton(
                  key: const ValueKey('fr-field-save'),
                  label: t('save'),
                  icon: Icons.check_rounded,
                  onPressed: _saving ? null : _save,
                ),
              ),
            )
          : null,
    );
  }
}

class _StepDots extends StatelessWidget {
  final int current;
  final int total;
  const _StepDots({required this.current, required this.total});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 1; i <= total; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              margin: const EdgeInsets.symmetric(horizontal: 4),
              width: i == current ? 36 : 14,
              height: 14,
              decoration: BoxDecoration(
                color: i <= current ? AppColors.primaryGreen : AppColors.border,
                borderRadius: BorderRadius.circular(7),
              ),
            ),
        ],
      ),
    );
  }
}

class _Summary extends ConsumerWidget {
  final String cropId;
  final Season? season;
  final VoidCallback onTap;
  const _Summary({required this.cropId, required this.season, required this.onTap});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = ref.watch(frTextProvider);
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: const Color(0xFFE8F5E9),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Row(
          children: [
            Text(cropById(cropId).emoji, style: const TextStyle(fontSize: 32)),
            const SizedBox(width: 8),
            Text(t.crop(cropId),
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            if (season != null) ...[
              const SizedBox(width: 12),
              Text(seasonEmoji(season!), style: const TextStyle(fontSize: 26)),
              const SizedBox(width: 4),
              Text(t.season(season!),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ],
            const Spacer(),
            const Icon(Icons.edit_rounded, color: AppColors.primaryGreen),
          ],
        ),
      ),
    );
  }
}
