# Kissan Mithar authentication architecture

How a farmer signs in, stays signed in, and signs out.

## 1. Flow

```
App opens → Splash → read secure session → (renew if needed) → Home
                     no session → Language → Mobile → OTP → Name → Village → Home
```

- A signed-in farmer never sees language selection, mobile number or OTP again.
- Unfinished first-run steps (name, village) resume where they stopped, on any phone; the server reports the next step.

## 2. Sign-in (identity-service)

- `POST /auth/send-phone-otp`: the code is never returned in the reply or logged.
  - Codes are stored hashed (HMAC with `OTP_HASH_PEPPER`) in `phone_otps`.
  - A code works for 5 minutes, allows 5 attempts, and a new one can be sent after 30 seconds.
- `POST /auth/verify-phone-otp`: returns an access token, a refresh token and the onboarding status.
- **Current setting:** `AUTH_FIXED_OTP` (a fixed code, no SMS) at the owner's request until SMS (Fast2SMS) website verification and template are ready. `AUTH_TEST_NUMBERS` holds secret test logins.

## 3. Staying signed in

| Piece | Behaviour |
|---|---|
| Access token | Short-lived JWT (`FARMER_ACCESS_TOKEN_TTL`, default 1 day) |
| Refresh token | Random 256-bit (`kmr1.` prefix), stored hashed in `auth_sessions` |
| Rotation | Each refresh issues a new refresh token and retires the old one |
| Reuse detection | An old refresh token used again revokes the whole session family (`REUSE_DETECTED`); two refreshes racing within 60 s get `REFRESH_STALE` instead |
| Expiry | Sliding: the session ends after `FARMER_SESSION_IDLE_DAYS` (365) without use |
| Revocation | `POST /auth/logout` revokes the session on the server |

**App (`lib/core/session/`):**
- Tokens are kept in `flutter_secure_storage`: Keychain on iOS, Keystore-backed encrypted storage on Android. Never in plain preferences or logs.
- `SessionManager` renews the access token 2 minutes before it expires, or when a request gets a 401.
- Many requests failing together share **one** renewal (deduplication), then retry.
- The farmer is logged out **only** when the server says the session is over (expired, revoked, reused), **never** because of a network failure.
- Offline with an expired access token: the farmer stays signed in, cached screens and voice still work, and renewal is retried when the network returns.

## 4. Logout

Profile → Logout:
1. A localized confirmation appears.
2. The farmer confirms.
3. The session is revoked on the server.
4. Secure tokens are cleared, along with private caches: profile, onboarding step, and the personal greeting audio.
5. The app returns to sign-in.

## 5. Security notes

- No OTP in responses or logs; attempt limits and resend cooldown apply.
- Staff sessions are separate. Staff routes need permissions resolved by the gateway from the database.
- The old auto-login as a demo farmer and the "Dev OTP" screen were removed.
- **Outstanding:** Redis-backed shared rate limits (limits are currently per Lambda instance), real SMS via Fast2SMS, and rotation of the remaining leaked provider keys.
