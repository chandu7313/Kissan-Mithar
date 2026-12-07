import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:kissan_mithar/features/orchard_planning/providers/orchard_planning_provider.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('OrchardPlanningNotifier Multi-Step State Tests', () {
    late OrchardPlanningNotifier notifier;

    setUp(() {
      SharedPreferences.setMockInitialValues({});
      notifier = OrchardPlanningNotifier();
    });

    test('Initial state has default step 0 and empty photo slots', () {
      expect(notifier.state.currentStep, 0);
      expect(notifier.state.frontPhoto, isNull);
      expect(notifier.state.leftPhoto, isNull);
      expect(notifier.state.rightPhoto, isNull);
      expect(notifier.state.centerPhoto, isNull);
      expect(notifier.state.capturedPhotosCount, 0);
    });

    test('Updating individual land photos updates photo count and state', () {
      notifier.setPhoto('front', 'file:///data/front.jpg');
      expect(notifier.state.frontPhoto, 'file:///data/front.jpg');
      expect(notifier.state.capturedPhotosCount, 1);

      notifier.setPhoto('left', 'file:///data/left.jpg');
      notifier.setPhoto('right', 'file:///data/right.jpg');
      notifier.setPhoto('center', 'file:///data/center.jpg');
      expect(notifier.state.capturedPhotosCount, 4);
    });

    test('Multi-step navigation moves through the five steps and stops at both ends', () {
      for (var step = 1; step <= 4; step++) {
        notifier.nextStep();
        expect(notifier.state.currentStep, step);
      }

      // Cannot advance past the last step
      notifier.nextStep();
      expect(notifier.state.currentStep, 4);

      for (var step = 3; step >= 0; step--) {
        notifier.prevStep();
        expect(notifier.state.currentStep, step);
      }

      // Cannot go below step 0
      notifier.prevStep();
      expect(notifier.state.currentStep, 0);
    });

    test('Updating land specifications correctly modifies state', () {
      notifier.setLandSize('Above 5 Acres');
      expect(notifier.state.landSize, 'Above 5 Acres');

      notifier.toggleSoilType('Black Cotton Soil (Kali Mitti)');
      expect(notifier.state.soilTypes, contains('Black Cotton Soil (Kali Mitti)'));

      notifier.setBudget(85000.0);
      expect(notifier.state.budget, 85000.0);

      notifier.setElectricity(true);
      expect(notifier.state.hasElectricity, isTrue);

      notifier.setDripIrrigation(true);
      expect(notifier.state.hasDripIrrigation, isTrue);
    });

    test('Toggling water sources and crops adds and removes items', () {
      // Toggle Borewell
      notifier.toggleWaterSource('Borewell');
      notifier.toggleWaterSource('Farm Pond');
      expect(notifier.state.waterSources.contains('Farm Pond'), isTrue);

      // Preferred Orchards toggle
      notifier.togglePreferredOrchard('Guava (Taiwan Pink)');
      expect(notifier.state.preferredOrchards.contains('Guava (Taiwan Pink)'), isTrue);

      notifier.togglePreferredOrchard('Guava (Taiwan Pink)');
      expect(notifier.state.preferredOrchards.contains('Guava (Taiwan Pink)'), isFalse);
    });
  });
}
