# Kissan Mithar — Google Play App Signing & Upload Key Setup

**Company:** Kissan Mithar Private Limited  
**Package ID:** `com.kissanmithar.app`  
**Enrollment Model:** Google Play App Signing (Google holds the app signing key; Kissan Mithar Private Limited holds the upload key).

> **Security Policy:** Private keys, keystore files (`.jks` / `.keystore`), and passwords are **never** stored in Git, build reports, CI logs, or plain repository documentation.

---

## 1. Upload Keystore Specification

- **Local Keystore Location (Outside Git):** `~/.kissanmithar-signing/kissanmithar-upload.jks`
- **Gradle Signing Properties (Gitignored):** `kissan_mithar_app/android/key.properties`
- **Keystore Type:** `PKCS12`
- **Key Alias:** `kissanmithar_upload`
- **Key Algorithm / Size:** `RSA` `2048-bit`
- **Signature Algorithm:** `SHA384withRSA`
- **Validity:** `10,000` days (`2026-12-18` to `2054-05-05`)
- **Certificate Owner / Issuer:** `CN=Kissan Mithar Upload Key, OU=Engineering, O=Kissan Mithar Private Limited, L=Mahabubnagar, ST=Telangana, C=IN`
- **Public Certificate Fingerprints (Safe to Share for API Restrictions / Verification):**
  - `SHA-1`: `98:DD:39:37:47:27:24:90:10:3F:AC:62:F9:44:7E:4F:26:CD:28:A5`
  - `SHA-256`: `42:EF:93:CA:57:CA:A8:4B:0B:96:78:98:01:CE:BB:C8:DD:16:8D:F1:03:96:12:0B:39:9E:9F:32:F7:70:56:BC`

---

## 2. Git Ignore Protections

Verified ignored in repository `.gitignore` and `kissan_mithar_app/android/.gitignore`:
- `*.jks` / `**/*.jks`
- `*.keystore` / `**/*.keystore`
- `key.properties`
- `android/local.properties` (`/local.properties`)
- `*.env`, `*.env.local`, `.env.production`, `.env.lambda`
- `*.aab`, `build/`

---

## 3. Google Play App Signing Onboarding Steps

1. In Google Play Console, create the app for `com.kissanmithar.app`.
2. Under **Test and release > Setup > App signing**, opt in to **Play App Signing** and choose *"Let Google manage and protect your app signing key"* (recommended for new apps).
3. Upload `release/google-play/KissanMithar-release.aab` to the **Internal testing** track; Google Play automatically registers the `kissanmithar_upload` public certificate (`SHA-256` above) as the authorized upload key.
4. Once Play App Signing generates the **App signing key certificate** (`SHA-1` / `SHA-256` shown in Play Console), register **both** the **App signing key SHA-1** and **Upload key SHA-1** in Google Cloud Console under Android restrictions for `com.kissanmithar.app` (Maps SDK) and Firebase (when enabled).

---

## 4. Secure Backup Instructions

1. Copy `~/.kissanmithar-signing/kissanmithar-upload.jks` (not just `key.properties`) into **two separate offline/encrypted locations** owned by Kissan Mithar Private Limited:
   - Encrypted corporate password manager vault (attached file + stored `storePassword`, `keyPassword`, and `keyAlias`).
   - Hardware-encrypted offline backup drive stored in company safe custody.
2. Export the public PEM certificate for reference/verification only:
   ```bash
   keytool -export -rfc \
     -keystore ~/.kissanmithar-signing/kissanmithar-upload.jks \
     -alias kissanmithar_upload \
     -file kissanmithar-upload-cert.pem
   ```
3. Never transmit `.jks` files or passwords via unencrypted email, chat, or CI logs. In GitHub Actions, encode the keystore as base64 in an encrypted Organization/Environment Secret (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS`) and decode into a temporary runner path cleared after `bundleRelease`.

---

## 5. Upload Key Recovery or Rotation Procedure

Because **Google Play App Signing** separates the *App Signing Key* (held by Google) from the *Upload Key* (held by Kissan Mithar Private Limited), losing or compromising the upload key does **not** lock you out of updating your app:

1. **Generate a New Upload Keystore & Export Public Certificate (PEM):**
   ```bash
   keytool -genkeypair -v \
     -keystore ~/.kissanmithar-signing/kissanmithar-upload-v2.jks \
     -storetype PKCS12 \
     -alias kissanmithar_upload_v2 \
     -keyalg RSA -keysize 2048 -validity 10000

   keytool -export -rfc \
     -keystore ~/.kissanmithar-signing/kissanmithar-upload-v2.jks \
     -alias kissanmithar_upload_v2 \
     -file upload_certificate_v2.pem
   ```
2. **Request Upload Key Reset in Play Console:**
   - Account Owner signs in to Google Play Console → **Setup > App signing**.
   - Click **Request upload key reset**, state the reason (lost or compromised), and upload `upload_certificate_v2.pem`.
3. **Wait for Google Verification & Activation:**
   - Google reviews the request and notifies the Account Owner by email when the new upload key takes effect (typically up to 48 hours from approval).
4. **Update Local/CI Signing Config & Revoke Old Access:**
   - Update `kissan_mithar_app/android/key.properties` and CI secrets to point to the new keystore and remove compromised CI/local credentials.
