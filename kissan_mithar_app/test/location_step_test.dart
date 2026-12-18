import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/error/failures.dart';
import 'package:kissan_mithar/core/session/auth_status.dart';
import 'package:kissan_mithar/core/voice/voice_guide.dart';
import 'package:kissan_mithar/features/onboarding/data/location_api.dart';
import 'package:kissan_mithar/features/onboarding/presentation/location_step_controller.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers/voice_fakes.dart';

final _fix = GpsFix(latitude: 16.77, longitude: 78.14, accuracyM: 15, capturedAt: DateTime(2026, 12, 18));

class FakeDevice implements DeviceLocation {
  GpsProblem? problem;
  int asked = 0;
  @override
  Future<GpsFix> current() async {
    asked++;
    if (problem != null) throw GpsException(problem!);
    return _fix;
  }

  @override
  Future<void> openSettings({bool app = false}) async {}
}

class FakeLocationApi implements LocationApi {
  LocateResult result = const LocateResult(status: LocateStatus.unknown);
  bool offline = false;
  bool saveOffline = false;
  final saved = <Map<String, dynamic>>[];
  bool? savedAsOnboarding;
  bool inCoverage = true;

  @override
  Future<LocateResult> locate(GpsFix fix) async {
    if (offline) throw const NetworkFailure();
    return result;
  }

  @override
  Future<List<Place>> districts() async => const [Place('Mahabubnagar', id: 'd-mbnr'), Place('Jogulamba Gadwal', id: 'd-gdwl')];
  @override
  Future<List<Place>> mandals(String districtId) async => const [Place('Jadcherla', id: 'm-jdc')];
  @override
  Future<List<Place>> villages(String mandalId) async =>
      const [Place('Alwanpally', id: 'v-alw'), Place('Gangapur', id: 'v-gng'), Place('Kaverammapet', id: 'v-kvr')];

  @override
  Future<({bool inCoverage, String? nextStep})> save(LocationChoice choice, {required bool onboarding}) async {
    if (saveOffline) throw const NetworkFailure();
    saved.add(choice.toJson());
    savedAsOnboarding = onboarding;
    return (inCoverage: inCoverage, nextStep: null);
  }
}

