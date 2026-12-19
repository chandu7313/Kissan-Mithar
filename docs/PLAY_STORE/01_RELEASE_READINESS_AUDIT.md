# Kissan Mithar — Google Play Production Release Readiness Audit

**Company:** Kissan Mithar Private Limited  
**Application Name:** Kissan Mithar *(Note: "KM 360" is the AI farming assistant service inside the app, not the application name)*  
**Website:** https://kissanmithar.com  
**Initial Operational Coverage:** Mahabubnagar district, Telangana, India  
**Audit Date:** 2026-12-18  
**Audit Scope:** Read-only full-stack inspection of mobile frontend, Android build/manifest, backend microservices, infrastructure, web legal pages, store listing drafts, CI/CD workflows, and test suites. No production code was modified during this audit.

---

## Executive Verdict

**Release Status: NOT READY FOR PRODUCTION RELEASE (HOLD — Multiple Policy, Security & Functional Blockers)**

While the core onboarding journey (4-language selection, Fast2SMS phone OTP authentication, voice-guided name extraction, GPS/mandal/village selection, KM 360 AI assistant, orchard planning, and offline-first farm records) is genuinely implemented against live AWS microservices, **the application currently cannot pass Google Play review or security/policy compliance** due to several critical blockers:

1. **No Upload Signing Config:** `key.properties` and release keystore (`.jks`/`.keystore`) do not exist; release builds silently sign with the `debug` certificate.
2. **No Account Deletion (In-App or Web URL):** Neither `identity-service` nor the Flutter `ProfileScreen` provides account deletion, directly violating Google Play's App Account Deletion policy and contradicting the app's own `LegalScreen` (which tells farmers they can delete via `Profile > Settings`).
3. **Secrets & API Keys Bundled in App Binary / Git:** `.env` (containing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WEATHER_API_KEY`, `CLOUDINARY_*`) is declared as a Flutter asset in `pubspec.yaml` and packaged verbatim inside the APK/AAB, and `com.google.android.geo.API_KEY` is hardcoded in `AndroidManifest.xml`.
4. **Unauthenticated Backend Mutating Endpoints:** `DELETE /api/agri-bazaar/listings/:id`, `DELETE /api/agri-bazaar/requests/:id`, and `POST /api/uploads/audio` allow unauthenticated callers to delete listings/requests or upload media.
5. **Broken Push & Stubbed Local Notifications + Restricted Permission:** The app declares `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, and `RECEIVE_BOOT_COMPLETED`, but has **no `firebase_messaging` SDK or `google-services.json`**, sends synthetic `'fcm_km_android_...'` tokens to the backend, never triggers the OS notification permission prompt, and stubs `LocalNotificationService` with `debugPrint`.
6. **Severe Store Listing & Naming Mismatches + Trademark Risk:**
   - `AndroidManifest.xml` uses `android:label="Kisan Mithar"` (single `s`), whereas the company (`Kissan Mithar Private Limited`), domain (`kissanmithar.com`), and package ID (`com.kissanmithar.app`) use `Kissan Mithar`.
   - `play_store_listing/*.md` advertises unimplemented/mocked or inaccurate capabilities (`100% Offline Ready`, `live video calls`, `Government Subsidies & Schemes Guide`, `< 18 MB` size vs actual **137 MB** APK / **75 MB** raw assets).
   - `trademark/TM-A-draft.md` documents **High-risk registered trademark conflicts** (`KisanMitra` / `Kisan Mitra`) across Classes 9, 42, and 44.
7. **Mock / Unwired Feature Modules & Failing Tests:** `farm_labour`, `farm_machinery`, `videos`, `downloads`, and parts of `activity` / `crop_buying_selling` / `home` rely on hardcoded mock data, and the live Flutter test suite currently fails **16 of 321 tests** (CI ignores failures via `continue-on-error: true`).

---

## 1. Current State (Architecture & Technical Inventory)

### 1.1 Mobile Framework & SDK Versions
- **Framework:** **Flutter** (not native Android/Kotlin, React Native, or Expo), located in `kissan_mithar_app/`.
- **Flutter SDK:** `3.41.6` (`stable` channel) / Dart `^3.11.4` (`kissan_mithar_app/pubspec.yaml`, `/opt/homebrew/share/flutter/bin/cache/flutter.version.json`).
- **App Entry Point:** `kissan_mithar_app/android/app/src/main/kotlin/com/kissanmithar/app/MainActivity.kt` (`FlutterActivity`).

### 1.2 Android Build, Gradle & Signing Configuration
- **Gradle Wrapper:** Gradle `8.14` (`kissan_mithar_app/android/gradle/wrapper/gradle-wrapper.properties`).
- **AGP / Kotlin Plugins:** `com.android.application` `8.11.1`, `org.jetbrains.kotlin.android` `2.2.20` (`kissan_mithar_app/android/settings.gradle.kts`).
- **Application & Package ID:** `applicationId = "com.kissanmithar.app"`, `namespace = "com.kissanmithar.app"` (`kissan_mithar_app/android/app/build.gradle.kts`).
- **SDK Levels (via `FlutterExtension.kt`):**
  - `compileSdk`: `flutter.compileSdkVersion` → **36**
  - `targetSdk`: `flutter.targetSdkVersion` → **36**
  - `minSdk`: **24** (Android 7.0)
  - `ndkVersion`: `"28.2.13676358"`
  - Java/Kotlin Compatibility: **Java 17**
- **Versioning:** `version: 1.0.0+1` (`versionCode = 1`, `versionName = "1.0.0"`).
- **Build Types / Variants:** Only standard `debug` and `release` buildTypes (no `staging`/`prod` productFlavors).
  - `release` enables `isMinifyEnabled = true`, `isShrinkResources = true`, and `proguard-rules.pro`.
  - **Signing Fallback:** `build.gradle.kts` checks `rootProject.file("key.properties")`; when absent, it falls back to `signingConfigs.getByName("debug")`. **Neither `key.properties` nor any `.jks`/`.keystore` exists locally.**
- **Existing Binary Output:** `kissan_mithar_app/build/app/outputs/flutter-apk/app-release.apk` is **137 MB** (no `.aab` has been built; raw bundled `kissan_mithar_app/assets/` totals **75 MB**: `images/` 46 MB, `fruits/` 24 MB, `voice/` 2.6 MB, `fonts/` 1.9 MB, with single uncompressed PNGs such as `assets/fruits/guava.png` at 12 MB and `assets/images/borewell.png` at 7.9 MB).

### 1.3 `AndroidManifest.xml` & Network Security
File: `kissan_mithar_app/android/app/src/main/AndroidManifest.xml`
- `android:label="Kisan Mithar"` *(mismatches requested `Kissan Mithar`)*.
- `android:allowBackup="false"`, `android:supportsRtl="true"`.
- `android:networkSecurityConfig="@xml/network_security_config"` (`res/xml/network_security_config.xml`): enforces `cleartextTrafficPermitted="false"` globally, permitting HTTP only for `127.0.0.1`, `10.0.2.2`, and `localhost`.
- **Declared Permissions (12 total):**
  - Network: `INTERNET`, `ACCESS_NETWORK_STATE`
  - Camera / Audio: `CAMERA`, `RECORD_AUDIO` (`hardware.camera` & `autofocus` marked `required="false"`)
  - Storage: `READ_MEDIA_IMAGES`, `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`)
  - Location: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`
  - Notifications / Alarms: `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`, `VIBRATE`
- **Queries (`<queries>`):** `android.speech.RecognitionService`, `PROCESS_TEXT`, `android.intent.action.DIAL` (`tel:`).
- **Maps API Key:** `com.google.android.geo.API_KEY` is hardcoded directly in `AndroidManifest.xml` (`AIzaSyCFSUOegnohwOPzNiRFbBb6-xfXRKGfaWY`).

### 1.4 Dependencies & Third-Party SDKs (`kissan_mithar_app/pubspec.yaml`)
- **State / Routing / Storage:** `flutter_riverpod`, `go_router`, `flutter_dotenv`, `flutter_secure_storage`, `shared_preferences`, `path_provider`.
- **Networking / Auth / Backend SDK:** `dio`, `http`, `connectivity_plus`, `supabase_flutter`.
- **Location & Maps:** `geolocator`, `google_maps_flutter`.
- **Audio, Voice & Media:** `flutter_tts`, `speech_to_text`, `record`, `audioplayers`, `image_picker`, `file_picker`, `video_player`, `permission_handler`, `share_plus`, `url_launcher`, `fl_chart`.
- **Missing Firebase Client SDKs:** `firebase_core` and `firebase_messaging` are **not** in `pubspec.yaml`, and `android/app/google-services.json` is **absent**.
- **Bundled `.env` Asset:** Line 73 lists `- .env` under `flutter.assets`.

### 1.5 Backend Services, Authentication & Endpoints
- **Production API Endpoint:** `EnvConfig.apiBaseUrl` defaults to `https://api.kissanmithar.com/api` (`kissan_mithar_app/lib/core/config/env_config.dart`, `.env`).
- **Infrastructure (`template.yaml`):** AWS SAM serverless stack (`ap-southeast-2`) comprising AWS HTTP API Gateway + 9 containerized Lambda functions (`api-gateway`, `identity-service`, `field-service`, `marketplace-service`, `agricultural-ai-service`, `media-service`, `notification-service`, `analytics-service`, `km360-ml` Python service), PostgreSQL/Prisma DB (`DATABASE_URL`/`DIRECT_URL`), Amazon SQS (`BroadcastQueue` + DLQ), private S3 `VoiceBucket`, and optional Upstash Redis.
- **Phone OTP & Auth (`services/identity-service`):**
  - Primary farmer flow uses `POST /auth/send-phone-otp`, `POST /auth/verify-phone-otp`, `POST /auth/refresh`, `POST /auth/logout`.
  - Production SMS delivery uses **Fast2SMS** (`SMS_PROVIDER=FAST2SMS` via `otp_api`, `dlt`, or `otp_route` in `sms.service.ts`), falling back to `UnavailableOtpSender` in production if unconfigured (no OTP leakage).
  - Supports `AUTH_TEST_NUMBERS` (`<10-digit>:<6-digit>`) for Google Play review without sending SMS (tags test logins `DEMO`/`TEST_NUMBER`), and `AUTH_FIXED_OTP`.
  - Legacy Firebase endpoint (`/auth/verify` / `/auth/login`) rejects `MOCK_FIREBASE_AUTH` in `NODE_ENV=production`.
  - Mobile tokens (`accessToken`, `refreshToken`, `accessExpiresAt`) are persisted in `FlutterSecureStorage` (`SecureSessionStore`, key `km_session_v1`) with auto-refresh in `NetworkClient`.

