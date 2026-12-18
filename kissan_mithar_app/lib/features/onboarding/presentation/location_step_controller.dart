import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../core/error/failures.dart';
import '../../../core/voice/voice_guide.dart';
import '../data/location_api.dart';

enum LocPhase { intro, detecting, confirm, pickDistrict, pickMandal, pickVillage, typeVillage, typeDistrict, saving, done }

enum LocProblem { gpsOff, gpsDenied, gpsBlocked, gpsTimeout, offline, failed, saveFailed }

/// The farmer's location: detected from the phone (with permission), confirmed by the farmer,
/// or chosen from the official lists. Never saved without the farmer saying yes.
class LocationStepController extends ChangeNotifier {
  LocationStepController({
    required this.lang,
    required this.onboarding,
    required VoiceGuide guide,
    required LocationApi api,
    required DeviceLocation device,
    required Future<void> Function(String? nextStep) onSaved,
  })  : _guide = guide,
        _api = api,
        _device = device,
        _onSaved = onSaved;

  final String lang;

  /// First-run step (true) or Profile → Change location (false).
  final bool onboarding;
  final VoiceGuide _guide;
  final LocationApi _api;
  final DeviceLocation _device;
  final Future<void> Function(String? nextStep) _onSaved;

  LocPhase phase = LocPhase.intro;
  LocProblem? problem;
  GpsFix? fix;
  LocateResult? result;
  List<Place> districts = const [];
  List<Place> mandals = const [];
  List<Place> villages = const [];
  Place? district;
  Place? mandal;
  bool loadingList = false;
  bool inCoverage = true;
  String? nextStep;
  bool _disposed = false;

  void _set(void Function() change) {
    if (_disposed) return;
    change();
    notifyListeners();
  }

  Future<void> _say(List<String> prompts) =>
      _guide.say([for (final p in prompts) VoiceLine.prompt(p, lang)], owner: this);

  Future<void> replay() => _guide.replay(owner: this);

  void start() => unawaited(_say(['location.why']));

  /// "Find my village": GPS (asks permission the first time), then the server places it.
  Future<void> find() async {
    if (phase == LocPhase.detecting) return;
    _set(() {
      phase = LocPhase.detecting;
      problem = null;
    });
    unawaited(_say(['location.detecting']));
    try {
      fix = await _device.current();
    } on GpsException catch (e) {
      const problems = {
        GpsProblem.off: LocProblem.gpsOff,
        GpsProblem.denied: LocProblem.gpsDenied,
        GpsProblem.blocked: LocProblem.gpsBlocked,
        GpsProblem.timeout: LocProblem.gpsTimeout,
      };
      _set(() {
        phase = LocPhase.intro;
        problem = problems[e.problem];
      });
      await _say([e.problem == GpsProblem.off ? 'location.gps_off' : e.problem == GpsProblem.timeout ? 'location.retry' : 'location.allow']);
      return;
    } catch (_) {
      _set(() {
        phase = LocPhase.intro;
        problem = LocProblem.gpsTimeout;
      });
      await _say(['location.retry']);
      return;
    }

    try {
      result = await _api.locate(fix!);
    } on NetworkFailure {
      _set(() {
        phase = LocPhase.intro;
        problem = LocProblem.offline;
      });
      await _say(['network.offline']);
      return;
    } catch (_) {
      result = const LocateResult(status: LocateStatus.unknown);
    }

    final r = result!;
    switch (r.status) {
      case LocateStatus.village:
      case LocateStatus.outside:
        _set(() => phase = LocPhase.confirm);
        await _say([
          'location.found',
          if (r.status == LocateStatus.outside) 'location.outside',
          r.status == LocateStatus.village ? 'location.confirm_village' : 'location.confirm_generic',
        ]);
      case LocateStatus.mandal:
        // Mandal found, village not: choose it from the mandal's list (nearest first).
        district = r.district;
        mandal = r.mandal;
        await _loadVillages(r.mandal!, preferred: r.nearby);
        unawaited(_say(['location.found']));
      case LocateStatus.district:
        district = r.district;
        await _loadMandals(r.district!);
        unawaited(_say(['location.found', 'location.pick']));
      case LocateStatus.unknown:
        await change();
    }
  }

  /// "Yes": save what was detected.
  Future<void> confirmYes() async {
    final r = result;
    if (r == null) return;
    if (r.status == LocateStatus.outside) {
      await _save(LocationChoice(
        source: 'GPS',
        fix: fix,
        stateName: r.state,
        districtName: r.district?.name,
        mandalName: r.mandal?.name,
        villageName: r.village?.name,
        pinCode: r.pinCode,
      ));
    } else {
      await _save(LocationChoice(source: 'GPS', fix: fix, villageId: r.village?.id, pinCode: r.pinCode));
    }
  }