void main() {
  late InstantPlayer player;
  late VoiceGuide guide;
  late FakeDevice device;
  late FakeLocationApi api;
  late List<String?> onSaved;

  LocationStepController make({bool onboarding = true}) => LocationStepController(
        lang: 'te',
        onboarding: onboarding,
        guide: guide,
        api: api,
        device: device,
        onSaved: (next) async => onSaved.add(next),
      );

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    player = InstantPlayer();
    guide = VoiceGuide(player: player);
    device = FakeDevice();
    api = FakeLocationApi();
    onSaved = [];
    await pumpEventQueue();
  });
  tearDown(() => guide.dispose());

  test('village found: confirm with voice, Yes saves the GPS fix and the official village', () async {
    api.result = const LocateResult(
      status: LocateStatus.village,
      state: 'Telangana',
      district: Place('Mahabubnagar', id: 'd-mbnr'),
      mandal: Place('Jadcherla', id: 'm-jdc'),
      village: Place('Gangapur', id: 'v-gng'),
      inCoverage: true,
    );
    final step = make();
    step.start();
    await pumpEventQueue();
    await step.find();
    await pumpEventQueue();
    expect(step.phase, LocPhase.confirm);
    expect(player.played, containsAllInOrder(['location.why.te', 'location.found.te', 'location.confirm_village.te']));
    expect(api.saved, isEmpty, reason: 'nothing saved before the farmer says yes');

    await step.confirmYes();
    expect(step.phase, LocPhase.done);
    expect(api.saved.single, containsPair('villageId', 'v-gng'));
    expect(api.saved.single, containsPair('source', 'GPS'));
    expect(api.saved.single['latitude'], 16.77);
    expect(api.savedAsOnboarding, isTrue);
    expect(onSaved, [null]);
  });

  test('location off: explained (voice), nothing saved; the list is always available', () async {
    device.problem = GpsProblem.off;
    final step = make();
    await step.find();
    expect(step.phase, LocPhase.intro);
    expect(step.problem, LocProblem.gpsOff);
    expect(player.played, contains('location.gps_off.te'));

    await step.change();
    expect(step.phase, LocPhase.pickDistrict);
    await step.chooseDistrict(step.districts.first);
    expect(step.phase, LocPhase.pickMandal);
    await step.chooseMandal(step.mandals.first);
    expect(step.phase, LocPhase.pickVillage);
    await step.chooseVillage(step.villages[2]);
    expect(api.saved.single, containsPair('villageId', 'v-kvr'));
    expect(api.saved.single, containsPair('source', 'MANUAL'));
    expect(api.saved.single.containsKey('latitude'), isFalse, reason: 'no GPS fix, none sent');
  });

  test('permission refused: says so, offers the list', () async {
    device.problem = GpsProblem.denied;
    final step = make();
    await step.find();
    expect(step.problem, LocProblem.gpsDenied);
    expect(player.played, contains('location.allow.te'));
  });

  test('mandal found but not the village: the mandal\'s villages, nearest first', () async {
    api.result = const LocateResult(
      status: LocateStatus.mandal,
      district: Place('Mahabubnagar', id: 'd-mbnr'),
      mandal: Place('Jadcherla', id: 'm-jdc'),
      nearby: [Place('Kaverammapet', id: 'v-kvr')],
    );
    final step = make();
    await step.find();
    expect(step.phase, LocPhase.pickVillage);
    expect(step.villages.map((v) => v.id), ['v-kvr', 'v-alw', 'v-gng']);
  });

  test('outside the service area: kept as found (not moved), said, saved by name', () async {
    api.result = const LocateResult(status: LocateStatus.outside, state: 'Telangana', district: Place('Wanaparthy'));
    api.inCoverage = false;
    final step = make();
    await step.find();
    expect(step.phase, LocPhase.confirm);
    expect(player.played, contains('location.outside.te'));
    await step.confirmYes();
    expect(api.saved.single, containsPair('districtName', 'Wanaparthy'));
    expect(api.saved.single.containsKey('districtId'), isFalse);
  });

  test('village not in the list: the farmer writes it; mandal kept by id', () async {
    final step = make();
    await step.change();
    await step.chooseDistrict(step.districts.first);
    await step.chooseMandal(step.mandals.first);
    step.villageNotListed();
    expect(step.phase, LocPhase.typeVillage);
    await step.saveTypedVillage('  చిన్న తండా ');
    expect(api.saved.single, containsPair('mandalId', 'm-jdc'));
    expect(api.saved.single, containsPair('villageName', 'చిన్న తండా'));
  });

  test('offline while saving: never claims it saved; same screen, voice explains', () async {
    api.result = const LocateResult(status: LocateStatus.village, village: Place('Gangapur', id: 'v-gng'));
    api.saveOffline = true;
    final step = make();
    await step.find();
    await step.confirmYes();
    expect(step.phase, LocPhase.confirm);
    expect(step.problem, LocProblem.offline);
    expect(onSaved, isEmpty);
    expect(player.played.last, 'network.offline.te');
  });

  test('offline while finding: explained, back to the start', () async {
    api.offline = true;
    final step = make();
    await step.find();
    expect(step.phase, LocPhase.intro);
    expect(step.problem, LocProblem.offline);
  });

  test('profile edit saves through the profile route, not onboarding', () async {
    final step = make(onboarding: false);
    await step.change();
    await step.chooseDistrict(step.districts.first);
    await step.chooseMandal(step.mandals.first);
    await step.chooseVillage(step.villages.first);
    expect(api.savedAsOnboarding, isFalse);
  });

  test('router: the village step is a first-run step to resume', () {
    expect(onboardingPathFor('LOCATION'), '/onboarding/location');
    expect(onboardingPathFor('NAME'), '/onboarding/name');
    expect(authRedirect(AuthStatus.onboarding, '/onboarding/location'), isNull);
    onboardingStart = onboardingPathFor('LOCATION');
    expect(authRedirect(AuthStatus.onboarding, '/home'), '/onboarding/location');
    onboardingStart = onboardingPathFor('NAME');
  });
}
