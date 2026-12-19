# Kissan Mithar — Android & Flutter Dependency Audit

**Package:** `kissan_mithar` (`kissan_mithar_app/pubspec.yaml`)  
**Flutter / Dart:** `3.41.6` / `^3.11.4`  
**Audit Date:** 2026-12-18  
**Commands Inspected:** `flutter pub get`, `flutter pub outdated --no-dependency-overrides`

---

## 1. Direct Production Dependencies (`pubspec.yaml`)

| Package | Resolved Version | Latest Available | Role in App | Target SDK 36 / Security / Policy Notes |
|---|---|---|---|---|
| `flutter_riverpod` | `2.6.1` | `3.5.0` | State management | Compatible; major v3 upgrade deferred intentionally (breaking API changes). |
| `go_router` | `14.8.1` | `18.2.1` | Navigation & auth redirect | Compatible; major v15–v18 upgrade deferred intentionally (requires route refactor testing). |
| `dio` | `5.11.0` | `5.11.1` | REST HTTP client + auth interceptor | Compatible; patch `5.11.1` available. Enforces HTTPS to `https://api.kissanmithar.com/api`. |
| `http` | `1.6.0` | `1.7.0` | Cloudinary multipart & audio HTTP calls | Compatible. Ensure no direct client OWM/cleartext HTTP calls remain in release. |
| `flutter_secure_storage` | `10.3.4` | `11.2.0` | Encrypted storage (`km_session_v1` tokens) | Compatible with SDK 36; ProGuard rules keep Tink/storage classes. |
| `shared_preferences` | `2.5.5` | `2.5.6` | Language, local farm book & profile cache | Compatible (`shared_preferences_android` `2.4.23`). Migrate PII caches to secure storage in hardening phase. |
| `connectivity_plus` | `7.3.2` | *current* | Network banner offline detection | Compatible; uses `ACCESS_NETWORK_STATE`. |
| `geolocator` | `12.0.0` | `14.2.0` | Native GPS coordinates (`geolocator_android` `4.6.2`) | Compatible with SDK 36 (`GeolocatorLocationService` merged in manifest). Major 14.x upgrade deferred to avoid breaking location call behavior without device test. |
| `google_maps_flutter` | `2.14.2` | `2.20.1` | Map selector (`LocationSelectorScreen`) | Compatible (`google_maps_flutter_android` `2.19.10`). Requires restricted `MAPS_API_KEY` via `manifestPlaceholders`. |
| `image_picker` | `1.2.3` | `1.2.4` | Camera & gallery photo selection | `image_picker_android` `0.8.13+17` triggers Google Play Services backported Android Photo Picker (`ModuleDependencies` in merged manifest), avoiding `READ_MEDIA_IMAGES`. |
| `file_picker` | `8.3.7` | `13.6.3` | Document/soil test upload (`orchard_guided_flow_screen`) | Uses Android SAF `GET_CONTENT` (`android_file_picker` `2.4.1`). Does not require storage permissions on Android 13+. |
| `video_player` | `2.11.1` | `2.14.1` | Video playback (`video_player_android` `2.9.5`) | Compatible (`proguard-rules.pro` keeps plugin). Note: sample video link only used in orchard flow; training videos tab is static. |
| `record` | `6.2.1` | `7.2.0` | Voice recording (`record_android` `1.5.2`) | Compatible with `RECORD_AUDIO` runtime check (`Permission.microphone`). Major v7 upgrade deferred intentionally. |
| `audioplayers` | `6.7.1` | `6.8.1` | Bundled/cached voice guide MP3 playback | Compatible (`audioplayers_android` `5.2.1`). |
| `flutter_tts` | `4.2.0` | *current* | On-device TTS fallback for KM 360 & guides | Compatible. |
| `speech_to_text` | `7.4.0` | `7.5.0` | Android `RecognitionService` voice input | Compatible; requires `<queries>` `android.speech.RecognitionService` (present in manifest). |
| `permission_handler` | `11.4.0` | `13.1.1` | Runtime permissions (`permission_handler_android` `12.1.0`) | Compatible. Note: `NotificationService.requestNotificationPermissions()` does not yet call `Permission.notification.request()`. |
| `url_launcher` | `6.3.2` | `6.3.3` | Phone dialer (`tel:`) / external links (`url_launcher_android` `6.3.30`) | Compatible (`WebViewActivity` merged). |
| `share_plus` | `12.0.2` | `13.3.1` | Report sharing (`ShareFileProvider` merged) | Compatible. Uses deprecated `Share.share()` in 2 screens (analyzer `info`, not breaking). |
| `path_provider` | `2.1.6` | `2.1.7` | App cache directory for audio clips (`path_provider_android` `2.3.1`) | Compatible. |
| `fl_chart` | `0.68.0` | `1.3.2` | Weather & farm record charts | Compatible; major 1.x upgrade deferred to avoid breaking chart widgets. |
| `crypto` | `3.0.7` | `3.0.8` | SHA-256 clip verification (`voice_library.dart`) | Compatible pure Dart package. |
| `intl` | `0.20.2` | `0.20.3` | Localization formatting | Compatible (`flutter_localizations` pinned). |
| `cupertino_icons` | `1.0.9` | `2.0.0` | Icon font (tree-shaken 99.7% in release) | Compatible. |
| `flutter_dotenv` | `5.2.1` | `6.0.2` | **Unused at runtime** after release hardening | `.env` removed from `assets:` and `EnvConfig` switched to `--dart-define`. Safe to remove in future cleanup PR. |
| `supabase_flutter` | `2.16.0` | `2.18.5` | **Disabled / Unused at runtime** | Removed `Supabase.initialize` & `signOut()` calls so zero Supabase credentials or `gotrue`/`realtime_client` sessions execute in prod. Safe to remove in future cleanup PR. |

---

## 2. Notable Observations & Deferred Upgrades

1. **No Ad / Analytics / Tracking SDKs:** Verified `pubspec.yaml` and transitive resolution contain **zero** ad network SDKs (`google_mobile_ads`, `facebook_audience_network`, `appsflyer`, etc.), allowing a clean *"Does not contain ads"* declaration in Google Play Console.
2. **Firebase Client SDK Absent:** Neither `firebase_core` nor `firebase_messaging` (nor `google-services.json`) is present; push notifications are not active on mobile yet.
3. **Why Major Package Upgrades Were Deferred:** Packages with breaking major updates (`go_router` 18, `flutter_riverpod` 3, `file_picker` 13, `fl_chart` 1, `geolocator` 14, `record` 7, `permission_handler` 13) would break widget/provider code and require broad UI/plugin testing outside build hardening. Resolved versions all compile cleanly against `compileSdk 36` / `targetSdk 36` with AGP `8.11.1` and Kotlin `2.2.20`.
4. **Vulnerability Scan Note:** No external `osv-scanner` / internet pub advisory tool was invoked offline beyond `flutter pub outdated` and Gradle Android Lint. Running `./gradlew :app:lintRelease` and `dependencyCheck` / `flutter pub outdated` on CI before major releases is recommended.