  /// "Change" (or nothing detected): district → mandal → village from the official lists.
  Future<void> change() async {
    district = null;
    mandal = null;
    _set(() {
      problem = null;
      phase = LocPhase.pickDistrict;
      loadingList = true;
    });
    unawaited(_say(['location.pick']));
    try {
      final list = await _api.districts();
      _set(() {
        districts = list;
        loadingList = false;
      });
    } on NetworkFailure {
      _listFailed(LocProblem.offline);
    } catch (_) {
      _listFailed(LocProblem.failed);
    }
  }

  void _listFailed(LocProblem p) {
    _set(() {
      loadingList = false;
      problem = p;
    });
    if (p == LocProblem.offline) unawaited(_say(['network.offline']));
  }

  Future<void> chooseDistrict(Place d) => _loadMandals(d);

  Future<void> _loadMandals(Place d) async {
    district = d;
    _set(() {
      phase = LocPhase.pickMandal;
      problem = null;
      loadingList = true;
      mandals = const [];
    });
    try {
      final list = await _api.mandals(d.id!);
      _set(() {
        mandals = list;
        loadingList = false;
      });
    } on NetworkFailure {
      _listFailed(LocProblem.offline);
    } catch (_) {
      _listFailed(LocProblem.failed);
    }
  }

  Future<void> chooseMandal(Place m) => _loadVillages(m);

  Future<void> _loadVillages(Place m, {List<Place> preferred = const []}) async {
    mandal = m;
    _set(() {
      phase = LocPhase.pickVillage;
      problem = null;
      loadingList = true;
      villages = const [];
    });
    try {
      final all = await _api.villages(m.id!);
      // Nearest villages first, then the rest in name order.
      final firstIds = preferred.map((p) => p.id).toSet();
      final ordered = [...preferred.where((p) => all.any((a) => a.id == p.id)), ...all.where((a) => !firstIds.contains(a.id))];
      _set(() {
        villages = ordered;
        loadingList = false;
      });
    } on NetworkFailure {
      _listFailed(LocProblem.offline);
    } catch (_) {
      _listFailed(LocProblem.failed);
    }
  }

  Future<void> chooseVillage(Place v) =>
      _save(LocationChoice(source: fix != null && result?.village?.id == v.id ? 'GPS' : 'MANUAL', fix: fix, villageId: v.id));

  /// The village is not in the official list: the farmer writes its name (any script).
  void villageNotListed() => _set(() => phase = LocPhase.typeVillage);

  Future<void> saveTypedVillage(String name) async {
    final clean = name.trim();
    if (clean.length < 2 || mandal == null) return;
    await _save(LocationChoice(source: 'MANUAL', fix: fix, mandalId: mandal!.id, villageName: clean));
  }

  /// The district is not in our list (outside Kissan Mithar's area for now).
  void districtNotListed() => _set(() => phase = LocPhase.typeDistrict);

  Future<void> saveTypedDistrict(String districtName, String villageName) async {
    final d = districtName.trim();
    if (d.length < 2) return;
    final v = villageName.trim();
    await _save(LocationChoice(
      source: 'MANUAL',
      fix: fix,
      stateName: result?.state,
      districtName: d,
      villageName: v.isEmpty ? null : v,
    ));
  }

  /// One step back in the lists.
  void back() {
    _set(() {
      problem = null;
      switch (phase) {
        case LocPhase.pickVillage:
        case LocPhase.typeDistrict:
          phase = mandals.isNotEmpty ? LocPhase.pickMandal : LocPhase.pickDistrict;
          if (phase == LocPhase.pickDistrict && districts.isEmpty) unawaited(change());
        case LocPhase.typeVillage:
          phase = LocPhase.pickVillage;
        case LocPhase.pickMandal:
          phase = LocPhase.pickDistrict;
          if (districts.isEmpty) unawaited(change());
        default:
          phase = LocPhase.intro;
      }
    });
  }

  Future<void> _save(LocationChoice choice) async {
    final back = phase;
    await _guide.stop(owner: this);
    _set(() {
      phase = LocPhase.saving;
      problem = null;
    });
    try {
      final saved = await _api.save(choice, onboarding: onboarding);
      inCoverage = saved.inCoverage;
      nextStep = saved.nextStep;
    } on NetworkFailure {
      _set(() {
        phase = back;
        problem = LocProblem.offline;
      });
      await _say(['network.offline']);
      return;
    } catch (_) {
      _set(() {
        phase = back;
        problem = LocProblem.saveFailed;
      });
      await _say(['common.try_again']);
      return;
    }
    await _onSaved(nextStep);
    // Outside the service area (chosen by hand): said as the next screen opens.
    if (!inCoverage && result?.status != LocateStatus.outside) _guide.carryOver(VoiceLine.prompt('location.outside', lang));
    _set(() => phase = LocPhase.done);
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(_guide.stop(owner: this));
    super.dispose();
  }
}