### 1.6 Legal, Privacy, Company Details & Store Assets
- **In-App Legal Screen (`kissan_mithar_app/lib/features/legal/presentation/legal_screen.dart`):**
  - Hardcoded English text only; reachable via `Profile > Settings > Privacy Policy & Terms` (`/legal`). Not linked from onboarding/login screens.
  - States support email `info@kissanmithar.com` and claims: *"You may request complete erasure of your account, land surveys, and consultation history at any time by contacting info@kissanmithar.com or through Profile > Settings."* (No deletion option exists in `Profile > Settings`.)
- **Website Company & Legal Config (`web/src/config/company.ts`, `web/src/data/legalContent.ts`, `web/src/pages/public/LegalPage.tsx`):**
  - Privacy Policy & Terms live at `/privacy` (`/privacy-policy`) and `/terms` (`/terms-of-use`), written under India's **DPDP Act, 2023**, naming Grievance Officer (`Ranjith`, `info@kissanmithar.com`, `+91 93926 99963`).
  - `web/src/config/company.ts` still leaves `cin: ''`, `incorporationDate: ''`, and `registeredOffice: 'Gadwal, Telangana, India'`, even though `trademark/TM-A-draft.md` records MCA incorporation details (`CIN: U46909TS2026PTC227004`, `02/12/2026`, `H No 392 A, Ghattu Mandal, Gorlakhan Doddi Village, Gadwal-509129, Telangana`) and explicitly warns `company.ts` must be updated.
  - Website has **no `/delete-account` or `/account-deletion` page/workflow**.
  - `COMPANY.appDownloadUrl` still points to a Google Drive APK link (`https://drive.google.com/uc?export=download&id=14oWY_oUXr10GmxHMWOVNNNSXOajpIxRl`).
