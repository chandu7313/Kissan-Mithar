# Kissan Mithar — Android Production Build & Signed AAB Report

**Company:** Kissan Mithar Private Limited  
**Application Name:** Kissan Mithar  
**Application / Package ID:** `com.kissanmithar.app`  
**Version:** `1.0.0` (`versionCode: 1`)  
**Deliverables Folder:** `release/google-play/`  
**Signed Production AAB:** `release/google-play/KissanMithar-release.aab` (`128.2 MB` / `122 MiB`)  
**SHA-256:** `fc94451d7a5291cdb4e969b546bf4975637738eb4233112a51b05d700dbcbb0b`

---

## 1. Changes Made for Android Release Readiness

1. **Application Identity & Branding:**
   - Fixed launcher label from `Kisan Mithar` to `Kissan Mithar` (`kissan_mithar_app/android/app/src/main/AndroidManifest.xml`, `kissan_mithar_app/lib/main.dart`).
   - Added Android 8+ Adaptive Icon foreground (`tool/assets/ic_launcher_foreground.png`, 65% centered safe zone) and background color `#FAF7F2`, generating `res/mipmap-anydpi-v26/launcher_icon.xml` and density PNGs via `flutter_launcher_icons`.
   - Configured native launch splash screen (`res/drawable/splash_logo.png`, `res/drawable/launch_background.xml`, `res/drawable-v21/launch_background.xml`, `res/values/colors.xml`, and Android 12+ `res/values-v31/styles.xml`).
2. **Android Compatibility (`compileSdk 36`, `targetSdk 36`, `minSdk 24`):**
   - Explicitly enforced `compileSdk = maxOf(flutter.compileSdkVersion, 36)` and `targetSdk = maxOf(flutter.targetSdkVersion, 36)` in `kissan_mithar_app/android/app/build.gradle.kts` (`Android 16` / API `36`).
   - Retained `minSdk = 24` (`Android 7.0`), verified merged `targetSdkVersion="36"`.
3. **Production Signing Configuration (Outside Git):**
   - With owner approval, generated a dedicated `2048-bit RSA` upload keystore at `~/.kissanmithar-signing/kissanmithar-upload.jks` (`alias: kissanmithar_upload`, `SHA384withRSA`, valid until `2054-05-05`) and gitignored `kissan_mithar_app/android/key.properties`.
   - Updated `build.gradle.kts` to fail Gradle `Release` builds with `GradleException` if `key.properties` or the keystore is missing — **never falling back to `debug` signing**.
   - Added `*.aab` to root `.gitignore` alongside existing `*.jks`, `*.keystore`, and `key.properties` ignores.
4. **Secrets & Release Hardening:**
   - Removed `- .env` from `kissan_mithar_app/pubspec.yaml` (`flutter.assets`) so `.env` credentials (`SUPABASE_*`, `WEATHER_API_KEY`, etc.) are no longer shipped inside the bundle.
   - Refactored `kissan_mithar_app/lib/core/config/env_config.dart` to read public non-secret configuration (`API_BASE_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_UPLOAD_PRESET`, `USE_NATIVE_GPS`) via `String.fromEnvironment` / `bool.fromEnvironment` and disabled client Supabase & direct OpenWeatherMap API key usage; cleaned unused `supabase_flutter` call in `profile_provider.dart`.
   - Replaced hardcoded `com.google.android.geo.API_KEY` in `AndroidManifest.xml` with Gradle `manifestPlaceholders["mapsApiKey"]` injected from `MAPS_API_KEY` env var / untracked `android/local.properties`.
   - Silenced `debugPrint` in release mode (`if (kReleaseMode) debugPrint = ...`) in `kissan_mithar_app/lib/main.dart`.
   - Added `flutter_secure_storage` / Tink ProGuard rules in `proguard-rules.pro` and enabled `ndk { debugSymbolLevel = "SYMBOL_TABLE" }`.
5. **Permissions Cleanup:**
   - Removed unused/restricted `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, and `READ_MEDIA_IMAGES` from `AndroidManifest.xml` (see `release/google-play/PERMISSIONS_REPORT.md`).

---

## 2. Exact Commands Executed & Observed Outputs

### Adaptive Icon Generation
```bash
cd "/Volumes/My Files/Projects/Kissan Mithar/kissan_mithar_app"
flutter pub get && dart run flutter_launcher_icons
```
- **Output:** `✓ Successfully generated launcher icons` (created `mipmap-anydpi-v26/launcher_icon.xml` and `ic_launcher_background` in `values/colors.xml`).

### Signed Production AAB Build
```bash
cd "/Volumes/My Files/Projects/Kissan Mithar/kissan_mithar_app"
flutter build appbundle --release \
  --dart-define=API_BASE_URL=https://api.kissanmithar.com/api \
  --dart-define=CLOUDINARY_CLOUD_NAME=dazwmir34 \
  --dart-define=CLOUDINARY_UPLOAD_PRESET=kissan_mithar_uploads
