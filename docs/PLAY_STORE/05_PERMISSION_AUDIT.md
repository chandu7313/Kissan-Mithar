# Kissan Mithar — Android Permissions & Pre-Permission Disclosure Audit

**Application:** Kissan Mithar (`com.kissanmithar.app`)  
**Target SDK:** `36` (`Android 16`) | **Min SDK:** `24` (`Android 7.0`)  
**Verified Artifact:** `kissan_mithar_app/build/app/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml` (`release/google-play/KissanMithar-release.aab`)

---

## 1. Merged Release Manifest Permission Inventory

| Permission | Origin | Required By Implemented Feature? | Runtime Prompt + Disclosure Behavior |
|---|---|---|---|
| `INTERNET` | App + Flutter | **Yes** | Required for API calls (`api.kissanmithar.com`), Cloudinary uploads, Open-Meteo/Maps. Disclosed on `PhoneAuthScreen` & pre-permission dialogs. |
| `ACCESS_NETWORK_STATE` | `connectivity_plus` | **Yes** | Detects offline/online connectivity for `ConnectionBanner` & Farm Records sync. Normal permission. |
| `CAMERA` | App + `image_picker` | **Yes** | Only requested when user chooses "Camera" for leaf disease diagnosis, soil/fertilizer photos, orchard survey photos, produce listings, farm records, or profile photo. Pre-gated by localized `PrivacyDisclosureDialog.ensureCameraConsent(...)`. Hardware features remain `required="false"`. |
| `RECORD_AUDIO` | App (`record`, `speech_to_text`) | **Yes** | Only requested when user engages microphone onboarding (`NameOnboardingScreen` with `name.mic_needed`), `AIAssistantScreen` (KM 360), `VoiceRecordScreen`, `VoiceInteractionSystem`, or `VoiceRecorderCard`. Pre-gated by localized `PrivacyDisclosureDialog.ensureMicrophoneConsent(...)`. **Fixed:** `VoiceRecordScreen.initState` and `VoiceInteractionSystem.initState` no longer initialize speech recognition automatically on screen open before user tap. |
| `ACCESS_FINE_LOCATION` | App + `geolocator` | **Yes (Foreground Only)** | Resolves village/mandal/district, local weather, orchard parcel, fertilizer location, or agri-bazaar coordinates only when user taps location features. Pre-gated by localized `PrivacyDisclosureDialog.ensureLocationConsent(...)`. **Fixed:** `WeatherNotifier._resolveFarmCoordinates` and `OrchardPlanningNotifier.autoDetectLocation` no longer trigger unsolicited OS permission popups on initial screen load when permission is `denied`. No `ACCESS_BACKGROUND_LOCATION` declared. |
| `ACCESS_COARSE_LOCATION` | App + `geolocator` | **Yes (Foreground Only)** | Supports Android 12+ "Approximate" location choice gracefully. |
| `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`) | App | **Legacy Android <= 12 Only** | Needed by pickers only on Android 7–12; ignored on Android 13+. Android 13+ gallery selection uses the system Photo Picker (`image_picker` + `ModuleDependencies`). |
| `VIBRATE` | App | **Normal** | Standard feedback. |
| `WAKE_LOCK` | Transitive (Play Services / `video_player`) | **Transitive SDK** | Automatically merged by Google Play Services / `video_player` AAR manifests; does not collect user data. |
| `com.kissanmithar.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Transitive (AndroidX Core) | **Internal Signature** | Android 13+ internal receiver isolation. |

---

## 2. Permissions Removed for Minimization & Policy Compliance

1. **`SCHEDULE_EXACT_ALARM` — REMOVED:** `LocalNotificationService` is stubbed and exact-alarm permissions require narrow calendar/alarm Play Store justification.
2. **`RECEIVE_BOOT_COMPLETED` — REMOVED:** No background alarm boot receiver is implemented.
3. **`READ_MEDIA_IMAGES` — REMOVED:** Android 13+ photo selection uses the Google Play Services / OS Photo Picker (`image_picker_android` + `file_picker` `ACTION_GET_CONTENT`), avoiding Google Play's restricted Photo/Video Permissions review.
4. **`POST_NOTIFICATIONS` — REMOVED:** Mobile push notifications (`firebase_messaging` / `google-services.json`) are not yet integrated (`NotificationService` only wrote `SharedPreferences` and never called `Permission.notification.request()`). Must be re-added only alongside real FCM push & OS permission prompting.
5. **SMS Permissions (`READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`) — NEVER DECLARED:** OTP login uses Flutter's built-in `AutofillGroup` + `AutofillHints.oneTimeCode` on `otp_verify_screen.dart` without touching SMS inbox permissions.

---

## 3. Localized In-App Pre-Permission Disclosures (`en`, `te`, `hi`, `kn`)

Created [privacy_disclosure_dialog.dart](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/kissan_mithar_app/lib/shared/widgets/privacy_disclosure_dialog.dart) and wired it before OS prompts in:
- **Location:** `LocationOnboardingScreen` (`VoiceBar` + `location.why`), `WeatherScreen` (manual GPS trigger only), `OrchardGuidedFlowScreen` (manual GPS button), `ListCropScreen`, `PostRequirementScreen`, `FertilizerLocationScreen`, `LocationSelectorScreen`.
- **Microphone / Voice:** `NameOnboardingScreen` (`name.mic_needed`), `AIAssistantScreen`, `VoiceRecordScreen`, `VoiceInteractionSystem`, `VoiceRecorderCard`.
- **Camera:** `OrchardGuidedFlowScreen`, `AIAssistantScreen`, `ListCropScreen`, `PostRequirementScreen`, `ProfileScreen`, `AddRecordScreen`, `MediaPickerCard`.
- **Account / Internet (`PhoneAuthScreen`):** Displays localized explanation of HTTPS OTP/profile transmission + link to `/legal`.

> **Localization Review Notice:** Telugu (`te`), Hindi (`hi`), and Kannada (`kn`) copy in `PrivacyDisclosureDialog` and `PhoneAuthScreen` was authored as idiomatic farmer-facing text and **must be reviewed by native speakers** before public store release.
