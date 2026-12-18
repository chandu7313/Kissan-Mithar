import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../features/activity/presentation/screens/my_activity_screen.dart';
import '../../features/auth/presentation/screens/otp_verify_screen.dart';
import '../../features/auth/presentation/screens/phone_auth_screen.dart';
import '../../features/consultation/presentation/screens/add_consultation_details_screen.dart';
import '../../features/consultation/presentation/screens/book_consultation_screen.dart';
import '../../features/consultation/presentation/screens/consultation_detail_screen.dart';
import '../../features/consultation/presentation/screens/consultation_history_screen.dart';
import '../../features/consultation/presentation/screens/consultation_success_screen.dart';
import '../../features/home/presentation/screens/home_screen.dart';
import '../../features/home/presentation/screens/main_shell_screen.dart';
import '../../features/language_selection/presentation/screens/language_select_screen.dart';
import '../../features/legal/presentation/legal_screen.dart';
import '../../features/notifications/presentation/screens/notification_permission_screen.dart';
import '../../features/notifications/presentation/screens/notifications_screen.dart';
import '../../features/onboarding/presentation/location_onboarding_screen.dart';
import '../../features/onboarding/presentation/name_onboarding_screen.dart';
import '../../features/orchard_planning/presentation/screens/orchard_guided_flow_screen.dart';
import '../../features/orchard_planning/presentation/screens/orchard_plan_report_screen.dart';
import '../../features/orchard_planning/presentation/screens/plan_tracker_screen.dart';
import '../../features/orchard_planning/presentation/screens/success_screen.dart';
import '../../features/profile/presentation/screens/downloads_screen.dart';
import '../../features/profile/presentation/screens/profile_screen.dart';
import '../../features/videos/presentation/screens/videos_screen.dart';
import '../../features/ai_assistant/presentation/screens/ai_assistant_screen.dart';
import '../../features/expert_portal/presentation/screens/expert_dashboard_screen.dart';
import '../../features/splash/presentation/screens/splash_screen.dart';
import '../../features/weather/presentation/screens/weather_screen.dart';
import '../../features/disease_help/presentation/screens/disease_photos_screen.dart';
import '../../features/disease_help/presentation/screens/disease_voice_screen.dart';
import '../../features/farm_labour/presentation/screens/labour_home_screen.dart';
import '../../features/farm_labour/presentation/screens/labour_location_screen.dart';
import '../../features/farm_labour/presentation/screens/labour_list_screen.dart';
import '../../features/farm_labour/presentation/screens/labour_details_screen.dart';
import '../../features/farm_labour/presentation/screens/labour_registration_screen.dart';
import '../../features/farm_labour/presentation/screens/my_labour_group_screen.dart';
import '../../features/farm_machinery/presentation/screens/farmer/farm_machinery_home_screen.dart';
import '../../features/farm_machinery/presentation/screens/farmer/machinery_list_screen.dart';
import '../../features/farm_machinery/presentation/screens/farmer/machinery_details_screen.dart';
import '../../features/farm_machinery/presentation/screens/provider/provider_registration_screen.dart';
import '../../features/farm_machinery/presentation/screens/provider/add_machine_screen.dart';
import '../../features/farm_machinery/presentation/screens/provider/provider_dashboard_screen.dart';
import '../../shared/location/screens/location_selector_screen.dart';
import '../session/auth_status.dart';

import '../../features/fertilizer_guide/presentation/screens/fertilizer_photos_screen.dart';
import '../../features/fertilizer_guide/presentation/screens/fertilizer_location_screen.dart';
import '../../features/fertilizer_guide/presentation/screens/fertilizer_voice_screen.dart';

import '../../features/crop_buying_selling/presentation/screens/crop_buying_selling_home_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/farmer/list_crop_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/farmer/find_buyers_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/farmer/buyer_details_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/buyer/find_crops_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/buyer/post_requirement_screen.dart';
import '../../features/crop_buying_selling/presentation/screens/buyer/crop_details_screen.dart';

