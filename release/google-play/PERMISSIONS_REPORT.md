# Kissan Mithar — Android Permissions Report (Release AAB)

**Package ID:** `com.kissanmithar.app`  
**Target SDK:** `36` (Android 16) / **Min SDK:** `24` (Android 7.0)  
**Verified Against:** `kissan_mithar_app/build/app/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml`

---

## 1. Declared Permissions in Final Merged Release Manifest

| Permission | Origin | Protection Level | In-App Purpose & Justification | Runtime Request Behavior |
|---|---|---|---|---|
| `android.permission.INTERNET` | App + Flutter | Normal | HTTPS API communication (`api.kissanmithar.com`), Cloudinary uploads, Google Maps tiles | Granted at install |
| `android.permission.ACCESS_NETWORK_STATE` | `connectivity_plus` / App | Normal | Offline/online detection banner and sync deferral | Granted at install |
| `android.permission.CAMERA` | App + `image_picker` | **Dangerous (Runtime)** | Capturing farm land photos (orchard planning), leaf disease photos, soil/fertilizer photos, profile photo, agri-bazaar produce photos, farm record attachments | Handled on capture via `image_picker` system camera intent / permission prompt |
| `android.permission.RECORD_AUDIO` | App | **Dangerous (Runtime)** | Voice-guided farmer name onboarding (`onboarding_api.dart`), KM 360 voice queries, disease/fertilizer voice descriptions, farm records voice entry | Requested via `Permission.microphone` (`permission_handler`) / `speech_to_text` |
| `android.permission.ACCESS_FINE_LOCATION` | App + `geolocator` | **Dangerous (Runtime)** | Pinpointing exact farm parcel GPS coordinates for soil/weather/orchard advisory and agri-bazaar/location selection | Requested via `Geolocator.requestPermission()` with rationales |
| `android.permission.ACCESS_COARSE_LOCATION` | App + `geolocator` | **Dangerous (Runtime)** | Approximate village/mandal weather & district resolution when user grants approximate location on Android 12+ | Requested via `Geolocator.requestPermission()` |
| `android.permission.READ_EXTERNAL_STORAGE` (`android:maxSdkVersion="32"`) | App | **Dangerous (Legacy <= Android 12)** | Selecting existing farm/crop photos on Android 7–12 | Scoped to API <= 32 (`Android 12` and lower) only |
| `android.permission.VIBRATE` | App | Normal | Haptic feedback / notification alert support | Granted at install |
| `android.permission.WAKE_LOCK` | Merged from Play Services / `video_player` | Normal | Keeping screen/CPU active during video playback or Play Services tasks | Granted at install (transitive library merge) |
| `com.kissanmithar.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX Core | Signature | Internal AndroidX broadcast protection | Signature-only |

---

## 2. Permissions Explicitly Removed for Play Store Compliance

Removed from `kissan_mithar_app/android/app/src/main/AndroidManifest.xml` prior to building `KissanMithar-release.aab`:

1. **`android.permission.SCHEDULE_EXACT_ALARM`** — Removed because `LocalNotificationService` is currently unimplemented and Google Play restricts exact-alarm usage to calendar/alarm-clock apps.
2. **`android.permission.RECEIVE_BOOT_COMPLETED`** — Removed because no `BroadcastReceiver` reschedules alarms across device reboots.
3. **`android.permission.READ_MEDIA_IMAGES`** — Removed because `image_picker` (`0.8.13+17`) & `file_picker` use the Android System Photo Picker / Storage Access Framework (`ModuleDependencies` backported photo picker service merged), avoiding Google Play's strict Photo and Video Permissions policy declaration requirement.
4. **`android.permission.POST_NOTIFICATIONS`** — Removed because Firebase Cloud Messaging (`firebase_messaging` / `google-services.json`) is not yet integrated on the mobile client (`NotificationService` does not register real FCM tokens or invoke OS notification permissions); re-introduce only when real push notifications ship.

---

## 3. Hardware Features & `<queries>` Declarations

- **Optional Camera Hardware (`android:required="false"`):** `android.hardware.camera`, `android.hardware.camera.autofocus` (devices without cameras can still install the app).
- **Required OpenGL ES 2.0 (`android:glEsVersion="0x00020000"`, `android:required="true"`):** Merged automatically by `google_maps_flutter` / Play Services Maps.
- **Foreground Service Declaration:** Merged `com.baseflow.geolocator.GeolocatorLocationService` (`foregroundServiceType="location"`, `exported="false"`); background location updates are not requested in manifest (`ACCESS_BACKGROUND_LOCATION` is **not** declared).
- **Package Visibility (`<queries>`):**
  - `android.speech.RecognitionService` (on-device/Google speech recognition)
  - `android.intent.action.PROCESS_TEXT` (`text/plain`)
  - `android.intent.action.DIAL` (`tel:` helpline dialer)
  - `android.intent.action.GET_CONTENT` (`*/*`, merged by `file_picker`)
  - `com.google.android.apps.maps` (merged by `google_maps_flutter`)
