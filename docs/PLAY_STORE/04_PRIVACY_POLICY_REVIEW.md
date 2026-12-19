# Kissan Mithar — Privacy Policy & Legal Alignment Review

**Company:** Kissan Mithar Private Limited  
**Application:** Kissan Mithar (`com.kissanmithar.app`)  
**Public URLs:** `https://kissanmithar.com/privacy-policy`, `https://kissanmithar.com/privacy`  
**In-App Path:** `Profile > Settings > Privacy Policy & Terms` (`/legal`) & `PhoneAuthScreen` pre-login link (`/legal`)  
**Review Status:** **DRAFTED FOR OWNER / LEGAL COUNSEL REVIEW BEFORE PUBLICATION** *(Do not claim full legal compliance without formal counsel sign-off under India's DPDP Act, 2023, IT Rules 2021, and Consumer Protection (E-Commerce) Rules 2020.)*

---

## 1. Public URL & Accessibility Verification

| Requirement | Observed State | Status |
|---|---|---|
| Official Kissan Mithar Domain | `https://kissanmithar.com/privacy-policy` and `https://kissanmithar.com/privacy` | **Live HTTPS (`HTTP/2 200` via CloudFront + Nginx `1.27.5`)** |
| No Login Required | Public SPA route in `web/src/App.tsx:69` (`LegalPage.tsx`) | **Verified** |
| HTML Page (Not PDF) | `content-type: text/html` | **Verified** |
| Accessible Worldwide | Served via CloudFront CDN | **Verified** |
| Sync Status Between Repo & Live Site | Updated text in `web/src/data/legalContent.ts`, `web/src/pages/public/DeleteAccountPage.tsx`, and `kissan_mithar_app/lib/features/legal/presentation/legal_screen.dart` compiles cleanly (`npm run build` passed in `3.26s`) | **Pending Web Deploy:** Must deploy `web/` via CI/AWS SAM so `kissanmithar.com/privacy-policy` & `/delete-account` reflect the updated build live |

---

## 2. Discrepancies Corrected During Compliance Audit

1. **Removed Unimplemented Crash Reporting / Analytics Claims:**
   - Earlier `web/src/data/legalContent.ts:51` stated the app collected *"phone model, Android version, app version and crash reports"*. Verified codebase contains **no** Firebase Crashlytics, Sentry, or analytics SDKs (`analytics-service` only aggregates operational DB counts). Updated policy to accurately disclose actual session/security metadata (`platform`, `User-Agent`, `IP address`, optional `deviceLabel`).
2. **Removed Client Supabase Reference:**
   - Earlier `legal_screen.dart:93` claimed uploaded media was stored in *"Cloudinary/Supabase repositories"*. Supabase client initialization has been disabled on mobile (`env_config.dart`). Updated in-app text to reflect AWS, PostgreSQL, S3 `VoiceBucket`, and Cloudinary.
3. **Disclosed Third-Party Processors Accurately:**
   - Added explicit disclosures in both `legalContent.ts` and `legal_screen.dart` for **Amazon Web Services** (API hosting, database, private S3 voice clips with 180-day auto-expiry), **Cloudinary** (photos & voice notes), **Fast2SMS** (OTP SMS), **Google Maps & Geocoding API** (maps & village resolution), **Open-Meteo** (coordinate weather), and **Google Gemini / Groq** (voice transcription & KM 360 AI replies — clarifying that leaf disease images go directly to KM 360 ML and are *not* sent to Gemini/Groq).
4. **Aligned Account Deletion Disclosures:**
   - Updated both policies to cite both self-service flows: in-app `Profile > Settings > Delete Account` (OTP-verified) and external web `https://kissanmithar.com/delete-account`, plus 90-day redacted security audit log retention and statutory financial order hold rules.

---

## 3. Unresolved Owner & Legal Review Items (Action Required)

| Item | Current State in Repo | Owner / Legal Decision Needed |
|---|---|---|
| **MCA Corporate Details in `web/src/config/company.ts`** | `cin: ''`, `incorporationDate: ''`, `registeredOffice: 'Gadwal, Telangana, India'` (whereas `trademark/TM-A-draft.md` records `U46909TS2026PTC227004`, `2026-12-02`, and full Gorlakhan Doddi address) | Confirm exact registered office address from MCA master data before populating `web/src/config/company.ts` (avoided publishing unconfirmed values automatically). |
| **Standardized Support Email** | `web/src/config/company.ts` & `legal_screen.dart` use `info@kissanmithar.com`, while `play_store_listing/README.md` uses `support@kissanmithar.com` | Owner decision to standardize one Play Console contact & privacy mailbox (or verify both route to the same monitored inbox). |
| **In-App Legal Translations (`legal_screen.dart`)** | Currently renders English text; `web/src/pages/public/LegalPage.tsx` marks English as governing text across languages | Have native speakers/counsel review Telugu, Hindi, and Kannada summaries if regional legal translations are added in-app. |
| **DPDP Act 2023 Formal Legal Sign-Off** | Drafted for DPDP Act 2023 & IT Rules 2021 alignment (`legalContent.ts:2` comments *"Have a lawyer review before launch"*) | Formal review by qualified Indian legal counsel prior to Play Store launch. |
| **Consent Notice Before Login (`PhoneAuthScreen`)** | Added pre-login HTTPS & profile disclosure + `Privacy Policy & Terms` link in `phone_auth_screen.dart` | Confirm whether legal counsel also requires an explicit "I agree" checkbox prior to OTP submission under DPDP Act 2023. |
| **Data Processing Agreements (DPAs) & Cross-Border Storage** | `legalContent.ts` notes hosting on AWS (Australia `ap-southeast-2` Lambda region); Fast2SMS, Gemini, Groq, Cloudinary, Open-Meteo, Google Cloud also process data | Owner to verify DPAs / terms compliance with each third-party vendor for cross-border processing under DPDP Act 2023. |
