-- =============================================================================
-- Kissan Mithar — the farmer's confirmed name from first-run onboarding (idempotent, additive only)
--
-- farmers.nameLatin:       the confirmed name in English letters, when known (staff search).
-- farmers.nameSource:      VOICE (said, then confirmed by the farmer) or TYPED.
-- farmers.nameConfirmedAt: when the farmer confirmed it. Null for older accounts; those count
--                          as done when they already have a real name (not the 'farmer' placeholder).
--
-- Owner service: identity-service (written by PUT /farmers/me/onboarding).
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261219_farmer_name_onboarding.sql
-- =============================================================================

BEGIN;

ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "nameLatin" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "nameSource" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "nameConfirmedAt" TIMESTAMP(3);

COMMIT;
