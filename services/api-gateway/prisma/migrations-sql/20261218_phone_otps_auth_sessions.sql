-- =============================================================================
-- Kissan Mithar — farmer SMS login codes and app sessions (idempotent, additive only)
--
-- phone_otps:    one row per SMS login code. Only an HMAC of phone + code is stored,
--                never the code. Codes expire after 5 minutes and lock after 5 wrong tries.
-- auth_sessions: keeps a farmer logged in on their phone. The app holds a refresh token;
--                only its SHA-256 is stored. Rotated on every use ("family" = one login on
--                one phone); revokedAt/revokeReason record logout or a detected copy.
--
-- Owner service: identity-service. Nothing reads these tables outside it.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261218_phone_otps_auth_sessions.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS "phone_otps" (
    "id"          TEXT         NOT NULL,
    -- Last 10 digits of the mobile number.
    "phone"       TEXT         NOT NULL,
    "codeHash"    TEXT         NOT NULL,
    "expiresAt"   TIMESTAMP(3) NOT NULL,
    "attempts"    INTEGER      NOT NULL DEFAULT 0,
    "consumedAt"  TIMESTAMP(3),
    "requestIp"   TEXT,
    -- SMS provider that sent it (fast2sms) and its message id.
    "provider"    TEXT,
    "providerRef" TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "phone_otps_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "phone_otps_phone_created_idx" ON "phone_otps"("phone", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "phone_otps_expires_idx" ON "phone_otps"("expiresAt");

CREATE TABLE IF NOT EXISTS "auth_sessions" (
    "id"               TEXT         NOT NULL,
    "userId"           TEXT         NOT NULL,
    "role"             TEXT         NOT NULL DEFAULT 'FARMER',
    "familyId"         TEXT         NOT NULL,
    "refreshTokenHash" TEXT         NOT NULL,
    "deviceLabel"      TEXT,
    "userAgent"        TEXT,
    "ipAddress"        TEXT,
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt"        TIMESTAMP(3) NOT NULL,
    "revokedAt"        TIMESTAMP(3),
    -- ROTATED (replaced by replacedById), SUPERSEDED (issued but never received), LOGOUT,
    -- REUSE_DETECTED, ACCOUNT_GONE
    "revokeReason"     TEXT,
    "replacedById"     TEXT,
    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_sessions_refresh_hash_key" ON "auth_sessions"("refreshTokenHash");
CREATE INDEX IF NOT EXISTS "auth_sessions_user_idx" ON "auth_sessions"("userId");
CREATE INDEX IF NOT EXISTS "auth_sessions_family_idx" ON "auth_sessions"("familyId");

-- Services connect as the table owner; this blocks the public Supabase REST roles.
ALTER TABLE "phone_otps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_sessions" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    -- The Supabase roles do not exist on a plain local Postgres.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'REVOKE ALL ON TABLE "phone_otps", "auth_sessions" FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'REVOKE ALL ON TABLE "phone_otps", "auth_sessions" FROM authenticated';
    END IF;
END $$;

COMMIT;