- **Store Listing Drafts (`play_store_listing/{README,en_US,te_IN,hi_IN,kn_IN}.md`):**
  - Text-only markdown drafts exist; **no graphic assets** (512×512 PNG icon, 1024×500 Feature Graphic, or phone screenshots) exist in `play_store_listing/`.
  - Contact email mismatch: `play_store_listing/README.md` uses `support@kissanmithar.com`, whereas `LegalScreen` and `company.ts` use `info@kissanmithar.com`.
  - Contains inaccurate feature claims and Telugu spelling error (`క్రిసాన్ మిత్ర` in `en_US.md` line 13).

### 1.7 CI/CD & Testing Baseline
- **GitHub Actions (`.github/workflows/ci-cd.yml`):**
  - Deploys changed backend microservices & React web app to AWS via SAM (`deploy-changed-services`, `deploy-full-stack`).
  - `test-flutter` runs `flutter analyze` and `flutter test`, **but marks `flutter test` with `continue-on-error: true`** (`# (non-blocking for stale UI tests)`). No Android `.aab`/`.apk` build or Play deployment job exists.
- **Test Inventory & Observed Results:**
  - **Backend (`services/*/test/`):** 34 `.test.ts` files across all 8 Node services (`agricultural-ai-service`: 19, `identity-service`: 6, `api-gateway`: 3, `field-service`: 2, `analytics-service`: 1, `marketplace-service`: 1, `media-service`: 1, `notification-service`: 1). *(Not executed in this audit.)*
  - **Flutter (`kissan_mithar_app/test/`):** 24 `.dart` files. Executed live on 2026-12-18:
    - `flutter analyze --no-pub`: **66 issues** (warnings & deprecated API infos; 0 compile errors).
    - `flutter test --no-pub`: **305 passed, 16 failed** across 6 test files:
      - `test/home_screen_test.dart` (1 failure)
      - `test/weather_test.dart` (2 failures)
      - `test/connection_banner_test.dart` (2 failures)
      - `test/profile_test.dart` (5 failures)
      - `test/notifications_test.dart` (2 failures)
      - `test/home_service_names_test.dart` (4 failures: `en`, `te`, `hi`, `kn`)

---

## 2. Application Functionality Audit (Feature Inventory & Classification)

### Classification Summary

