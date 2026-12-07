import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/features/activity/presentation/screens/my_activity_screen.dart';
import 'package:kissan_mithar/features/orchard_planning/presentation/screens/orchard_plan_report_screen.dart';
import 'package:kissan_mithar/features/orchard_planning/presentation/screens/plan_tracker_screen.dart';
import 'package:kissan_mithar/features/orchard_planning/providers/my_orchard_requests_provider.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';

/// The screens must show exactly what the server holds for the farmer: no sample plan, no sample request.
Map<String, dynamic> request({
  String id = 'abcdef12-3456-7890',
  String status = 'EXPERT_ASSIGNED',
  Map<String, dynamic>? report,
}) =>
    {
      'id': id,
      'status': status,
      'submittedAt': '2026-12-01T10:00:00.000Z',
      'landDetails': {'size': '5-10 Acres', 'soilType': 'Black Soil'},
      'expert': {'name': 'Dr. Rao'},
      'report': report,
    };

Map<String, dynamic> report({String? pdfUrl, String? roi = '20-25%'}) => {
      'summary': 'Mango on black soil',
      'recommendedVarieties': [
        {'crop': 'Mango', 'variety': 'Banganapalli', 'yieldPerAcre': '4 t', 'plantingSeason': 'July'},
      ],
      'plantationLayout': {'rowSpacingMeters': 8, 'plantSpacingMeters': 8, 'totalPlantsEstimate': 80},
      'waterRequirement': 'Drip, 20 L per tree per day',
      'soilTreatment': 'FYM 25 kg per pit',
      'pestControl': 'IPM',
      'estimatedBudget': 90000,
      'projectedRoi': roi,
      'implementationTimeline': '12 months',
      'pdfUrl': pdfUrl,
    };

Widget host(Widget home, Future<List<MyOrchardRequest>> Function() load) {
  return ProviderScope(
    key: UniqueKey(), // a fresh container per scenario, so overrides never carry over
    overrides: [myOrchardRequestsProvider.overrideWith((ref) => load())],
    child: MaterialApp(
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: home,
    ),
  );
}

Future<List<MyOrchardRequest>> loaded(List<Map<String, dynamic>> items) async =>
    parseMyOrchardRequests({'success': true, 'data': items});

void main() {
  void bigSurface(WidgetTester tester) {
    tester.view.physicalSize = const Size(1080, 4000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
  }

  group('Plan tracker', () {
    testWidgets('shows the real request: reference, land size, date and expert', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const PlanTrackerScreen(), () => loaded([request()])));
      await tester.pumpAndSettle();

      expect(find.textContaining('#ABCDEF12'), findsOneWidget);
      expect(find.textContaining('5-10 Acres'), findsOneWidget);
      expect(find.textContaining('1 Dec 2026'), findsOneWidget);
      expect(find.text('Dr. Rao'), findsOneWidget);
      expect(find.text('Plan Ready'), findsOneWidget, reason: 'the five-stage stepper is still there');
    });

    testWidgets('has no demo button that lets a farmer move their own stage', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const PlanTrackerScreen(), () => loaded([request(status: 'SUBMITTED')])));
      await tester.pumpAndSettle();
      expect(find.textContaining('Demo'), findsNothing);
      expect(find.byIcon(Icons.fast_forward_rounded), findsNothing);
    });

    testWidgets('the ready-plan button appears only once the expert has delivered a plan', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const PlanTrackerScreen(), () => loaded([request(status: 'EXPERT_ASSIGNED')])));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.description_rounded), findsNothing);

      await tester.pumpWidget(host(const PlanTrackerScreen(), () => loaded([request(status: 'PLAN_READY', report: report())])));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.description_rounded), findsOneWidget);
    });

    testWidgets('with no request it says so instead of showing a sample one', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const PlanTrackerScreen(), () => loaded([])));
      await tester.pumpAndSettle();
      expect(find.textContaining('not submitted'), findsOneWidget);
      expect(find.textContaining('Acres'), findsNothing);
    });

    testWidgets('when loading fails it offers a retry', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const PlanTrackerScreen(), () async => throw StateError('offline')));
      await tester.pumpAndSettle();
      expect(find.textContaining('could not load your plan'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });
  });

  group('Plan report', () {
    testWidgets('shows the expert\'s real plan, not the old sample', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'PLAN_READY', report: report())])));
      await tester.pumpAndSettle();

      expect(find.text('Mango (Banganapalli)'), findsOneWidget);
      expect(find.text('₹90,000'), findsOneWidget);
      expect(find.text('12 months'), findsOneWidget);
      expect(find.text('20-25%'), findsOneWidget);
      expect(find.text('80'), findsOneWidget);
      // the hardcoded sample that used to be shown to every farmer
      expect(find.text('Mango (Kesar Variety)'), findsNothing);
      expect(find.text('₹45,000'), findsNothing);
      expect(find.text('25% - 30%'), findsNothing);
      expect(find.text('High'), findsNothing);
    });

    testWidgets('the full report lists the expert\'s own advice', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'PLAN_READY', report: report())])));
      await tester.pumpAndSettle();
      await tester.tap(find.text('View Full Report'));
      await tester.pumpAndSettle();
      expect(find.text('FYM 25 kg per pit'), findsOneWidget);
      expect(find.text('Drip, 20 L per tree per day'), findsOneWidget);
      expect(find.textContaining('Deep ploughing up to 45cm'), findsNothing);
    });

    testWidgets('Download exists only when the expert attached a PDF', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'PLAN_READY', report: report())])));
      await tester.pumpAndSettle();
      expect(find.text('Download'), findsNothing, reason: 'it used to claim a PDF was saved when none existed');
      expect(find.text('Share'), findsOneWidget);

      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'PLAN_READY', report: report(pdfUrl: 'https://x.test/plan.pdf'))])));
      await tester.pumpAndSettle();
      expect(find.text('Download'), findsOneWidget);
    });

    testWidgets('a figure the expert did not give is not shown', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'PLAN_READY', report: report(roi: null))])));
      await tester.pumpAndSettle();
      expect(find.text('Annual ROI'), findsNothing);
      expect(find.text('Estimated Cost'), findsOneWidget);
    });

    testWidgets('before the plan is delivered the farmer is told it is being prepared', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const OrchardPlanReportScreen(), () => loaded([request(status: 'UNDER_REVIEW')])));
      await tester.pumpAndSettle();
      expect(find.text('Your plan is being prepared'), findsOneWidget);
      expect(find.text('Your Plan is Ready!'), findsNothing);
      expect(find.text('Mango (Kesar Variety)'), findsNothing);
    });
  });

  group('My Activity', () {
    testWidgets('shows the farmer\'s real latest request, not "Request #4928"', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const MyActivityScreen(), () => loaded([request()])));
      await tester.pumpAndSettle();
      expect(find.textContaining('#ABCDEF12'), findsOneWidget);
      expect(find.textContaining('5-10 Acres'), findsOneWidget);
      expect(find.text('Black Soil'), findsOneWidget);
      expect(find.textContaining('4928'), findsNothing);
      expect(find.textContaining('Khed'), findsNothing);
    });

    testWidgets('with no request there is no orchard card at all', (tester) async {
      bigSurface(tester);
      await tester.pumpWidget(host(const MyActivityScreen(), () => loaded([])));
      await tester.pumpAndSettle();
      expect(find.textContaining('4928'), findsNothing);
      expect(find.textContaining('Request #'), findsNothing);
    });
  });
}
