-- =============================================================================
-- Kissan Mithar — farmer location from onboarding (idempotent, additive only)
--
-- farmers: where the farmer registered (home / current location), separate from their farms
--   (farms.districtId/mandalId/villageId already holds each farm's own place).
--   mandal                text name of the mandal (ids stay in mandalId)
--   latitude, longitude   the phone's GPS fix when the farmer confirmed (null when picked by hand)
--   locationAccuracyM     GPS accuracy in metres
--   locationSource        GPS | MANUAL | STAFF
--   locationStatus        VILLAGE | MANDAL | DISTRICT | UNLISTED (outside our geography: names only)
--   locationCapturedAt    when the GPS fix was taken
--   locationConfirmedAt   when the farmer (or staff) confirmed it; null for older accounts
--   pinCode               only when the map service gave one
--
-- farmer_location_changes: every change of a farmer's location (who, when, why, before, after).
-- geo_villages.latitude/longitude: village centre when known (for nearest-village matching).
-- geo_resolve_cache: map-service answers per ~110 m cell, so a place is looked up once.
--   Holds place names only, never who asked.
--
-- Owner services: identity-service (farmers, farmer_location_changes),
--                 field-service (geo_resolve_cache, geo_villages).
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261220_farmer_location.sql
-- =============================================================================

BEGIN;

ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "mandal" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "locationAccuracyM" DOUBLE PRECISION;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "locationSource" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "locationStatus" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "locationCapturedAt" TIMESTAMP(3);
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "locationConfirmedAt" TIMESTAMP(3);
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "pinCode" TEXT;

CREATE TABLE IF NOT EXISTS "farmer_location_changes" (
  "id"            TEXT PRIMARY KEY,
  "farmerId"      TEXT NOT NULL REFERENCES "farmers"("id") ON DELETE CASCADE,
  "changedById"   TEXT NOT NULL,
  "changedByRole" TEXT NOT NULL,
  "reason"        TEXT,
  "before"        JSONB NOT NULL,
  "after"         JSONB NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "farmer_location_changes_farmer_idx" ON "farmer_location_changes" ("farmerId", "createdAt");
ALTER TABLE "farmer_location_changes" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "geo_villages" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;
ALTER TABLE "geo_villages" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;
ALTER TABLE "geo_villages" ADD COLUMN IF NOT EXISTS "coordSource" TEXT;

CREATE TABLE IF NOT EXISTS "geo_resolve_cache" (
  "cellKey"   TEXT PRIMARY KEY,
  "provider"  TEXT NOT NULL,
  "payload"   JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "geo_resolve_cache" ENABLE ROW LEVEL SECURITY;

COMMIT;