import '../../features/farm_records/domain/farm_record_models.dart';
import '../../features/farm_records/presentation/screens/add_field_screen.dart';
import '../../features/farm_records/presentation/screens/add_record_screen.dart';
import '../../features/farm_records/presentation/screens/farm_records_home_screen.dart';
import '../../features/farm_records/presentation/screens/my_farm_screen.dart';
import '../../features/farm_records/presentation/screens/reports_screen.dart';
import '../../features/farm_records/presentation/screens/voice_record_screen.dart';


final GlobalKey<NavigatorState> _rootNavigatorKey =
    GlobalKey<NavigatorState>(debugLabel: 'root');
final GlobalKey<NavigatorState> _shellNavigatorKey =
    GlobalKey<NavigatorState>(debugLabel: 'shell');

class AppRoutes {
  AppRoutes._();

  static const String splash = 'splash';
  static const String languageSelect = 'languageSelect';
  static const String phoneAuth = 'phoneAuth';
  static const String otpVerify = 'otpVerify';
  static const String onboardingName = 'onboardingName';
  static const String onboardingLocation = 'onboardingLocation';
  static const String profileLocation = 'profileLocation';
  static const String notificationPermission = 'notificationPermission';
  static const String home = 'home';
  static const String notifications = 'notifications';
  static const String profile = 'profile';
  static const String expertDashboard = 'expertDashboard';
  static const String orchardSuccess = 'orchardSuccess';
  static const String landSize = 'landSize';
  static const String orchardFlow = 'orchardFlow';
  static const String planTracker = 'planTracker';
  static const String orchardReport = 'orchardReport';
  static const String consultation = 'consultation';
  static const String consultationAddDetails = 'consultationAddDetails';
  static const String consultationSuccess = 'consultationSuccess';
  static const String consultationHistory = 'consultationHistory';
  static const String consultationDetail = 'consultationDetail';
  static const String profileDownloads = 'profileDownloads';
  static const String orchardTracker = 'orchardTracker';
  static const String weather = 'weather';
  static const String activity = 'activity';

  static const String fertilizerPhotos = 'fertilizerPhotos';
  static const String fertilizerLocation = 'fertilizerLocation';
  static const String fertilizerVoice = 'fertilizerVoice';
}

