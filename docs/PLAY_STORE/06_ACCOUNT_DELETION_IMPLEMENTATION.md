# Kissan Mithar — Account Deletion Architecture & Verification

**Application:** Kissan Mithar (`com.kissanmithar.app`)  
**Company:** Kissan Mithar Private Limited  
**In-App Path:** `Profile > Settings > Delete Account`  
**External Web Path:** `https://kissanmithar.com/delete-account` *(also `/account-deletion`)*

---

## 1. End-to-End Deletion Flows Implemented

### A. In-App Self-Service Deletion
1. User navigates to **Profile → Settings → Delete Account** (`kissan_mithar_app/lib/features/profile/presentation/screens/profile_screen.dart`).
2. Dialog displays clear localized summary (`en`, `te`, `hi`, `kn`) of deleted vs. retained records and accepts optional feedback reason.
3. User taps **Send Verification OTP** → `ProfileNotifier.sendAccountDeletionOtp()` (`profile_provider.dart`) calls `POST /api/auth/account-deletion/send-otp` for their registered mobile number.
4. User enters the 6-digit OTP and checks explicit permanent deletion acknowledgement.
5. App invokes `DELETE /api/farmers/me` with `{ otp, reason }` (`ProfileNotifier.deleteMyAccount()`).
6. On HTTP `200`, the app calls `profileProvider.notifier.logout()` and `authProvider.notifier.logout()`, wiping `FlutterSecureStorage` (`km_session_v1`), `SharedPreferences`, local cached greeting audio (`GreetingVoice.forgetOnThisPhone()`), and routing back to `/language`.

### B. External Web Deletion (`https://kissanmithar.com/delete-account`)
1. Accessible publicly over HTTPS without app reinstallation or prior login (`web/src/pages/public/DeleteAccountPage.tsx`, `web/src/App.tsx`, linked from `SiteFooter.tsx`).
2. User enters their 10-digit Indian mobile number → calls `POST /api/auth/account-deletion/send-otp` (rate-limited by `otpSendIpLimiter` and `otpSendLimiter`).
3. User enters the 6-digit SMS OTP and checks permanent deletion confirmation → calls `POST /api/auth/account-deletion/confirm` with `{ phoneNumber, otp, confirmPermanentDeletion: true, reason? }` (rate-limited by `otpVerifyLimiter`).
4. Note: `AccountDeletionService.deleteByPhoneWithOtp` resolves the farmer record **only after** `PhoneOtpService.verify` succeeds, preventing unauthenticated account enumeration.

---

## 2. Backend Cascade, Media Cleanup & Statutory Retention

Implemented across `services/identity-service/src/services/accountDeletion.service.ts`, `services/identity-service/src/routes/farmer.routes.ts`, `services/identity-service/src/routes/auth.routes.ts`, `services/api-gateway/src/rbac/routePolicy.ts`, `services/agricultural-ai-service/src/routes/internal.routes.ts`, `services/media-service/src/routes/media.routes.ts`, and `template.yaml`.

| Data Store / Record Type | Action Taken on Account Deletion | Mechanism & Notes |
|---|---|---|
| **Core Farmer Profile** (`farmers`) | **Hard Deleted** | `tx.farmer.delete({ where: { id: farmerId } })` inside Prisma `$transaction`. |
| **Consultations, Orchard Plans, Fertilizer & Disease Requests, Labour Requests, Agri Bazaar Listings/Requests, Notifications, Devices, Farms, Advisory Cases, Support Tickets, Field Visits, Farm Record Book** | **Hard Deleted (Cascade)** | Cascaded atomically by PostgreSQL `ON DELETE CASCADE` on `Farmer`. |
| **KM 360 Conversations, Messages & Memory** (`conversation_sessions`, `chat_messages`, `farmer_memories`) | **Hard Deleted (Cascade)** | Cascaded atomically on `Farmer` delete. |
| **Non-FK Farmer Records** (`agri_recommendations`, `crop_cycles`, `soil_tests`, `farmer_location_changes`, `auth_sessions`, `phone_otps`) | **Hard Deleted** | Explicitly deleted via `deleteMany` inside the transaction (`AccountDeletionService`). |
| **Personal Voice Greetings in S3** (`voice/farmers/<farmerId>/*`) | **Deleted Immediately** | `identity-service` calls HMAC-signed `DELETE /internal/farmers/:farmerId/voice` on `agricultural-ai-service` (`GreetingVoice.deleteFor`). *(180-day S3 lifecycle rule also acts as safety backstop.)* |
| **Uploaded Cloudinary Images & Voice Clips** | **Best-Effort Destroyed** | Collected URLs from profile, requests, listings, and chats are posted via HMAC-signed `POST /internal/cleanup` to `media-service` (`cloudinary.uploader.destroy` when `CLOUDINARY_API_KEY` & `CLOUDINARY_API_SECRET` are set in environment). Local dev `/tmp` files expire ephemerally per Lambda container lifecycle. |
| **ML Inference Audit Logs** (`prediction_audit_logs`) | **De-identified** | `farmerId` set to `null`. |
| **Security Audit Logs** (`auth_audit_logs`, `access_audit_logs`) | **PII Redacted (Retained 90 Days)** | `userName` set to `'[deleted]'`, `userEmail`/`actorEmail` set to `null`, `metadata` stripped and replaced with non-PII `deletionReference`; one anonymized receipt row recorded (`event: 'ACCOUNT_DELETED'`). Auto-purged at 90 days via `CleanupService`. |
| **Settled Commerce Orders** (`orders` with `paymentStatus = 'SUCCESS'` or `orderStatus` in `CONFIRMED`/`DISPATCHED`/`DELIVERED`) | **Legal Retention Hold (`HTTP 409`)** | Protects statutory financial/tax accounting ledgers from silent premature destruction; directs user to `info@kissanmithar.com` with `deletionReference` for legal/accounting archival handling. *(Note: current v1 farmer mobile app does not use paid `Order` checkout.)* |

---

## 3. Verification Status & Remaining Deployment Steps

1. **Automated Unit Tests (`services/identity-service/test/accountDeletion.test.ts`):** **13 PASSED, 0 FAILED** covering `DELETE /farmers/me` auth guard (`401`), missing confirmation checkbox rejection (`400`), OTP rate limiting & wrong OTP rejection (`OTP_INVALID`), successful OTP-verified web deletion, PII audit redaction, statutory settled-order hold (`409 LEGAL_RETENTION_HOLD`), and OTP-verified in-app `DELETE /farmers/me`.
2. **Backend Build & Existing Suites:** `identity-service` (`prisma generate && tsc`), `media-service` (`tsc`), `api-gateway` (`prisma generate && tsc`), and `web` (`npm run build`) all compiled with zero errors.
3. **Deployment Required Before Store Review:** The updated backend (`identity-service`, `agricultural-ai-service`, `media-service`, `api-gateway`, `template.yaml` SAM env vars) and updated `web/` SPA must be deployed to AWS so `https://kissanmithar.com/delete-account` and live deletion APIs work on `api.kissanmithar.com` during Google Play review.
4. **Google Play Reviewer Note:** If Google Play reviewers test `Profile > Settings > Delete Account` using an `AUTH_TEST_NUMBERS` credential, the reviewer account would be deleted once tested — provide clear instructions or a fresh secondary test number in Play Console App Access instructions.