```
- **Output:** `✓ Built build/app/outputs/bundle/release/app-release.aab (128.2MB)` (`Running Gradle task 'bundleRelease'... 105.8s`). CupertinoIcons tree-shaken `99.7%`, MaterialIcons `97.9%`.

### Signature, Checksum, Asset & Connectivity Verification
```bash
mkdir -p "/Volumes/My Files/Projects/Kissan Mithar/release/google-play"
cp "kissan_mithar_app/build/app/outputs/bundle/release/app-release.aab" "release/google-play/KissanMithar-release.aab"
(cd release/google-play && shasum -a 256 KissanMithar-release.aab > CHECKSUMS.sha256)
"/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/jarsigner" -verify release/google-play/KissanMithar-release.aab
"/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool" -printcert -jarfile release/google-play/KissanMithar-release.aab
curl -sS -i https://api.kissanmithar.com/api/health
```
- **`jarsigner -verify`:** `jar verified.`
- **Certificate Owner:** `CN=Kissan Mithar Upload Key, OU=Engineering, O=Kissan Mithar Private Limited, L=Mahabubnagar, ST=Telangana, C=IN`
  - **SHA-1:** `98:DD:39:37:47:27:24:90:10:3F:AC:62:F9:44:7E:4F:26:CD:28:A5`
  - **SHA-256:** `42:EF:93:CA:57:CA:A8:4B:0B:96:78:98:01:CE:BB:C8:DD:16:8D:F1:03:96:12:0B:39:9E:9F:32:F7:70:56:BC`
- **Archive Contents (`unzip -l`):** Zero `.env` files in `base/assets/flutter_assets/`; contains `arm64-v8a`, `armeabi-v7a`, and `x86_64` `.so` libraries, native `.sym` debug symbols, `mapping.txt` (`29 MB`), `BundleConfig.pb`, and `AndroidManifest.xml`.
- **Live Backend Check:** `https://api.kissanmithar.com/api/health` returned **`HTTP/2 200`**.

### Lint, Static Analysis & Tests
- `./gradlew :app:lintRelease` → **`BUILD SUCCESSFUL` in 2m 21s** (`0 errors`, `6 warnings`: `AndroidGradlePluginVersion`, `DataExtractionRules`, `ObsoleteSdkInt`, `UnusedResources`, `MonochromeLauncherIcon`, `IconLocation`).
- `flutter analyze --no-pub` → **`65 issues`** (warnings/deprecated infos; `0 errors`).
- `flutter test --no-pub` → **`305 passed, 16 failed`** (same 16 pre-existing failing UI tests across `home_screen_test.dart`, `weather_test.dart`, `connection_banner_test.dart`, `profile_test.dart`, `notifications_test.dart`, `home_service_names_test.dart`).

---

## 3. Deliverables Saved Under `release/google-play/`

| File | Description |
|---|---|
| `release/google-play/KissanMithar-release.aab` | Signed production Android App Bundle (`128.2 MB`, upload key signed) |
| `release/google-play/CHECKSUMS.sha256` | SHA-256 checksums for `KissanMithar-release.aab` and release reports |
| `release/google-play/RELEASE_BUILD_REPORT.md` | Verification results, native libs/R8/lint summary, and open items |
| `release/google-play/BUILD_CONFIGURATION.md` | Toolchain versions, signing enforcement, `--dart-define` & manifest setup |
| `release/google-play/SIGNING_SETUP.md` | Upload key metadata, Play App Signing onboarding, backup & key-reset guide |
| `release/google-play/DEPENDENCY_AUDIT.md` | Full Flutter dependency audit vs SDK 36 & security notes |
| `release/google-play/PERMISSIONS_REPORT.md` | Merged manifest permissions, removed restricted permissions, `<queries>` |

---

## 4. Unresolved Issues & Next Actions Before Play Publication

1. **Device / Internal Track Installation Not Verified Locally:** `bundletool` and `adb` were not present on this host and no physical Android device was attached; verify launch, R8 reflection (`flutter_secure_storage`, `geolocator`, `google_maps_flutter`, `record`, `flutter_tts`, `image_picker`), and backend flows by uploading to the **Google Play Internal Testing** track first.
2. **Rotate Google Maps API Key:** Replace the previously committed Maps API key with a newly generated key in Google Cloud Console restricted to `com.kissanmithar.app` + Upload & Play App Signing SHA-1 fingerprints, and supply it via `MAPS_API_KEY` in `android/local.properties` / CI secrets.
3. **Compress Bundled Image Assets:** `128.1 MB` AAB size is driven by `~75 MB` of uncompressed PNG/JPG files (`assets/fruits/`, `assets/images/`); convert oversized PNGs (e.g., `12 MB` `guava.png`, `7.9 MB` `borewell.png`) to optimized WebP before public rollout.
4. **Resolve Phase 1 Compliance & Functional Blockers:** In-app & web Account Deletion, Firebase FCM vs notification cleanup, hiding/completing mocked screens, missing 10 `kn` ARB keys, `DataExtractionRules` / `allowBackup` XML for Android 12+, and fixing the 16 failing Flutter tests.