| Feature / Area | Classification | Backend / API Integration | Current Implementation Notes & Gaps |
|---|---|---|---|
| **Farmer Registration & Phone OTP** | **2. Implemented — External Validation** | Real (`identity-service`: `/auth/send-phone-otp`, `/auth/verify-phone-otp`, `/auth/refresh`) | Full login, JWT + refresh token in `FlutterSecureStorage`, logged-out routing to `/language`. Requires external validation of live **Fast2SMS** delivery (`SMS_API_KEY` + template/DLT config) & Play review `AUTH_TEST_NUMBERS`. |
| **Language Selection** | **1. Fully Implemented & Tested** | Real (`identity-service` `languageCode` persistence) | Works offline/online across `en`, `te`, `hi`, `kn` with voice intro/selection MP3 prompts (`LanguageSelectScreen`). Covered by passing session/onboarding/voice tests. |
| **4-Language Localization (`te`, `en`, `hi`, `kn`)** | **3. Partially Implemented** | Backend AI prompts support 4 languages | `app_en/hi/te.arb` have 345 keys, **but `app_kn.arb` has 335 (10 missing keys)**. Secondary modules (`videos`, `legal`, `expert_portal`, `farm_labour`, `farm_machinery`, `crop_buying_selling`, `disease_help`, `fertilizer_guide`) + parts of `home`/`profile` contain hardcoded English text. `home_service_names_test.dart` fails all 4 languages. |
| **Voice-Guided Onboarding & Name Extraction** | **2. Implemented — External Validation** | Real (`agricultural-ai-service`: `/ai/name`, `/ai/voice/*`; `identity-service`: `/farmers/me/onboarding`) | Mic capture (`record`), backend STT + Gemini extraction, voice confirmation, and typed fallback work cleanly (`onboarding_test.dart` / `voice_library_test.dart` pass). Needs live validation with noisy rural audio; all 128 bundled MP3 clips in `assets/voice/manifest.json` remain `"approval": "pending"`. |
| **GPS Location** | **2. Implemented — External Validation** | Real (`field-service`: `/geo/locate`, `/geo/districts|mandals|villages`; `identity-service`: `/farmers/me/location`) | Uses `geolocator` + backend Google Geocoding + Telangana district/mandal/village hierarchy (`location_step_test.dart` passes). **Gap:** `LocationSelectorScreen` (used by `/weather/location`, `/farm-machinery/location`) stores `'Unknown'` for mandal/district/state on manual map taps. |
| **KM 360 AI Assistant** | **2. Implemented — External Validation** | Real (`agricultural-ai-service`: `/ai/chat`, `/ai/transcribe`, `/ai/speak`, `/ai/sessions*`; `km360-ml`) | Supports text, voice, and leaf photo input, structured recommendations, action cards, and `flutter_tts` fallback (`km360_*_test.dart` pass). Requires live external validation of Gemini/Groq/ML accuracy, latency, and quota under prod keys. |
| **Crop Services (`orchard_planning`, `farm_records`)** | **2. Implemented — External Validation** *(Orchard)* / **1** *(Farm Records)* | Real (`agricultural-ai-service`: `/orchard-requests*`; `field-service`: `/farm-records/me`) | `orchard_planning` submits real requests & renders tracker/report (`orchard_*_test.dart` pass), though guided flow L821 links a Cloudinary sample video. `farm_records` works offline-first and syncs to `/farm-records/me`. **Bug:** `OfflineSyncService` posts drafts to `/api/orchard-requests` (doubled `/api/api/` prefix against `EnvConfig.apiBaseUrl`). |
| **Soil & Fertilizer Services (`fertilizer_guide`)** | **3. Partially Implemented** | Real (`agricultural-ai-service`: `/fertilizer-requests*`, `/catalog`) | Submits to backend, **but** defaults coordinates to Gadwal (`16.2272, 77.8012`), uses hardcoded English body copy, and **silently submits local device file paths** to the backend if Cloudinary upload fails. |
| **Disease Diagnosis (`disease_help`)** | **3. Partially Implemented** | Real (`agricultural-ai-service`: `/disease-requests*`, `/catalog`) | Submits requests to backend + voice description, **but** uses hardcoded English body copy and **silently sends local device file paths** when Cloudinary upload fails. |
| **Weather Information (`weather`)** | **3. Partially Implemented** | Real (`agricultural-ai-service`: `/weather` via Open-Meteo) + direct OWM fallback | Uses backend Open-Meteo forecast; if backend fails, Flutter falls back to OpenWeatherMap current weather (key bundled in `.env`) **plus synthetic hardcoded hourly/15-day/rainfall curves**. `weather_test.dart` has 2 failing tests. |
| **Expert Consultations (`consultation`, `expert_consultation`, `expert_portal`)** | **3. Partially Implemented** | Real (`field-service`: `/consultations*`; `agricultural-ai-service`: `?viewAsExpert=true`) | `features/consultation` creates & lists real bookings (though `toggleConsultationReminder` is a no-op and media fallback inserts an Unsplash URL). No live in-app video/VoIP call SDK exists despite Play Store text claiming *"live video calls"*. `features/expert_consultation/book_expert_screen.dart` is an unrouted fake modal. `ProfileScreen` exposes `Expert Dashboard` (`/expert-portal`) in farmer Settings. |
| **Agri Bazaar & Procurement (`crop_buying_selling`, Home Mandi Card)** | **3. Partially Implemented** | Real (`marketplace-service`: `/agri-bazaar/*`, `/mandi-prices`) | Browse listings/requests call live APIs, **but silently substitute hardcoded mock listings/requests whenever API returns empty `[]` or errors**. `getMyCropListings` / `getMyBuyerRequirements` never query the backend. Creating a listing/request returns `true` even on API failure. Home screen Mandi card hardcodes `Cotton ₹6,850` & `Paddy ₹2,320` instead of calling `/mandi-prices`. |
| **Farmer Profile (`profile`, `downloads`)** | **3. Partially Implemented (BLOCKER)** | Real (`identity-service`: `/farmers/me`) | `GET/PATCH /farmers/me` and Cloudinary avatar upload are real. **Missing Account Deletion.** `ProfileScreen` has broken `Remove Photo`, no-op `Clear all cache`, hardcoded `'1'`/`'3'` badges, and `'FARMER-RAM-001'` mock default. `DownloadsScreen` is **100% static mock** (`_mockDownloads`). 5 failures in `profile_test.dart`. |
| **Notifications (`notifications`, `LocalNotificationService`)** | **3. Partially Implemented (BLOCKER)** | Backend ready (`notification-service` + SQS + Firebase Admin); Mobile **broken/stubbed** | Flutter has no `firebase_messaging` or `google-services.json`, generates a fake FCM token, skips OS `POST_NOTIFICATIONS` permission prompt, stubs `LocalNotificationService` with `debugPrint`, and shows 5 hardcoded mock notifications on failure. 2 failures in `notifications_test.dart`. |
| **Labour Services (`farm_labour`)** | **4. Planned / UI Prototype Only (Not Implemented E2E)** | Backend endpoints exist (`/labour-requests`, `/labour-groups`) | Flutter UI makes **zero API calls** (`labourGroupsProvider` serves 3 hardcoded mocks; registration explicitly comments `// In a real app, you would make an API call here`). **Do NOT advertise as live.** |
| **Machinery Services (`farm_machinery`)** | **4. Planned / UI Prototype Only (Not Implemented E2E)** | Backend endpoints exist (`/machinery`, staff-gated) | Flutter UI makes **zero API calls** and reads exclusively from `mockMachinesProvider` (3 fake machines). **Do NOT advertise as live.** |
| **Other Modules (`activity`, `videos`, `splash`)** | `splash`: **1**; `activity`: **3**; `videos`: **4** | `activity` partially real (`/orchard-requests`); `videos` none | `activity` Card 2 hardcodes `'Call with Dr. Rajesh Deshmukh • Tomorrow, 10:00 AM'`. `videos_screen.dart` is 100% static mock Unsplash cards whose play buttons & filters do nothing. |

> **Store Claim Warning:** Do **not** advertise Labour booking, Machinery booking, Training Videos, Offline PDF Downloads, 100% Offline Readiness, Live In-App Video Calls, or a dedicated Government Subsidies module in the initial Google Play Store listing unless wired to live verified backends and audited before submission.

