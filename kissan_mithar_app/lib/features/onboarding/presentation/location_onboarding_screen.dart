import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/constants/app_colors.dart';
import '../../../core/localization/app_language.dart';
import '../../../core/voice/voice_bar.dart';
import '../../../core/voice/voice_guide.dart';
import '../../../shared/widgets/farmer_app_bar.dart';
import '../../../shared/widgets/large_button.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/location_api.dart';
import 'location_step_controller.dart';
import 'location_strings.dart';

/// The farmer's village: first-run step after the name ([onboarding]), or Profile → Change my village.
class LocationOnboardingScreen extends ConsumerStatefulWidget {
  const LocationOnboardingScreen({super.key, this.onboarding = true});
  final bool onboarding;

  @override
  ConsumerState<LocationOnboardingScreen> createState() => _LocationOnboardingScreenState();
}

class _LocationOnboardingScreenState extends ConsumerState<LocationOnboardingScreen> {
  late final LocationStepController _step;
  final _typedVillage = TextEditingController();
  final _typedDistrict = TextEditingController();
  final _search = TextEditingController();

  String get _lang => _step.lang;
  String t(String key) => locText(key, _lang);

  @override
  void initState() {
    super.initState();
    final auth = ref.read(authProvider.notifier);
    _step = LocationStepController(
      lang: ref.read(languageNotifierProvider).code,
      onboarding: widget.onboarding,
      guide: ref.read(voiceGuideProvider),
      api: ref.read(locationApiProvider),
      device: ref.read(deviceLocationProvider),
      onSaved: (next) => widget.onboarding ? auth.locationConfirmed(next) : auth.refreshProfile(),
    )..addListener(_changed);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _step.start();
    });
  }

  void _changed() {
    if (!mounted) return;
    if (_step.phase == LocPhase.done) {
      if (widget.onboarding) {
        context.go('/notification-permission');
      } else {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('saved'))));
        context.pop(true);
      }
      return;
    }
    setState(() {});
  }

  @override
  void dispose() {
    _step.removeListener(_changed);
    _step.dispose();
    _typedVillage.dispose();
    _typedDistrict.dispose();
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final step = _step;
    final Widget body;
    switch (step.phase) {
      case LocPhase.intro:
        body = _introView();
      case LocPhase.detecting:
        body = _busy(t('detecting'));
      case LocPhase.confirm:
        body = _confirmView();
      case LocPhase.pickDistrict:
        body = _listView(t('pickDistrict'), step.districts, step.chooseDistrict,
            extra: _linkButton('districtNotListed', Icons.edit_location_alt_rounded, step.districtNotListed));
      case LocPhase.pickMandal:
        body = _listView(t('pickMandal'), step.mandals, step.chooseMandal, subtitle: step.district?.name);
      case LocPhase.pickVillage:
        body = _listView(t('pickVillage'), step.villages, step.chooseVillage,
            subtitle: [step.mandal?.name, step.district?.name].whereType<String>().join(', '),
            extra: _linkButton('villageNotListed', Icons.edit_rounded, step.villageNotListed));
      case LocPhase.typeVillage:
        body = _typeVillageView();
      case LocPhase.typeDistrict:
        body = _typeDistrictView();
      case LocPhase.saving:
      case LocPhase.done:
        body = _busy(t('saving'));
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: widget.onboarding
          ? const FarmerAppBar(showTractorIcon: true, showBrandTitle: true, showLanguagePill: false)
          : AppBar(title: Text(t('changeLocation'))),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  VoiceBar(text: t('why'), onReplay: step.replay),
                  const SizedBox(height: 20),
                  if (_problemText() case final p?) _problemBox(p),
                  body,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  String? _problemText() => switch (_step.problem) {
        LocProblem.gpsOff => t('gpsOff'),
        LocProblem.gpsDenied || LocProblem.gpsBlocked => t('gpsDenied'),
        LocProblem.gpsTimeout => t('gpsTimeout'),
        LocProblem.offline => t('offline'),
        LocProblem.failed => t('failed'),
        LocProblem.saveFailed => t('saveFailed'),
        null => null,
      };

  Widget _problemBox(String text) => Container(
        key: const ValueKey('location-problem'),
        margin: const EdgeInsets.only(bottom: 18),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: const Color(0xFFFFF3E0), borderRadius: BorderRadius.circular(14)),
        child: Row(children: [
          const Icon(Icons.info_outline_rounded, color: Color(0xFFE65100), size: 28),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, height: 1.35))),
        ]),
      );

  Widget _title(String text) => Text(
        text,
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.textPrimary, height: 1.25),
      );

  Widget _busy(String text) => Column(children: [
        const SizedBox(height: 40),
        const SizedBox(width: 56, height: 56, child: CircularProgressIndicator(strokeWidth: 5)),
        const SizedBox(height: 24),
        Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
      ]);

  Widget _introView() {
    final step = _step;
    final settings = step.problem == LocProblem.gpsOff || step.problem == LocProblem.gpsBlocked;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Icon(Icons.location_on_rounded, size: 110, color: AppColors.primaryGreen),
      const SizedBox(height: 12),
      _title(t('title')),
      const SizedBox(height: 26),
      LargeButton(
        key: const ValueKey('location-find'),
        label: step.problem == null ? t('find') : t('tryAgain'),
        leadingIcon: const Icon(Icons.my_location_rounded, color: Colors.white, size: 26),
        onPressed: step.find,
      ),
      if (settings) ...[
        const SizedBox(height: 12),
        LargeButton(
          label: t('openSettings'),
          isOutlined: true,
          leadingIcon: Icons.settings_rounded,
          onPressed: () => ref.read(deviceLocationProvider).openSettings(app: step.problem == LocProblem.gpsBlocked),
        ),
      ],
      const SizedBox(height: 12),
      LargeButton(
        key: const ValueKey('location-from-list'),
        label: t('fromList'),
        isOutlined: true,
        leadingIcon: Icons.list_alt_rounded,
        onPressed: step.change,
      ),
    ]);
  }

  Widget _row(String label, String? value) => value == null || value.isEmpty
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 110, child: Text(label, style: const TextStyle(fontSize: 17, color: AppColors.textSecondary))),
            Expanded(child: Text(value, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800))),
          ]),
        );

  Widget _confirmView() {
    final r = _step.result!;
    final outside = r.status == LocateStatus.outside;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _title(outside ? t('isThisPlace') : t('isThisVillage')),
      const SizedBox(height: 18),
      Container(
        key: const ValueKey('location-found'),
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.primaryGreen, width: 2),
        ),
        child: Column(children: [
          _row(t('village'), r.village?.name),
          _row(t('mandal'), r.mandal?.name),
          _row(t('district'), r.district?.name),
          _row(t('state'), r.state),
        ]),
      ),
      if (r.lowAccuracy) ...[const SizedBox(height: 12), _problemBox(t('weakGps'))],
      if (outside) ...[const SizedBox(height: 12), _problemBox(t('outside'))],
      const SizedBox(height: 22),
      LargeButton(
        key: const ValueKey('location-yes'),
        label: t('yes'),
        leadingIcon: const Icon(Icons.check_rounded, color: Colors.white, size: 28),
        onPressed: _step.confirmYes,
      ),
      const SizedBox(height: 12),
      LargeButton(
        key: const ValueKey('location-change'),
        label: t('change'),
        isOutlined: true,
        leadingIcon: Icons.edit_location_alt_rounded,
        onPressed: _step.change,
      ),
    ]);
  }

  Widget _linkButton(String key, IconData icon, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(top: 8),
        child: TextButton.icon(
          key: ValueKey('location-$key'),
          onPressed: onTap,
          icon: Icon(icon, size: 24),
          label: Text(t(key), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        ),
      );

  Widget _backButton() => Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: () {
            _search.clear();
            _step.back();
          },
          icon: const Icon(Icons.arrow_back_rounded),
          label: Text(t('back'), style: const TextStyle(fontSize: 17)),
        ),
      );

  Widget _listView(String title, List<Place> items, Future<void> Function(Place) onPick, {String? subtitle, Widget? extra}) {
    final step = _step;
    final query = _search.text.trim().toLowerCase();
    final shown = query.isEmpty ? items : items.where((p) => p.name.toLowerCase().contains(query)).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _backButton(),
      _title(title),
      if (subtitle != null && subtitle.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text(subtitle, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, color: AppColors.textSecondary)),
        ),
      const SizedBox(height: 14),
      if (items.length > 12)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: TextField(
            controller: _search,
            onChanged: (_) => setState(() {}),
            style: const TextStyle(fontSize: 18),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search_rounded),
              hintText: t('search'),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
      if (step.loadingList)
        const Padding(padding: EdgeInsets.all(30), child: Center(child: CircularProgressIndicator()))
      else if (step.problem != null && items.isEmpty)
        LargeButton(label: t('tryAgain'), onPressed: step.phase == LocPhase.pickDistrict ? step.change : step.back)
      else
        for (final p in shown)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Material(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              child: InkWell(
                key: ValueKey('place-${p.id}'),
                borderRadius: BorderRadius.circular(16),
                onTap: () {
                  _search.clear();
                  onPick(p);
                },
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
                  decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.borderSubtle, width: 1.2)),
                  child: Row(children: [
                    const Icon(Icons.place_rounded, color: AppColors.primaryGreen, size: 26),
                    const SizedBox(width: 12),
                    Expanded(child: Text(p.name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700))),
                    const Icon(Icons.chevron_right_rounded, size: 28),
                  ]),
                ),
              ),
            ),
          ),
      ?extra,
    ]);
  }

  Widget _typeField(TextEditingController c, String hint, {Key? key}) => TextField(
        key: key,
        controller: c,
        onChanged: (_) => setState(() {}),
        style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
        textCapitalization: TextCapitalization.words,
        decoration: InputDecoration(hintText: hint, border: OutlineInputBorder(borderRadius: BorderRadius.circular(14))),
      );

  Widget _typeVillageView() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _backButton(),
        _title(t('writeVillage')),
        const SizedBox(height: 18),
        _typeField(_typedVillage, t('village'), key: const ValueKey('location-type-village')),
        const SizedBox(height: 18),
        LargeButton(
          key: const ValueKey('location-save-typed'),
          label: t('save'),
          onPressed: _typedVillage.text.trim().length < 2 ? null : () => _step.saveTypedVillage(_typedVillage.text),
        ),
      ]);

  Widget _typeDistrictView() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _backButton(),
        _title(t('writeDistrict')),
        const SizedBox(height: 18),
        _typeField(_typedDistrict, t('district')),
        const SizedBox(height: 12),
        _typeField(_typedVillage, t('village')),
        const SizedBox(height: 12),
        _problemBox(t('outside')),
        LargeButton(
          label: t('save'),
          onPressed: _typedDistrict.text.trim().length < 2 ? null : () => _step.saveTypedDistrict(_typedDistrict.text, _typedVillage.text),
        ),
      ]);
}
