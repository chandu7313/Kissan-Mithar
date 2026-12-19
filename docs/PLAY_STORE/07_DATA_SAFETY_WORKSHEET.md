# Kissan Mithar — Google Play Data Safety Worksheet (Index & Full Reference)

> See the primary detailed worksheet at [03_DATA_SAFETY_WORKSHEET.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/03_DATA_SAFETY_WORKSHEET.md). Both `03_DATA_SAFETY_WORKSHEET.md` (Prompt §7) and this `07_DATA_SAFETY_WORKSHEET.md` (Prompt §8) are kept identically authoritative for release sign-off.

**Application:** Kissan Mithar (`com.kissanmithar.app`)  
**Company:** Kissan Mithar Private Limited  
**Verification Basis:** Inspected code paths in `kissan_mithar_app/`, `services/*/src/`, `services/*/prisma/schema.prisma`, `KM_360/`, `web/`, and `template.yaml`. *(Requires owner & legal review before Play Console submission.)*

---

## Play Console Submission Checklist

| Play Console Section | Answer / Action | Evidence / Reference | Status |
|---|---|---|---|
| **Collects or shares user data?** | **Yes** | Profile, OTP auth, GPS, photos, audio, chats, service bookings | Ready (confirm vendor DPAs) |
| **All collected user data encrypted in transit?** | **Yes** | `network_security_config.xml` (`cleartextTrafficPermitted="false"`), HTTPS endpoints (`api.kissanmithar.com`, Cloudinary, Open-Meteo, Google, Gemini, Groq, Fast2SMS) | Verify `CLOUDINARY_API_KEY`/`SECRET` in AWS prod so HTTP `/tmp` fallback never triggers |
| **Account deletion available in-app & on web?** | **Yes** | App: `Profile > Settings > Delete Account` (`DELETE /api/farmers/me`); Web: `https://kissanmithar.com/delete-account` (`POST /api/auth/account-deletion/{send-otp,confirm}`) | Implemented & unit-tested; **must deploy `web/` + `services/` to AWS before Play review** |
| **Data types declared in Data Safety form** | Phone number, Name, User IDs, Address/Village/District, Precise & Approximate Location, Photos, Audio recordings, In-app AI/chat messages & transcripts, App activity / farming records, Device/session security logs | Full field-by-field table & uncertain vendor checks in [03_DATA_SAFETY_WORKSHEET.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/03_DATA_SAFETY_WORKSHEET.md) | Pending Owner & Legal Counsel sign-off |
| **Data types NOT collected** | Financial/payment info, Health, SMS/MMS, Contacts, Calendar, Crashlogs, Analytics tracking, Advertising ID (`AD_ID`) | Verified zero ad/crash/analytics/SMS-read SDKs in `pubspec.yaml` & `AndroidManifest.xml` | Verified |
| **Privacy Policy URL** | `https://kissanmithar.com/privacy-policy` *(HTTPS, public, HTML, no login)* | Live `HTTP/2 200`; updated `legalContent.ts` & `legal_screen.dart` pending AWS web deploy | Pending Web Deploy + Legal Sign-off |

---

## Companion Compliance Documents

- Readiness Audit: [01_RELEASE_READINESS_AUDIT.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/01_RELEASE_READINESS_AUDIT.md)
- Signed AAB Build Report: [02_ANDROID_RELEASE_BUILD.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/02_ANDROID_RELEASE_BUILD.md)
- Full Data Safety Worksheet: [03_DATA_SAFETY_WORKSHEET.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/03_DATA_SAFETY_WORKSHEET.md)
- Privacy Policy Review: [04_PRIVACY_POLICY_REVIEW.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/04_PRIVACY_POLICY_REVIEW.md)
- Permission & Disclosure Audit: [05_PERMISSION_AUDIT.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/05_PERMISSION_AUDIT.md)
- Account Deletion Architecture: [06_ACCOUNT_DELETION_IMPLEMENTATION.md](file:///Volumes/My%20Files/Projects/Kissan%20Mithar/docs/PLAY_STORE/06_ACCOUNT_DELETION_IMPLEMENTATION.md)
