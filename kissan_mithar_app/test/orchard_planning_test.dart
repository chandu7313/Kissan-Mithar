import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/features/orchard_planning/providers/orchard_planning_provider.dart';

import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('OrchardPlanning State & Notifier Tests', () {
    test('Initial OrchardDraftState defaults are correctly configured', () {
      const state = OrchardDraftState();
      expect(state.currentStep, 0);
      expect(state.landSize, isEmpty, reason: 'land size must be chosen by the farmer');
      expect(state.soilTypes, isEmpty);
      expect(state.budget, isNull);
      expect(state.needExpertSuggestion, false);
      expect(state.currentStage, 0);
      expect(state.hasLocation, false, reason: 'a new survey must not start with a made-up location');
    });

    test('OrchardDraftState JSON serialization and deserialization works', () {
      const originalState = OrchardDraftState(
        currentStep: 2,
        village: 'Khed',
        district: 'Pune',
        stateName: 'Maharashtra',
        landSize: '3-5 Acres',
        soilTypes: ['Black Soil (Kali Mitti)'],
        budget: 65000.0,
      );

      final json = originalState.toJson();
      final reconstructed = OrchardDraftState.fromJson(json);

      expect(reconstructed.currentStep, 2);
      expect(reconstructed.village, 'Khed');
      expect(reconstructed.district, 'Pune');
      expect(reconstructed.stateName, 'Maharashtra');
      expect(reconstructed.landSize, '3-5 Acres');
      expect(reconstructed.soilTypes, contains('Black Soil (Kali Mitti)'));
      expect(reconstructed.budget, 65000.0);
    });

    test('Notifier handles Step 1 photo captures and gallery photos', () {
      final notifier = OrchardPlanningNotifier();
      notifier.setPhoto('front', '/local/front.jpg');
      notifier.setPhoto('left', '/local/left.jpg');
      notifier.addGalleryPhoto('/local/gallery1.jpg');

      expect(notifier.state.frontPhoto, '/local/front.jpg');
      expect(notifier.state.leftPhoto, '/local/left.jpg');
      expect(notifier.state.galleryPhotos, contains('/local/gallery1.jpg'));
      expect(notifier.state.capturedPhotosCount, 3);
      expect(notifier.state.isStep1Valid, true);

      notifier.clearPhoto('front');
      expect(notifier.state.frontPhoto, '');
    });

    test('Notifier handles Step 2 location updates', () {
      final notifier = OrchardPlanningNotifier();
      notifier.setLocationDetails(
        lat: 19.5,
        lng: 74.2,
        village: 'Sangamner',
        district: 'Ahmednagar',
        stateName: 'Maharashtra',
      );

      expect(notifier.state.latitude, 19.5);
      expect(notifier.state.longitude, 74.2);
      expect(notifier.state.village, 'Sangamner');
      expect(notifier.state.district, 'Ahmednagar');
      expect(notifier.state.stateName, 'Maharashtra');
      expect(notifier.state.formattedAddress, contains('Sangamner'));
    });

    test('Notifier handles Step 3 land details and expert suggestion mutual exclusivity', () {
      final notifier = OrchardPlanningNotifier();

      // Land size
      notifier.setLandSize('Above 5 Acres');
      expect(notifier.state.landSize, 'Above 5 Acres');

      // Soil type
      notifier.toggleSoilType('Sandy Soil (Balui Mitti)');
      expect(notifier.state.soilTypes, contains('Sandy Soil (Balui Mitti)'));

      // Water sources multi-select
      notifier.toggleWaterSource('Borewell');
      notifier.toggleWaterSource('Drip');
      expect(notifier.state.waterSources, contains('Drip'));

      // Budget
      notifier.setBudget(80000.0);
      expect(notifier.state.budget, 80000.0);

      // Preferred Orchard & Expert suggestion toggle
      notifier.togglePreferredOrchard('Guava (Taiwan Pink)');
      expect(notifier.state.preferredOrchards, contains('Guava (Taiwan Pink)'));

      // Selecting expert suggestion clears preferred orchards
      notifier.toggleExpertSuggestion();
      expect(notifier.state.needExpertSuggestion, true);
      expect(notifier.state.preferredOrchards, isEmpty);

      // Voice note
      notifier.setVoiceNote('/local/voice_note.m4a', 20);
      expect(notifier.state.voiceNotePath, '/local/voice_note.m4a');
      expect(notifier.state.voiceDurationSeconds, 20);

      notifier.clearVoiceNote();
      expect(notifier.state.voiceNotePath, isNull);
      expect(notifier.state.voiceDurationSeconds, 0);
    });
  });

}
