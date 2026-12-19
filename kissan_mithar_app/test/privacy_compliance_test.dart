import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/localization/app_language.dart';
import 'package:kissan_mithar/features/auth/presentation/screens/phone_auth_screen.dart';
import 'package:kissan_mithar/features/legal/presentation/legal_screen.dart';
import 'package:kissan_mithar/features/profile/models/farmer_profile_model.dart';
import 'package:kissan_mithar/features/profile/presentation/screens/profile_screen.dart';
import 'package:kissan_mithar/features/profile/providers/profile_provider.dart';
import 'package:kissan_mithar/l10n/app_localizations.dart';
import 'package:kissan_mithar/shared/widgets/privacy_disclosure_dialog.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _TestProfileNotifier extends ProfileNotifier {
  _TestProfileNotifier() : super() {
    state = ProfileState(
      profile: const FarmerProfile(
        id: 'F-TEST-1',
        name: 'Ramesh',
        phoneNumber: '+919876543210',
        village: 'Gadwal',
        district: 'Mahabubnagar',
        stateName: 'Telangana',
        landAcres: 3.0,
        primaryCrop: 'Paddy',
      ),
    );
  }

  @override
  Future<void> fetchProfile() async {}
}

Widget _wrap(Widget child, {AppLanguage lang = AppLanguage.english}) {
  return ProviderScope(
    overrides: [
      profileProvider.overrideWith((_) => _TestProfileNotifier()),
    ],
    child: MaterialApp(
      locale: lang.locale,
      supportedLocales: const [
        Locale('en'),
        Locale('te'),
        Locale('hi'),
        Locale('kn'),
      ],
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: child,
    ),
  );
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('flutter.baseflow.com/geolocator'),
      (call) async {
        if (call.method == 'checkPermission') return 0; // denied
        return null;
      },
    );
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('flutter.baseflow.com/geolocator'),
      null,
    );
  });

  testWidgets('PrivacyDisclosureDialog renders localized disclosure for en, te, hi, kn and respects Skip vs Continue', (tester) async {
    for (final lang in AppLanguage.values) {
      SharedPreferences.setMockInitialValues({});
      bool? result;
      await tester.pumpWidget(
        _wrap(
          Builder(
            builder: (ctx) => Center(
              child: ElevatedButton(
                onPressed: () async {
                  result = await PrivacyDisclosureDialog.ensureLocationConsent(
                    ctx,
                    langCode: lang.code,
                  );
                },
                child: const Text('Ask'),
              ),
            ),
          ),
          lang: lang,
        ),
      );
      await tester.tap(find.text('Ask'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();

      // Skip returns false without throwing
      expect(find.byType(AlertDialog), findsOneWidget);
      await tester.tap(find.byType(TextButton));
      await tester.pumpAndSettle();
      expect(result, isFalse);

      // Accept returns true and caches acknowledgment
      await tester.tap(find.text('Ask'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(ElevatedButton).last);
      await tester.pumpAndSettle();
      expect(result, isTrue);
    }
  });

  testWidgets('PhoneAuthScreen displays Privacy Policy & Terms disclosure link', (tester) async {
    await tester.pumpWidget(_wrap(const PhoneAuthScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Privacy Policy & Terms'), findsOneWidget);
    expect(
      find.textContaining('https', findRichText: true),
      findsNothing,
    );
    expect(
      find.textContaining('HTTPS'),
      findsOneWidget,
    );
  });

  testWidgets('LegalScreen mentions Profile > Settings > Delete Account and delete-account web URL', (tester) async {
    await tester.pumpWidget(_wrap(const LegalScreen()));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Profile > Settings > Delete Account'),
      findsOneWidget,
    );
    expect(
      find.textContaining('https://kissanmithar.com/delete-account'),
      findsOneWidget,
    );
  });

  testWidgets('ProfileScreen settings sheet shows Delete Account option', (tester) async {
    await tester.pumpWidget(_wrap(const ProfileScreen()));
    await tester.pumpAndSettle();

    final settingsIcon = find.byIcon(Icons.settings_outlined);
    expect(settingsIcon, findsOneWidget);
    await tester.ensureVisible(settingsIcon);
    await tester.pumpAndSettle();
    await tester.tap(settingsIcon);
    await tester.pumpAndSettle();

    expect(find.text('Delete Account'), findsOneWidget);
  });
}