final GoRouter appRouter = GoRouter(
  navigatorKey: _rootNavigatorKey,
  // The splash screen reads the saved login, then opens home or the language step.
  initialLocation: '/',
  refreshListenable: authStatus,
  redirect: (context, state) =>
      authRedirect(authStatus.value, state.matchedLocation, languageChosen: languageChosen.value),
  routes: <RouteBase>[
    // 1. Initial Flow (Splash, Language, & Notification Permission)
    GoRoute(
      path: '/',
      name: AppRoutes.splash,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (BuildContext context, GoRouterState state) {
        return const SplashScreen();
      },
    ),
    GoRoute(
      path: '/language',
      name: AppRoutes.languageSelect,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (BuildContext context, GoRouterState state) {
        return const LanguageSelectScreen();
      },
    ),
    GoRoute(
      path: '/notification-permission',
      name: AppRoutes.notificationPermission,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (BuildContext context, GoRouterState state) {
        return const NotificationPermissionScreen();
      },
    ),
    GoRoute(
      path: '/auth/phone',
      name: AppRoutes.phoneAuth,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (context, state) => const PhoneAuthScreen(),
    ),
    GoRoute(
      path: '/auth/otp',
      name: AppRoutes.otpVerify,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>?;
        final phoneNumber = extra?['phoneNumber'] as String? ?? '';
        final resendAfterSeconds = extra?['resendAfterSeconds'] as int? ?? 30;
        return OtpVerifyScreen(phoneNumber: phoneNumber, resendAfterSeconds: resendAfterSeconds);
      },
    ),
    // First-run steps after login: the farmer's name, said and confirmed (or typed).
    GoRoute(
      path: '/onboarding/name',
      name: AppRoutes.onboardingName,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (context, state) => const NameOnboardingScreen(),
    ),
    GoRoute(
      path: '/onboarding/location',
      name: AppRoutes.onboardingLocation,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (context, state) => const LocationOnboardingScreen(),
    ),
    // Profile → Change my village (the same screens, saved without finishing onboarding).
    GoRoute(
      path: '/profile/location',
      name: AppRoutes.profileLocation,
      parentNavigatorKey: _rootNavigatorKey,
      builder: (context, state) => const LocationOnboardingScreen(onboarding: false),
    ),

    // 2. Main ShellRoute for Bottom Navigation Tabs (Home, Notifications, Profile)
    ShellRoute(
      navigatorKey: _shellNavigatorKey,
      builder: (BuildContext context, GoRouterState state, Widget child) {
        return MainShellScreen(child: child);
      },
      routes: <RouteBase>[
        GoRoute(
          path: '/home',
          name: AppRoutes.home,
          builder: (BuildContext context, GoRouterState state) {
            return const HomeScreen();
          },
        ),
        GoRoute(
          path: '/activity',
          name: AppRoutes.activity,
          builder: (BuildContext context, GoRouterState state) {
            return const MyActivityScreen();
          },
        ),
        GoRoute(
          path: '/videos',
          name: 'videos',
          builder: (BuildContext context, GoRouterState state) {
            return const VideosScreen();
          },
        ),
        GoRoute(
          path: '/ai-assistant',
          name: 'ai_assistant',
          builder: (BuildContext context, GoRouterState state) {
            return const AIAssistantScreen();
          },
        ),
        GoRoute(
          path: '/profile',
          name: AppRoutes.profile,
          builder: (BuildContext context, GoRouterState state) {
            return const ProfileScreen();
          },
        ),
        // 3. Full Screen Feature Routes (Orchard Planning, Consultation, Weather, Activity)
        GoRoute(
          path: '/orchard/land-size',
          name: AppRoutes.landSize,
          builder: (BuildContext context, GoRouterState state) {
            return const OrchardGuidedFlowScreen();
          },
        ),
        GoRoute(
          path: '/orchard/survey',
          name: AppRoutes.orchardFlow,
          builder: (BuildContext context, GoRouterState state) {
            return const OrchardGuidedFlowScreen();
          },
        ),
        GoRoute(
          path: '/orchard/success',
          name: AppRoutes.orchardSuccess,
          builder: (BuildContext context, GoRouterState state) {
            final extra = state.extra as Map<String, dynamic>?;
            // Only reachable right after a submission. Opened any other way there is nothing to confirm,
            // so show the real request status instead of inventing a land size and soil type.
            if (extra == null) return const PlanTrackerScreen();
            return OrchardSuccessScreen(
              landSize: extra['landSize'] as String? ?? '',
              soilType: extra['soilType'] as String? ?? '',
              hasMap: extra['hasMap'] as bool? ?? false,
            );
          },
        ),
        GoRoute(
          path: '/orchard/plan-tracker',
          name: AppRoutes.planTracker,
          builder: (BuildContext context, GoRouterState state) {
            return const PlanTrackerScreen();
          },
        ),
        GoRoute(
          path: '/orchard/report',
          name: AppRoutes.orchardReport,
          builder: (BuildContext context, GoRouterState state) {
            return const OrchardPlanReportScreen();
          },
        ),
        GoRoute(
          path: '/consultation',
          name: AppRoutes.consultation,
          builder: (BuildContext context, GoRouterState state) {
            return const BookConsultationScreen();
          },
        ),
        GoRoute(
          path: '/consultation/add-details',
          name: AppRoutes.consultationAddDetails,
          builder: (BuildContext context, GoRouterState state) {
            return const AddConsultationDetailsScreen();
          },
        ),
        GoRoute(
          path: '/consultation/success',
          name: AppRoutes.consultationSuccess,
          builder: (BuildContext context, GoRouterState state) {
            final extra = state.extra as Map<String, dynamic>?;
            return ConsultationSuccessScreen(
              bookingId: extra?['bookingId'] ?? '',
              expertName: extra?['expertName'] ?? '',
              scheduledDate: extra?['scheduledDate'] ?? '',
              scheduledTime: extra?['scheduledTime'] ?? '',
              modeIcon: extra?['modeIcon'] ?? Icons.phone,
              modeLabel: extra?['modeLabel'] ?? '',
              language: extra?['language'] ?? '',
            );
          },
        ),
        GoRoute(
          path: '/consultation/history',
          name: AppRoutes.consultationHistory,
          builder: (BuildContext context, GoRouterState state) {
            return const ConsultationHistoryScreen();
          },
        ),
        GoRoute(
          path: '/consultation/detail/:id',
          name: AppRoutes.consultationDetail,
          builder: (BuildContext context, GoRouterState state) {
            final id = state.pathParameters['id'] ?? 'CNS-8921';
            return ConsultationDetailScreen(consultationId: id);
          },
        ),
        GoRoute(
          path: '/weather',
          name: AppRoutes.weather,
          builder: (BuildContext context, GoRouterState state) {
            return const WeatherScreen();
          },
        ),
        GoRoute(
          path: '/weather/location',
          name: 'weatherLocation',
          builder: (BuildContext context, GoRouterState state) {
            return const LocationSelectorScreen(nextRoute: '/weather');
          },
        ),
        GoRoute(
          path: '/profile/downloads',
          name: AppRoutes.profileDownloads,
          builder: (BuildContext context, GoRouterState state) {
            return const DownloadsScreen();
          },
        ),
        GoRoute(
          path: '/orchard/tracker',
          name: AppRoutes.orchardTracker,
          builder: (BuildContext context, GoRouterState state) {
            return const PlanTrackerScreen();
          },
        ),
        GoRoute(
          path: '/notifications',
          name: AppRoutes.notifications,
          builder: (BuildContext context, GoRouterState state) {
            return const NotificationsScreen();
          },
        ),
        GoRoute(
          path: '/expert-portal',
          name: AppRoutes.expertDashboard,
          builder: (BuildContext context, GoRouterState state) {
            return const ExpertDashboardScreen();
          },
        ),
        GoRoute(
          path: '/legal',
          name: 'legal',
          builder: (BuildContext context, GoRouterState state) {
            final tab = state.uri.queryParameters['tab'];
            return LegalScreen(initialTabIndex: tab == 'terms' ? 1 : 0);
          },
        ),

        GoRoute(
          path: '/fertilizer-guide',
          name: AppRoutes.fertilizerPhotos,
          builder: (context, state) => const FertilizerPhotosScreen(),
        ),
        GoRoute(
          path: '/fertilizer-guide/location',
          name: AppRoutes.fertilizerLocation,
          builder: (context, state) => const FertilizerLocationScreen(),
        ),
        GoRoute(
          path: '/fertilizer-guide/voice',
          name: AppRoutes.fertilizerVoice,
          builder: (context, state) => const FertilizerVoiceScreen(),
        ),
        GoRoute(
          path: '/disease-help',
          name: 'diseasePhotos',
          builder: (context, state) => const DiseasePhotosScreen(),
        ),
        GoRoute(
          path: '/disease-help/voice',
          name: 'diseaseVoice',
          builder: (context, state) => const DiseaseVoiceScreen(),
        ),
        GoRoute(
          path: '/farm-labour',
          name: 'farmLabourHome',
          builder: (context, state) => const LabourHomeScreen(),
        ),
        GoRoute(
          path: '/farm-labour/location',
          name: 'farmLabourLocation',
          builder: (context, state) => const LabourLocationScreen(),
        ),
        GoRoute(
          path: '/farm-labour/list',
          name: 'farmLabourList',
          builder: (context, state) => const LabourListScreen(),
        ),
        GoRoute(
          path: '/farm-labour/details/:id',
          name: 'farmLabourDetails',
          builder: (context, state) {
            final id = state.pathParameters['id']!;
            return LabourDetailsScreen(id: id);
          },
        ),
        GoRoute(
          path: '/farm-labour/register/info',
          name: 'farmLabourRegister',
          builder: (context, state) => const LabourRegistrationScreen(),
        ),
        GoRoute(
          path: '/farm-labour/my-group',
          name: 'farmLabourMyGroup',
          builder: (context, state) => const MyLabourGroupScreen(),
        ),
        GoRoute(
          path: '/farm-machinery',
          name: 'farmMachineryHome',
          builder: (context, state) => const FarmMachineryHomeScreen(),
        ),
        GoRoute(
          path: '/farm-machinery/location',
          name: 'farmMachineryLocation',
          builder: (context, state) {
            final next = state.uri.queryParameters['next'] ?? '/farm-machinery/list';
            return LocationSelectorScreen(nextRoute: next);
          },
        ),
        GoRoute(
          path: '/farm-machinery/list',
          name: 'farmMachineryList',
          builder: (context, state) => const MachineryListScreen(),
        ),
        GoRoute(
          path: '/farm-machinery/details/:id',
          name: 'farmMachineryDetails',
          builder: (context, state) {
            final id = state.pathParameters['id']!;
            return MachineryDetailsScreen(id: id);
          },
        ),
        GoRoute(
          path: '/farm-machinery/provider/register',
          name: 'farmMachineryProviderRegister',
          builder: (context, state) => const ProviderRegistrationScreen(),
        ),
        GoRoute(
          path: '/farm-machinery/provider/dashboard',
          name: 'farmMachineryProviderDashboard',
          builder: (context, state) => const ProviderDashboardScreen(),
        ),
        GoRoute(
          path: '/farm-machinery/provider/add-machine',
          name: 'farmMachineryProviderAddMachine',
          builder: (context, state) => const AddMachineScreen(),
        ),

        // Agri Bazaar Routes (Managed Sourcing & Supply)
        GoRoute(
          path: '/crop-buying-selling',
          name: 'cropBuyingSellingHome',
          builder: (context, state) => const CropBuyingSellingHomeScreen(),
        ),
        GoRoute(
          path: '/crop-buying-selling/list-crop',
          name: 'listCrop',
          builder: (context, state) => const ListCropScreen(),
        ),
        GoRoute(
          path: '/crop-buying-selling/find-buyers',
          name: 'findBuyers',
          builder: (context, state) => const FindBuyersScreen(),
        ),
        GoRoute(
          path: '/crop-buying-selling/buyer-details/:id',
          name: 'buyerDetails',
          builder: (context, state) {
            final id = state.pathParameters['id']!;
            return BuyerDetailsScreen(reqId: id);
          },
        ),
        GoRoute(
          path: '/crop-buying-selling/find-crops',
          name: 'findCrops',
          builder: (context, state) => const FindCropsScreen(),
        ),
        GoRoute(
          path: '/crop-buying-selling/post-requirement',
          name: 'postRequirement',
          builder: (context, state) => const PostRequirementScreen(),
        ),
        GoRoute(
          path: '/crop-buying-selling/crop-details/:id',
          name: 'cropDetails',
          builder: (context, state) {
            final id = state.pathParameters['id']!;
            return CropDetailsScreen(listingId: id);
          },
        ),

        // Farm Records — digital record book (offline, picture + voice first)
        GoRoute(
          path: '/farm-records',
          name: 'farmRecords',
          builder: (context, state) => const FarmRecordsHomeScreen(),
        ),
        GoRoute(
          path: '/farm-records/voice',
          name: 'farmRecordsVoice',
          builder: (context, state) => const VoiceRecordScreen(),
        ),
        GoRoute(
          path: '/farm-records/farm',
          name: 'farmRecordsMyFarm',
          builder: (context, state) => const MyFarmScreen(),
        ),
        GoRoute(
          path: '/farm-records/field/new',
          name: 'farmRecordsAddField',
          builder: (context, state) => const AddFieldScreen(),
        ),
        GoRoute(
          path: '/farm-records/field/:id',
          name: 'farmRecordsField',
          builder: (context, state) =>
              FieldDetailScreen(fieldId: state.pathParameters['id']!),
        ),
        GoRoute(
          path: '/farm-records/field/:id/season',
          name: 'farmRecordsNewSeason',
          builder: (context, state) =>
              AddFieldScreen(existingFieldId: state.pathParameters['id']!),
        ),
        GoRoute(
          path: '/farm-records/add/:kind',
          name: 'farmRecordsAdd',
          builder: (context, state) {
            final kindName = state.pathParameters['kind'];
            final kind = RecordKind.values.firstWhere(
              (k) => k.name == kindName,
              orElse: () => RecordKind.expense,
            );
            final extra = state.extra;
            return AddRecordScreen(
              kind: kind,
              fieldId: state.uri.queryParameters['field'],
              prefill: extra is FarmRecord ? extra : null,
              editing: state.uri.queryParameters['edit'] == '1',
            );
          },
        ),
        GoRoute(
          path: '/farm-records/reports',
          name: 'farmRecordsReports',
          builder: (context, state) => const ReportsScreen(),
        ),

      ],
    ),
  ],
);
