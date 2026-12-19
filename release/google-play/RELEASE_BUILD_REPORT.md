# Kissan Mithar — Android Release Build Report

**Application:** Kissan Mithar (`com.kissanmithar.app`)  
**Company:** Kissan Mithar Private Limited  
**Version:** `1.0.0` (`versionCode = 1`)  
**Artifact:** `release/google-play/KissanMithar-release.aab` (`128.2 MB` / `122 MiB`)  
**SHA-256:** `fc94451d7a5291cdb4e969b546bf4975637738eb4233112a51b05d700dbcbb0b`  
**Build Date:** 2026-12-19

---

## 1. Build & Validation Summary

| Check | Result | Details |
|---|---|---|
| Production AAB Build (`flutter build appbundle --release`) | **PASS** | Built in `108.3s`; `app-release.aab` (`128.2 MB`), copied to `release/google-play/KissanMithar-release.aab` |
| Signing Verification (`jarsigner -verify`) | **PASS (`jar verified`)** | Signed with `CN=Kissan Mithar Upload Key, O=Kissan Mithar Private Limited` (`SHA384withRSA`, 2048-bit RSA). Not debug-signed |
| Target / Compile / Min SDK | **PASS** | Merged `AndroidManifest.xml`: `minSdkVersion=24`, `targetSdkVersion=36`, `compileSdk=36` |
| Application Identity | **PASS** | `package="com.kissanmithar.app"`, `android:label="Kissan Mithar"`, Adaptive Icon `@mipmap/launcher_icon`, Branded Splash `@drawable/launch_background` |
| `.env` Exclusion Check (`unzip -l`) | **PASS** | Verified zero `.env` files inside `base/assets/flutter_assets/` |
| Native Libraries & Debug Symbols | **PASS** | Contains stripped release `.so` (`arm64-v8a`, `armeabi-v7a`, `x86_64`) + `BUNDLE-METADATA/com.android.tools.build.debugsymbols/` + `mapping.txt` (`29 MB`) |
| R8 Shrinking & Resource Shrinking | **PASS** | `isMinifyEnabled = true`, `isShrinkResources = true`, CupertinoIcons `-99.7%`, MaterialIcons `-98.0%` |
| Android Gradle Release Lint (`./gradlew :app:lintRelease`) | **PASS (0 errors)** | `BUILD SUCCESSFUL` in `2m 21s`; `0 errors`, `6 warnings` (`AndroidGradlePluginVersion`, `DataExtractionRules`, `ObsoleteSdkInt`, `UnusedResources`, `MonochromeLauncherIcon`, `IconLocation`) |
| Flutter Analyze (`flutter analyze --no-pub`) | **PASS (0 errors)** | `66 issues` (lint warnings/deprecated infos; 0 errors) |
| Live Backend Connectivity (`GET https://api.kissanmithar.com/api/health`) | **PASS (`HTTP/2 200`)** | Verified live production API Gateway endpoint responds TLS/HTTPS |
| Flutter Test Suite (`flutter test --no-pub`) | **PARTIAL (`309 passed, 16 failed`)** | Privacy compliance, Kannada l10n (`flutter gen-l10n`), weather layout overflow fix, and notifications layout overflow fix verified (`0` RenderFlex overflows); 16 pre-existing UI/mock expectation failures remain in `km360_assistant_test.dart` (2), `connection_banner_test.dart` (2), `home_screen_test.dart` (1), `weather_test.dart` (1), `notifications_test.dart` (1), `profile_test.dart` (5), `home_service_names_test.dart` (4) |
| On-Device Launch & `bundletool` Install Test | **NOT EXECUTED** | `adb` and `bundletool` are not installed on this build host and no physical Android device/emulator was connected. Must be verified via Play Internal Testing track |

---

## 2. Unresolved Items Before Public Production Rollout

1. **Google Maps Key Rotation:** The previously committed `com.google.android.geo.API_KEY` was removed from tracked `AndroidManifest.xml` (moved to Gradle `manifestPlaceholders` via untracked `local.properties`). Rotate that key in Google Cloud Console and restrict the replacement key to `com.kissanmithar.app` + Upload & Play App Signing SHA-1 certificates.
2. **Asset Size Optimization:** `KissanMithar-release.aab` is `128.1 MB` due to `~75 MB` of uncompressed PNG/JPG assets under `kissan_mithar_app/assets/` (e.g., `assets/fruits/guava.png` `12.5 MB`, `assets/images/borewell.png` `7.9 MB`, `assets/fruits/grapes.png` `3.7 MB`). Converting oversized PNGs to WebP/right-sized resolutions will drop download size substantially.
3. **Pre-Release Follow-ups (Tracked in Phase 5 Final QA Audit `docs/PLAY_STORE/09_FINAL_RELEASE_AUDIT.md`):** Account deletion (in-app & `/delete-account`), 10 Kannada translations (`app_kn.arb`), role-gated Expert Dashboard, photo removal, cache clearing, offline sync path fix, and UI overflow fixes are implemented and bundled in this build; remaining non-blocking items are updating stale widget test expectations (16 pre-existing failures) and configuring Firebase FCM credentials for live push notifications.
