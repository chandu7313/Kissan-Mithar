# Kissan Mithar — Android Release Build Configuration

**Application:** Kissan Mithar  
**Company:** Kissan Mithar Private Limited  
**Package / Application ID:** `com.kissanmithar.app`  
**Build Target:** Google Play Production App Bundle (`.aab`)

---

## 1. Toolchain & SDK Versions

| Setting | Value | Source |
|---|---|---|
| Framework | Flutter `3.41.6` (`stable`), Dart `^3.11.4` | `kissan_mithar_app/pubspec.yaml`, Flutter SDK |
| Gradle Wrapper | `8.14` | `kissan_mithar_app/android/gradle/wrapper/gradle-wrapper.properties` |
| Android Gradle Plugin (AGP) | `8.11.1` | `kissan_mithar_app/android/settings.gradle.kts` |
| Kotlin Gradle Plugin | `2.2.20` | `kissan_mithar_app/android/settings.gradle.kts` |
| `compileSdk` | `36` (`maxOf(flutter.compileSdkVersion, 36)`) | `kissan_mithar_app/android/app/build.gradle.kts` |
| `targetSdk` | `36` (`maxOf(flutter.targetSdkVersion, 36)`) | `kissan_mithar_app/android/app/build.gradle.kts` |
| `minSdk` | `24` (Android 7.0 Nougat) | `kissan_mithar_app/android/app/build.gradle.kts` |
| `ndkVersion` | `28.2.13676358` | `FlutterExtension.kt` |
| Java / Kotlin JVM Target | Java `17` | `kissan_mithar_app/android/app/build.gradle.kts` |
| Version | `1.0.0+1` (`versionCode = 1`, `versionName = "1.0.0"`) | `kissan_mithar_app/pubspec.yaml` |

---

## 2. Application Identity, Adaptive Icon & Splash Screen

- **Manifest Launcher Label:** `Kissan Mithar` (`kissan_mithar_app/android/app/src/main/AndroidManifest.xml`)
- **MaterialApp Title:** `Kissan Mithar` (`kissan_mithar_app/lib/main.dart`)
- **Adaptive Launcher Icon:**
  - Configured via `flutter_launcher_icons` in `kissan_mithar_app/pubspec.yaml`
  - Foreground: `tool/assets/ic_launcher_foreground.png` (`1024x1024`, scaled to ~65% inside Android's adaptive safe zone)
  - Background color: `#FAF7F2` (`res/values/colors.xml` `ic_launcher_background`)
  - Generated outputs: `res/mipmap-anydpi-v26/launcher_icon.xml` and `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/launcher_icon.png`
- **Launch Splash Screen:**
  - Background color: `#FAF7F2` (`res/values/colors.xml` `splash_background`)
  - Centered graphic: `res/drawable/splash_logo.png` (`512x512`)
  - Themes: `res/drawable/launch_background.xml`, `res/drawable-v21/launch_background.xml`, and Android 12+ SplashScreen API attributes (`android:windowSplashScreenBackground`, `android:windowSplashScreenAnimatedIcon`) in `res/values-v31/styles.xml`

---

## 3. Release Hardening & Security Controls

1. **R8 Shrinking, Obfuscation & Resource Shrinking:**
   - Enabled in `build.gradle.kts` (`isMinifyEnabled = true`, `isShrinkResources = true`).
   - Native debug symbol table generation enabled (`ndk { debugSymbolLevel = "SYMBOL_TABLE" }`).
   - Mapping file generated at `kissan_mithar_app/build/app/outputs/mapping/release/mapping.txt` (`29 MB`).
   - Keep rules in `kissan_mithar_app/android/app/proguard-rules.pro` (Flutter engine, Google Maps, Gson, `video_player`, `image_picker`, `geolocator`, Firebase/Play Services annotations, and `flutter_secure_storage` / Tink).
2. **Release Signing Enforcement:**
   - `build.gradle.kts` reads gitignored `android/key.properties` and fails any Gradle `Release` task with `GradleException` if `key.properties` or its referenced keystore is missing (never falls back to `debug` signing).
3. **No `.env` or Client Secrets in App Bundle:**
   - `- .env` was removed from `kissan_mithar_app/pubspec.yaml` (`flutter.assets`).
   - `EnvConfig` (`kissan_mithar_app/lib/core/config/env_config.dart`) reads non-secret build-time endpoints via `--dart-define` / `String.fromEnvironment`:
     - `API_BASE_URL` → default `https://api.kissanmithar.com/api`
     - `CLOUDINARY_CLOUD_NAME` → default `dazwmir34` (public unsigned upload cloud name)
     - `CLOUDINARY_UPLOAD_PRESET` → default `kissan_mithar_uploads` (public unsigned upload preset)
     - `USE_NATIVE_GPS` → default `true`
   - Unused `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and client-side `WEATHER_API_KEY` are disabled and stripped from the mobile build.
4. **Google Maps API Key Placeholder:**
   - Replaced hardcoded `com.google.android.geo.API_KEY` in `AndroidManifest.xml` with `${mapsApiKey}` injected via `manifestPlaceholders` from untracked `MAPS_API_KEY` env var / `android/local.properties`.
   - **Action Required:** Rotate the previously committed Maps API key and restrict the replacement key in Google Cloud Console to Android package `com.kissanmithar.app` + release SHA-1 fingerprint.
5. **Network Security & Release Logging:**
   - `android/app/src/main/res/xml/network_security_config.xml` enforces `cleartextTrafficPermitted="false"` globally (HTTP permitted strictly for `127.0.0.1`, `10.0.2.2`, `localhost` loopback addresses).
   - `kissan_mithar_app/lib/main.dart` disables `debugPrint` globally when `kReleaseMode` is `true` so logs cannot leak to Android `logcat` in production.

---

## 4. Exact Production Build Command

```bash
cd kissan_mithar_app
flutter pub get
flutter build appbundle --release \
  --dart-define=API_BASE_URL=https://api.kissanmithar.com/api \
  --dart-define=CLOUDINARY_CLOUD_NAME=dazwmir34 \
  --dart-define=CLOUDINARY_UPLOAD_PRESET=kissan_mithar_uploads
```