---

## 3. Google Play Compliance, Build & Security Audit

### 3.1 Compliance Matrix

| Requirement | Current State in Repo | Compliance Status | Required Action |
|---|---|---|---|
| **Android Target API** | `compileSdk = 36`, `targetSdk = 36`, `minSdk = 24` | **Compliant** *(exceeds Google Play's API 35 target requirement for new apps)* | Explicitly verify `compileSdk`/`targetSdk` behavior on Android 15/16 devices (edge-to-edge, photo picker, media permissions). |
| **Application ID** | `com.kissanmithar.app` in `build.gradle.kts` & `play_store_listing/README.md` | **Compliant** | Verify package ownership in Play Console before creating the app entry (immutable once published). |
| **App Signing & AAB** | `build.gradle.kts` falls back to `debug` signing when `key.properties` is absent; no upload keystore exists; no `.aab` tested | **BLOCKER** | Generate dedicated upload keystore (`keytool`), create local/CI-secret `key.properties`, enroll in **Play App Signing**, and build/test `flutter build appbundle --release`. |
| **Android Permissions** | Declares `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `READ_MEDIA_IMAGES`, `READ_EXTERNAL_STORAGE` (maxSdk 32), `CAMERA`, `RECORD_AUDIO`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS` | **NON-COMPLIANT / HIGH RISK** | Remove unused `SCHEDULE_EXACT_ALARM` and `RECEIVE_BOOT_COMPLETED` (Google restricts exact-alarm use to calendar/alarm apps). Migrate `image_picker` to Android Photo Picker so `READ_MEDIA_IMAGES` can be removed (avoiding Play Photo/Video permission declaration rejection). Wire real `permission_handler` runtime requests for `POST_NOTIFICATIONS`, `CAMERA`, `RECORD_AUDIO`, and `LOCATION` with in-app rationale dialogs. |
| **Privacy Policy** | Hosted path `https://kissanmithar.com/privacy` (`LegalPage.tsx`) + in-app `LegalScreen`; mentions DPDP Act 2023 | **PARTIAL / INCONSISTENT** | Align contact email (`info@kissanmithar.com` vs `support@kissanmithar.com`), remove false claim in `LegalScreen` (or implement deletion in `Profile > Settings`), update `web/src/config/company.ts` with MCA CIN (`U46909TS2026PTC227004`), incorporation date (`2026-12-02`), and registered office, and add Privacy/Terms link on login/onboarding screens. Verify `https://kissanmithar.com/privacy` is publicly live (HTTP 200) and does not mention unreleased features or inaccurate storage claims. |
| **Account Deletion (In-App + Web)** | Completely **missing** in `ProfileScreen`, `identity-service`, and `kissanmithar.com` | **CRITICAL BLOCKER** | Google Play mandates both: (1) an in-app flow (`Profile > Settings > Delete Account` with confirmation + backend cascade/anonymization of farmer record, sessions, tokens, devices, S3 voice clips, Cloudinary assets), AND (2) a **public web URL** (e.g., `https://kissanmithar.com/delete-account`) linked in Play Console Data Safety where users can request deletion without reinstalling the app. |
| **Data Safety Declaration** | Not yet filled in Play Console; actual collection includes phone number, farmer name, GPS coords, farm/crop/soil records, leaf/land photos, voice audio, device/FCM tokens, app usage/diagnostics | **MISSING** | Complete Play Console Data Safety form accurately covering all collected & shared data (phone/name/location/photos/audio/app activity), third-party processors (AWS, Cloudinary, Google Maps/Geocoding, Gemini/Groq, Fast2SMS, Supabase if initialized, Open-Meteo/OWM), encryption in transit (HTTPS), and user-initiated deletion. Either disable unused `supabase_flutter` initialization or include it if kept. |
| **App Access / Reviewer Credentials** | Backend `identity-service` supports `AUTH_TEST_NUMBERS` (`<10-digit>:<6-digit>`) bypassing SMS; no fixed test credentials documented for reviewers | **ACTION REQUIRED** | Configure a dedicated non-real review credential in AWS SAM (`AuthTestNumbers`) + pre-populate realistic Mahabubnagar farmer sample data for that account, and supply exact login steps + OTP in Play Console *App Access* instructions. Ensure the test account respects OTP/token flow cleanly. |
| **Content Rating (IARC)** | Draft says `Everyone (PEGI 3 / 3+)` in `play_store_listing/README.md` | **MISSING** | Complete IARC questionnaire in Play Console; disclose user-generated listings/chat (`Agri Bazaar`, `KM 360`) and agricultural advisory disclaimers. |
| **Target Audience** | Privacy Policy/Terms restrict service to **18+**, farmers/landowners (`legalContent.ts`) | **MISSING** | Declare target age group **18 and over** in Play Console *Target Audience and Content* so "Designed for Families" / Children's policies are not triggered unintentionally. |
| **Ads Declaration** | No ad network SDKs (`google_mobile_ads`, etc.) in `pubspec.yaml` | **READY TO DECLARE** | Declare **"No, my app does not contain ads"** in Play Console. Verify no third-party SDK pulls ad identifiers (`AD_ID`); if none do, keep `AD_ID` absent from merged manifest. |
| **Store Listing & Graphics** | Markdown drafts in `play_store_listing/` only (`en-US`, `te-IN`, `hi-IN`, `kn-IN`); **zero graphics/screenshots exist**; copy makes false feature & size claims | **BLOCKER** | Unify brand spelling (`Kissan Mithar` everywhere), fix Telugu typos, remove unimplemented claims (`live video calls`, `100% Offline Ready`, `Government Subsidies Guide`, `< 18 MB`), accurately scope v1 to **KM 360 AI advisory, Orchard planning, Farm Records, Soil/Fertilizer & Disease help, Weather, Consultation booking, and Agri Bazaar (Mahabubnagar district)**, and create required 512×512 PNG icon, 1024×500 Feature Graphic, and 4–8 phone screenshots per language. |
| **Intellectual Property & Brand** | `trademark/TM-A-draft.md` flags **HIGH RISK** marks (`KisanMitra` / `Kisan Mitra` registered by Lord's Mark Industries Pvt Ltd in Class 44 and Bighaat Agro Pvt Ltd in Classes 9 & 42; `Lifeline (Kisan Mitra)` in Class 9); TM-A not yet filed | **HIGH LEGAL RISK** | Obtain formal IP/trademark counsel clearance on `Kissan Mithar` (especially Class 9 mobile software) and consider pairing the word mark with a distinctive logo/device mark before scaling Play Store distribution, to avoid Play Store trademark takedowns. Ensure `AndroidManifest.xml` label matches `Kissan Mithar` consistently. |
| **Third-Party SDK Compliance** | Uses `google_maps_flutter`, `geolocator`, `supabase_flutter`, `record`, `speech_to_text`, `flutter_tts`, `image_picker`, `cloudinary` HTTP | **REVIEW NEEDED** | Remove/disable `supabase_flutter` if unused on client (currently initializes from bundled `.env`); lock down Google Maps API key by Android package (`com.kissanmithar.app`) + release SHA-1 fingerprint; ensure third-party OpenWeatherMap key is removed from client and weather runs strictly through backend `/weather`. |
| **Build & Release Config** | `isMinifyEnabled = true`, `isShrinkResources = true`, `proguard-rules.pro` present; **APK = 137 MB**; `.env` bundled as asset | **NEEDS FIXES** | Strip `.env` from `pubspec.yaml` `assets:` (use `--dart-define` / server proxy for non-secret endpoints only); compress **75 MB** of raw PNG/JPG assets (`guava.png` 12 MB, `borewell.png` 7.9 MB) to WebP/optimized resolutions so Play download size stays small (recommended < 50 MB AAB base / split APKs); test `flutter build appbundle --release` with R8 enabled on real Android hardware to ensure no ProGuard/R8 reflection stripping errors (`flutter_tts`, `record`, `fl_chart`, `flutter_secure_storage`, `dart:convert`/JSON). |
| **Play Console Organization & Testing** | Not verified in repo | **OWNER / EXTERNAL ACTION** | Confirm Google Play Developer Account type (**Organization** account for `Kissan Mithar Private Limited` using D-U-N-S number, MCA certificate, website `kissanmithar.com`, and official email — avoids the mandatory **12+ testers for 14 days Closed Testing** gate imposed on personal accounts, though Closed Testing is still strongly advised). |

### 3.2 Security & Privacy Vulnerability Summary

| Severity | Finding | Location | Recommended Fix |
|---|---|---|---|
| **CRITICAL** | `.env` file bundled inside APK/AAB assets (`assets: - .env`), exposing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WEATHER_API_KEY`, `CLOUDINARY_*` to anyone who unzips the APK | `kissan_mithar_app/pubspec.yaml:73`, `kissan_mithar_app/.env` | Remove `- .env` from `pubspec.yaml`; pass non-secret build config (`API_BASE_URL`) via `--dart-define`; route all weather queries strictly through backend `/api/weather` and remove `WEATHER_API_KEY` and Supabase credentials from mobile client. |
| **CRITICAL** | Hardcoded Google Maps API key committed in `AndroidManifest.xml` without visible restriction guarantees | `kissan_mithar_app/android/app/src/main/AndroidManifest.xml:56-58` | Inject key via `manifestPlaceholders` / `local.properties` / CI secrets, **rotate the exposed key**, and restrict the new key in Google Cloud Console to Android package `com.kissanmithar.app` + release SHA-1 fingerprint only. |
| **HIGH** | Unauthenticated `DELETE /api/agri-bazaar/listings/:id` & `DELETE /api/agri-bazaar/requests/:id`: routes use `optionalAuth`, and service ownership check `if (!isAdmin && userId && owner !== userId)` skips verification when `userId` is absent | `services/marketplace-service/src/routes/agriBazaar.routes.ts:228-232,280-284`, `agriBazaar.service.ts:610,1076` | Change those routes (and `PUT`/`PATCH` mutations) to `requireAuth` and always enforce `ownerId === req.user.id` unless staff with `procurement.edit`. |
| **HIGH** | Unauthenticated public media upload endpoint `POST /api/uploads/audio` allows anonymous callers to upload arbitrary audio to Cloudinary/disk | `services/media-service/src/routes/media.routes.ts:7`, `services/api-gateway/src/routes/index.ts:110` | Require `requireAuth` + rate-limiting & payload size/MIME validation on `/uploads/audio`. |
| **HIGH** | Missing Account Deletion API & UI (`LegalScreen` falsely states deletion is available in `Profile > Settings`) | `kissan_mithar_app/lib/features/profile/`, `services/identity-service/src/routes/farmer.routes.ts` | Implement `DELETE /api/farmers/me` (with re-auth OTP/confirmation and cascading DB/S3/session erasure) + UI in `Profile > Settings` + public web deletion request page. |
| **MEDIUM** | Release builds fall back to `debug` keystore if `key.properties` is missing | `kissan_mithar_app/android/app/build.gradle.kts:61-65` | Fail release Gradle builds explicitly if `key.properties` is absent rather than silently signing with debug keys. |
| **MEDIUM** | Hardcoded default `InternalServiceSecret` fallback (`kissan_mithar_prod_internal_secret_2026_rotate`) and `AllowDemoLogin: "true"` in SAM template; individual Lambda Function URLs use `AuthType: NONE` | `template.yaml:44-47,150-155,213+` | Remove default secret value (require parameter at deploy time), set `AllowDemoLogin: "false"` in prod, verify every Lambda validates `x-internal-secret` before trusting `FunctionUrlConfig` calls or remove public Function URLs for internal services. |
| **MEDIUM** | Permissive CORS `*` combined with `credentials: true` across HTTP API & services | `template.yaml:28,163-164`, `services/api-gateway/src/app.ts:53` | Restrict `CorsOrigins` in production to explicit trusted web origins (`https://kissanmithar.com`, etc.). |
| **MEDIUM** | Farmer PII (phone, name, userId, GPS coords, farm records, profile JSON) stored in unencrypted `SharedPreferences`; `ProfileScreen` exposes `Expert Dashboard` link to all farmers | `auth_provider.dart`, `profile_provider.dart`, `farm_records_provider.dart`, `profile_screen.dart:526-534` | Migrate sensitive PII to `FlutterSecureStorage` or encrypted local storage; hide `Expert Dashboard` behind authenticated role checks (`role == 'EXPERT' || role == 'ADMIN'`). |
| **LOW / BUG** | `DiseaseHelpNotifier` & `FertilizerGuideNotifier` submit raw local phone paths on Cloudinary failure; `OfflineSyncService` posts to `/api/orchard-requests` (resolving to `/api/api/orchard-requests`) | `disease_help_provider.dart:137-140`, `fertilizer_guide_provider.dart:157-173`, `offline_sync_service.dart` | Surface explicit upload retry errors instead of storing broken local file paths; fix `OfflineSyncService` path to `/orchard-requests`. |

---

## 4. Prioritized Remediation Roadmap & Ownership

### 4.1 Release Blockers (Must Fix Before First Play Store Submission)

1. **Account Deletion (Policy Blocker):** Implement `DELETE /api/farmers/me` (cascading cleanup of farmer profile, refresh sessions, devices, S3 voice files, and anonymization/retention rules per Indian tax/transaction law), add `Delete Account` confirmation flow in Flutter `Profile > Settings`, and deploy public deletion web page (`https://kissanmithar.com/delete-account`).
2. **Android Signing & AAB Pipeline:** Generate production upload keystore, configure `key.properties` safely (never committed), fail release builds if missing, enroll in Play App Signing, and validate `flutter build appbundle --release` with R8.
3. **Secrets & Key Hygiene:** Remove `.env` from `pubspec.yaml` `assets`, route weather exclusively via backend `/weather`, remove client `SUPABASE_*`/`WEATHER_API_KEY` secrets, rotate & restrict Google Maps API key (`com.kissanmithar.app` + release SHA-1), and remove default internal secret from `template.yaml`.
4. **Permissions & Notifications Alignment:**
   - Either wire real Firebase Cloud Messaging (`firebase_core`, `firebase_messaging`, `google-services.json`, Android OS runtime `POST_NOTIFICATIONS` request via `permission_handler`, real local notification scheduling) **OR** strip `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, and fake `fcm_km_*` token registration until v1.1.
   - Remove `READ_MEDIA_IMAGES` / `READ_EXTERNAL_STORAGE` if `image_picker` works via Android System Photo Picker.
5. **Backend Authorization Fixes:** Enforce `requireAuth` + ownership verification on `DELETE /agri-bazaar/listings/:id`, `DELETE /agri-bazaar/requests/:id`, `PUT`/`PATCH` Bazaar mutations, and `POST /uploads/audio`.
6. **Naming, Store Listing & Unfinished Screens:**
   - Fix `AndroidManifest.xml` `android:label` to `Kissan Mithar`.
   - Hide or clearly remove unimplemented/mocked v1 surfaces (`farm_labour`, `farm_machinery`, `videos`, `downloads`, fake `Activity` card 2, `Expert Dashboard` link in farmer Settings, and silent Agri Bazaar mock fallbacks) so users never see fabricated data or dead buttons.
   - Rewrite `play_store_listing/*.md` accurately (no offline-everything/video-call/subsidy/18 MB misrepresentations) and unify contact email (`info@kissanmithar.com` vs `support@kissanmithar.com`).
7. **Fix Failing Tests & Enforce CI:** Resolve all **16 failing Flutter tests**, fix `app_kn.arb` 10 missing translations, clean up `OfflineSyncService` double `/api` path and local-path media bug, and remove `continue-on-error: true` from `.github/workflows/ci-cd.yml`.

---

### 4.2 Action Ownership Breakdown

#### Owner / Business Actions
- **Google Play Console Account:** Register/verify **Organization** developer account for *Kissan Mithar Private Limited* (D-U-N-S number, MCA COI `U46909TS2026PTC227004`, PAN `AANCK4688A`, domain verification for `kissanmithar.com`).
- **Legal & Trademark Review:** Obtain trademark attorney opinion on `Kissan Mithar` vs registered `KisanMitra` / `Kisan Mitra` conflicts (Classes 9, 42, 44 in `trademark/TM-A-draft.md`), decide standardized support email (`info@` vs `support@kissanmithar.com`), and approve DPDP-compliant Privacy Policy, Terms of Use, and Account Deletion policy.
- **External Provider Setup:**
  - Verify live **Fast2SMS** production account, DLT sender/template approval, and wallet balance.
  - Set live `AuthTestNumbers` credential in AWS SAM for Google Play reviewers.
  - Create & restrict Google Cloud Maps/Geocoding API key (replace leaked key in `AndroidManifest.xml`).
  - Provide Google Play visual assets: 512×512 PNG App Icon, 1024×500 Feature Graphic, and 4–8 verified device screenshots per language (`en`, `te`, `hi`, `kn`).
  - Review & approve the 128 voice prompts (`assets/voice/manifest.json`) currently marked `"approval": "pending"`.

#### Technical Actions
- **Mobile (`kissan_mithar_app/`):**
  - Remove `.env` from `pubspec.yaml`; switch build config to `--dart-define`; compress **75 MB** image/fruit assets (`WebP`/resized) to shrink AAB size.
  - Configure `key.properties` release signing + upload keystore + Play App Signing (`android/app/build.gradle.kts`).
  - Update `android:label` to `Kissan Mithar`; clean `AndroidManifest.xml` permissions (`SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `READ_MEDIA_IMAGES`).
  - Wire either real FCM (`firebase_messaging` + `google-services.json` + runtime `POST_NOTIFICATIONS`) or cleanly disable push/local stubs for v1.
  - Implement `Delete Account` screen/dialog in `Profile > Settings`, link `/legal` on auth/onboarding screens, complete 10 missing `app_kn.arb` keys, gate `Expert Dashboard` by role, remove/hide mocked UI modules (`farm_labour`, `farm_machinery`, `videos`, `downloads`, fake `activity` card 2, Bazaar silent mocks, hardcoded Home Mandi card), fix `OfflineSyncService` URL (`/orchard-requests`), and fix all 16 failing Flutter tests.
- **Backend & Web (`services/`, `web/`, `template.yaml`, `.github/`):**
  - Implement `DELETE /api/farmers/me` in `identity-service` + cross-service/S3 cleanup + public web `/delete-account` page in `web/`.
  - Lock down `agriBazaar.routes.ts` mutations and `media.routes.ts` `/audio` with `requireAuth`.
  - Update `web/src/config/company.ts` with MCA CIN, incorporation date, and registered office; replace Drive APK URL with Play Store URL post-publish.
  - Tighten `template.yaml` secrets/CORS/`AllowDemoLogin: "false"` and remove `continue-on-error: true` in `ci-cd.yml` + add automated AAB build/check workflow.

#### Required Credentials (Do Not Commit to Git)
- Android Release Upload Keystore (`.jks`/`.keystore`) + `key.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`)
- Google Play Console Service Account JSON (for automated internal/closed track uploads, optional)
- Firebase Project `google-services.json` + matching `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` (if enabling FCM push in v1)
- Rotated, SHA-1 + package-restricted Google Maps Android SDK Key (`com.kissanmithar.app`) & backend `GOOGLE_GEOCODING_API_KEY`
- Production `FAST2SMS` `SMS_API_KEY` + approved `FAST2SMS_OTP_TEMPLATE_ID` / DLT IDs
- Reviewer test login credential configured in `AUTH_TEST_NUMBERS` (AWS SSM / GitHub Secrets)

#### External Validations (Required Before Public Production Rollout)
1. **End-to-End OTP Verification on Physical Android Devices (Mahabubnagar / Telangana Carriers):** Real SIM SMS receipt via Fast2SMS + cold-start session persistence + `AUTH_TEST_NUMBERS` verification for Play reviewers.
2. **Release AAB Install & R8 Verification:** Install Play-signed AAB (via Internal Testing Track) on low-to-mid-range Android 7–15 devices (testing ProGuard/R8, `FlutterSecureStorage`, `geolocator`, `google_maps_flutter`, `record`, `flutter_tts`, `image_picker`, and deep/offline recovery).
3. **Live AI & Speech Latency/Accuracy Check:** Validate `KM 360` (`/ai/chat`, `/ai/transcribe`, `/ai/speak`, `/ai/name`) with real Telugu/Hindi/Kannada/English farmer voice samples in low-bandwidth mobile networks.
4. **Live Privacy Policy & Deletion URL Availability:** Verify `https://kissanmithar.com/privacy` and `https://kissanmithar.com/delete-account` return HTTP 200 without auth gates and render clearly on mobile browsers.
5. **Closed / Internal Testing Track Soak:** Run minimum 7–14 days internal/closed testing (mandatory 12 testers × 14 days if using a Personal Play Console account) monitoring crash-free rate, 4xx/5xx gateway logs, and Cold Start latency.

---

### 4.3 Estimated Implementation Complexity

| Workstream | Complexity | Estimated Scope |
|---|---|---|
| **Signing, Secrets Removal, Asset Compression & AAB Build** | **Low–Medium** | Keystore creation, `.env`/Maps key cleanup, PNG→WebP compression (75 MB → ~10–15 MB), AAB R8 smoke test |
| **Account Deletion (Flutter + Backend + Web URL)** | **Medium** | `DELETE /farmers/me` transaction/cascade + S3 cleanup + Profile UI + `/delete-account` web page |
| **Backend Auth Hardening (`agriBazaar`, `media`, `template.yaml`)** | **Low** | Adding `requireAuth`, ownership guards, CORS/secret tightening |
| **Permissions & Notifications (Clean Removal vs Real FCM)** | **Low** *(strip stubs)* / **Medium** *(full FCM)* | Either disable/remove unused alarm/media/push stubs cleanly for v1, or integrate `firebase_messaging` + `google-services.json` + runtime prompts |
| **Scope Cleanup (Hide Mock Modules, Fix Fallbacks, Localization & 16 Tests)** | **Medium–High** | Feature-gating/hiding unfinished `farm_labour`, `farm_machinery`, `videos`, `downloads`, fixing Bazaar/Weather/Activity mocks, completing `kn` ARB + hardcoded screens, fixing 16 failing tests |
| **Play Console Assets, Data Safety & IP Legal Clearance** | **Medium (External/Owner)** | Graphics per 4 locales, reviewer test account, organization verification, trademark attorney sign-off |

---

*Prepared from direct inspection of `kissan_mithar_app/`, `services/`, `web/`, `play_store_listing/`, `trademark/`, `template.yaml`, and `.github/workflows/ci-cd.yml`.*
