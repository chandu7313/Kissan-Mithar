import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/error/failures.dart';
import 'package:kissan_mithar/core/network/network_client.dart';
import 'package:kissan_mithar/features/orchard_planning/providers/my_orchard_requests_provider.dart';
import 'package:kissan_mithar/features/orchard_planning/providers/orchard_planning_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Records every POST and answers like the real server (or fails on demand).
class FakeNetwork implements NetworkClient {
  final List<Map<String, dynamic>> posts = [];
  Object? failWith; // thrown instead of answering
  Map<String, dynamic>? replyBody; // overrides the default success body
  int delayMs = 0;

  @override
  Future<Response<T>> post<T>(String path, {dynamic data, Map<String, dynamic>? queryParameters, Options? options, CancelToken? cancelToken}) async {
    posts.add(Map<String, dynamic>.from(data as Map));
    if (delayMs > 0) await Future<void>.delayed(Duration(milliseconds: delayMs));
    if (failWith != null) throw failWith!;
    final body = replyBody ?? {'success': true, 'data': {'id': 'req-${posts.length}', 'submittedAt': '2026-12-05T10:00:00.000Z'}};
    return Response<T>(data: body as T, statusCode: 201, requestOptions: RequestOptions(path: path));
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeNetwork net;
  late List<String> imageUploads;
  late List<String> audioUploads;
  const ok = 'https://res.cloudinary.com/demo';

  OrchardPlanningNotifier make({Future<String> Function(String)? img, Future<String> Function(String)? audio}) {
    return OrchardPlanningNotifier(
      networkClient: net,
      uploadImage: img ?? (p) async { imageUploads.add(p); return '$ok/${p.split('/').last}'; },
      uploadAudio: audio ?? (p) async { audioUploads.add(p); return '$ok/${p.split('/').last}'; },
    );
  }

  /// A farmer who has set a real location and taken one photo.
  OrchardPlanningNotifier ready({OrchardPlanningNotifier? notifier}) {
    final n = notifier ?? make();
    n.setLocationDetails(lat: 16.23, lng: 77.8, village: 'Aiza', district: 'Jogulamba Gadwal', stateName: 'Telangana');
    n.setLandSize('1-3 Acres');
    n.setPhoto('front', '/cache/front.jpg');
    return n;
  }

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    net = FakeNetwork();
    imageUploads = [];
    audioUploads = [];
  });

  group('A new survey starts with no invented facts about the farmer', () {
    test('location, crops, orchards and request details are all empty', () {
      const s = OrchardDraftState();
      expect(s.hasLocation, isFalse);
      expect(s.village, isEmpty);
      expect(s.district, isEmpty);
      expect(s.stateName, isEmpty);
      expect(s.existingCrops, isEmpty);
      expect(s.preferredOrchards, isEmpty);
      expect(s.requestId, isEmpty);
      expect(s.submittedDate, isEmpty);
      expect(s.currentStage, 0);
    });

    test('land size, budget, goal, electricity and drip all start unanswered', () {
      const s = OrchardDraftState();
      expect(s.landSize, isEmpty);
      expect(s.budget, isNull);
      expect(s.expectedGoal, isEmpty);
      expect(s.hasElectricity, isNull);
      expect(s.hasDripIrrigation, isNull);
    });

    test('a stored draft without these answers does not get them filled in', () {
      final restored = OrchardDraftState.fromJson({'village': 'Aiza'});
      expect(restored.landSize, isEmpty);
      expect(restored.budget, isNull);
      expect(restored.expectedGoal, isEmpty);
      expect(restored.hasElectricity, isNull);
      expect(restored.hasDripIrrigation, isNull);
    });

    test('answers that were given survive a save and restore, including "no"', () {
      const s = OrchardDraftState(landSize: '3-5 Acres', budget: 65000, expectedGoal: 'Less Water', hasElectricity: false, hasDripIrrigation: true);
      final back = OrchardDraftState.fromJson(s.toJson());
      expect(back.landSize, '3-5 Acres');
      expect(back.budget, 65000);
      expect(back.expectedGoal, 'Less Water');
      expect(back.hasElectricity, isFalse);
      expect(back.hasDripIrrigation, isTrue);
    });

    test('the location step is not valid until a real location is set', () {
      final n = make();
      expect(n.state.isStep2Valid, isFalse);
      n.setLocationDetails(lat: 16.23, lng: 77.8);
      expect(n.state.isStep2Valid, isTrue);
    });

    test('a stored draft with no location does not get one filled in', () {
      final restored = OrchardDraftState.fromJson({'landSize': '1-3 Acres'});
      expect(restored.hasLocation, isFalse);
      expect(restored.village, isEmpty);
      expect(restored.existingCrops, isEmpty);
    });
  });

  group('Submitting', () {
    test('without a location nothing is sent', () async {
      final n = make()..setPhoto('front', '/cache/front.jpg');
      expect(await n.submitOrchardPlan(), isFalse);
      expect(net.posts, isEmpty);
      expect(n.state.errorMessage, contains('location'));
      expect(n.state.isSubmitting, isFalse);
    });

    test('without a land size nothing is sent', () async {
      final n = make()
        ..setLocationDetails(lat: 16.23, lng: 77.8)
        ..setPhoto('front', '/cache/front.jpg');
      expect(await n.submitOrchardPlan(), isFalse);
      expect(net.posts, isEmpty);
      expect(n.state.errorMessage, contains('land size'));
    });

    test('questions the farmer did not answer are not sent at all', () async {
      final n = ready();
      expect(await n.submitOrchardPlan(), isTrue);
      final body = net.posts.single;
      final land = body['landDetails'] as Map;
      expect(land.containsKey('electricity'), isFalse);
      expect(land.containsKey('drip'), isFalse);
      expect(land['size'], '1-3 Acres');
      final prefs = body['preferences'] as Map;
      expect(prefs.containsKey('budget'), isFalse);
      expect(prefs.containsKey('expectedGoal'), isFalse);
    });

    test('answers the farmer did give are sent as given, including "no"', () async {
      final n = ready()
        ..setBudget(80000)
        ..setExpectedGoal('Less Water')
        ..setElectricity(false)
        ..setDripIrrigation(true);
      expect(await n.submitOrchardPlan(), isTrue);
      final body = net.posts.single;
      expect((body['landDetails'] as Map)['electricity'], isFalse);
      expect((body['landDetails'] as Map)['drip'], isTrue);
      expect((body['preferences'] as Map)['budget'], 80000);
      expect((body['preferences'] as Map)['expectedGoal'], 'Less Water');
    });

    test('sends uploaded https URLs only, plus a client request key', () async {
      final n = ready();
      n.addGalleryPhoto('/cache/g1.jpg');
      expect(await n.submitOrchardPlan(), isTrue);

      final body = net.posts.single;
      expect(body['clientRequestId'], matches(RegExp(r'^[A-Za-z0-9_-]{8,64}$')));
      expect((body['photos'] as Map)['front'], '$ok/front.jpg');
      expect((body['photos'] as Map)['gallery'], ['$ok/g1.jpg']);
      expect(body.toString(), isNot(contains('/cache/')), reason: 'no device path may be submitted');
      expect((body['gps'] as Map)['latitude'], 16.23);
      expect((body['gps'] as Map)['village'], 'Aiza');
    });

    test('success stores the server id and date, clears the draft and the key', () async {
      final n = ready();
      expect(await n.submitOrchardPlan(), isTrue);
      expect(n.state.submissionSuccess, isTrue);
      expect(n.state.requestId, 'req-1');
      expect(n.state.submittedDate, contains('2026'));
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('kissan_mithar_orchard_draft_v3'), isNull);
      expect(prefs.getString('kissan_mithar_orchard_submission_key_v1'), isNull);
      // a submitted survey is not saved as a draft again
      n.setLandSize('Above 5 Acres');
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(prefs.getString('kissan_mithar_orchard_draft_v3'), isNull);
    });

    test('a second tap while a submission is running sends nothing more', () async {
      net.delayMs = 40;
      final n = ready();
      final results = await Future.wait([n.submitOrchardPlan(), n.submitOrchardPlan(), n.submitOrchardPlan()]);
      expect(results.where((r) => r).length, 1);
      expect(net.posts.length, 1);
    });

    test('a retry after a failed attempt reuses the same key and does not upload again', () async {
      final n = ready();
      net.failWith = const NetworkFailure();
      expect(await n.submitOrchardPlan(), isFalse);
      expect(n.state.errorMessage, isNotNull);
      expect(n.state.isSubmitting, isFalse);
      final firstKey = net.posts.single['clientRequestId'];

      net.failWith = null;
      expect(await n.submitOrchardPlan(), isTrue);
      expect(net.posts.length, 2);
      expect(net.posts.last['clientRequestId'], firstKey, reason: 'same key lets the server recognise the retry');
      expect(imageUploads.length, 1, reason: 'the photo was already uploaded on the first attempt');
    });

    test('the key survives an app restart (a new notifier sees the same key)', () async {
      final a = ready();
      net.failWith = const NetworkFailure();
      await a.submitOrchardPlan();
      final key = net.posts.single['clientRequestId'];

      net.failWith = null;
      final b = ready(notifier: make());
      await b.submitOrchardPlan();
      expect(net.posts.last['clientRequestId'], key);
    });

    test('a different survey after a successful one gets a new key', () async {
      final a = ready();
      await a.submitOrchardPlan();
      final first = net.posts.single['clientRequestId'];
      final b = ready(notifier: make());
      await b.submitOrchardPlan();
      expect(net.posts.last['clientRequestId'], isNot(first));
    });

    test('a failed photo upload submits nothing and keeps the draft', () async {
      final n = ready(notifier: make(img: (p) async => p)); // helper returns the local path on failure
      expect(await n.submitOrchardPlan(), isFalse);
      expect(net.posts, isEmpty);
      expect(n.state.errorMessage, contains('upload'));
      expect(n.state.frontPhoto, '/cache/front.jpg');
      expect(n.state.isSubmitting, isFalse);
    });

    test('a thrown upload error is handled the same way', () async {
      final n = ready(notifier: make(img: (p) async => throw Exception('offline')));
      expect(await n.submitOrchardPlan(), isFalse);
      expect(net.posts, isEmpty);
    });

    test('a voice note that cannot be uploaded is left out, and the farmer is told', () async {
      final n = ready(notifier: make(audio: (p) async => p));
      n.setVoiceNote('/cache/note.m4a', 12);
      expect(await n.submitOrchardPlan(), isTrue);
      expect(net.posts.single.containsKey('voiceNoteUrl'), isFalse);
      expect(net.posts.single.toString(), isNot(contains('note.m4a')));
      expect(n.state.notice, contains('voice note'));
    });

    test('a voice note that uploads is sent as its URL', () async {
      final n = ready();
      n.setVoiceNote('/cache/note.m4a', 12);
      expect(await n.submitOrchardPlan(), isTrue);
      expect(net.posts.single['voiceNoteUrl'], '$ok/note.m4a');
    });

    test('an unconfirmed server answer is not treated as success', () async {
      net.replyBody = {'success': true};
      final n = ready();
      expect(await n.submitOrchardPlan(), isFalse);
      expect(n.state.submissionSuccess, isFalse);
      expect(n.state.requestId, isEmpty);
    });

    test('no empty village / district / state is sent', () async {
      final n = make()
        ..setLandSize('1-3 Acres')
        ..setPhoto('front', '/cache/front.jpg');
      n.setLocationDetails(lat: 16.23, lng: 77.8); // pin on the map, address not typed
      expect(await n.submitOrchardPlan(), isTrue);
      final gps = net.posts.single['gps'] as Map;
      expect(gps.keys, unorderedEquals(['latitude', 'longitude']));
    });

    test('an error message from one attempt does not linger into the next', () async {
      final n = ready();
      net.failWith = const NetworkFailure();
      await n.submitOrchardPlan();
      expect(n.state.errorMessage, isNotNull);
      net.failWith = null;
      await n.submitOrchardPlan();
      expect(n.state.errorMessage, isNull);
    });
  });

  group('The farmer\'s own requests from the server', () {
    test('status maps to the five stages', () {
      for (final e in {'SUBMITTED': 0, 'UNDER_REVIEW': 1, 'EXPERT_ASSIGNED': 2, 'PLAN_READY': 3, 'COMPLETED': 4, 'ODD': 0}.entries) {
        expect(MyOrchardRequest.fromJson({'id': 'x', 'status': e.key}).stage, e.value, reason: e.key);
      }
    });

    test('request details come from the stored request, not from defaults', () {
      final r = MyOrchardRequest.fromJson({
        'id': 'abcdef12-3456',
        'status': 'EXPERT_ASSIGNED',
        'submittedAt': '2026-12-01T05:30:00.000Z',
        'landDetails': {'size': '5-10 Acres', 'soilType': 'Black Soil'},
        'surveyMapUrl': 'https://x.test/map.pdf',
        'expert': {'name': 'Dr. Rao'},
        'report': null,
      });
      expect(r.landSize, '5-10 Acres');
      expect(r.soilType, 'Black Soil');
      expect(r.hasMap, isTrue);
      expect(r.expertName, 'Dr. Rao');
      expect(r.shortId, 'ABCDEF12');
      expect(r.hasPlan, isFalse);
    });

    test('a delivered report is parsed field by field', () {
      final r = MyOrchardRequest.fromJson({
        'id': 'r1',
        'status': 'PLAN_READY',
        'report': {
          'summary': 'Mango on red soil',
          'recommendedVarieties': [
            {'crop': 'Mango', 'variety': 'Banganapalli', 'yieldPerAcre': '4 t', 'plantingSeason': 'July'},
            {'crop': 'Guava', 'variety': '', 'yieldPerAcre': '3 t', 'plantingSeason': 'August'},
          ],
          'plantationLayout': {'rowSpacingMeters': 8, 'plantSpacingMeters': 6.5, 'totalPlantsEstimate': 80},
          'waterRequirement': 'Drip, 20 L/day',
          'soilTreatment': 'FYM 25 kg per pit',
          'pestControl': 'IPM',
          'estimatedBudget': 90000,
          'projectedRoi': '20-25%',
          'implementationTimeline': '12 months',
          'pdfUrl': 'https://x.test/plan.pdf',
        },
      });
      final rep = r.report!;
      expect(r.hasPlan, isTrue);
      expect(rep.varieties.map((v) => v.label), ['Mango (Banganapalli)', 'Guava']);
      expect(rep.totalPlants, 80);
      expect(rep.plantSpacingMeters, 6.5);
      expect(rep.estimatedBudget, 90000);
      expect(rep.projectedRoi, '20-25%');
      expect(rep.fertilizerSchedule, isNull, reason: 'missing optional fields stay null, never invented');
      expect(rep.pdfUrl, 'https://x.test/plan.pdf');
    });

    test('a report that has not been delivered yet is not a plan', () {
      expect(MyOrchardRequest.fromJson({'id': 'r', 'status': 'UNDER_REVIEW', 'report': null}).hasPlan, isFalse);
      expect(MyOrchardRequest.fromJson({'id': 'r', 'status': 'SUBMITTED'}).hasPlan, isFalse);
    });

    test('a response that is not a confirmed list is an error, not an empty list', () {
      expect(() => parseMyOrchardRequests({'success': false}), throwsStateError);
      expect(() => parseMyOrchardRequests(null), throwsStateError);
      expect(parseMyOrchardRequests({'success': true, 'data': []}), isEmpty);
    });
  });
}
