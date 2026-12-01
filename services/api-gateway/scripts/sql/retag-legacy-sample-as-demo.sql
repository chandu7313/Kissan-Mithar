-- =============================================================================
-- One-off data fix: retag the pre-tagging sample records as DEMO
--
-- Six farmer profiles were created on 2026-10-21 by an early sample seed, before
-- data provenance existed. 20261202_district_operations.sql therefore defaulted
-- them to PRODUCTION and they appeared in the production portal. The owner
-- confirmed on 2026-12-01 that they are sample data.
--
-- The same seed also wrote three crop advisories (with an invented spray
-- schedule) and seven illustrative mandi prices; every row of those two tables
-- created before provenance existed (2026-11-30) is sample data as well.
--
-- This moves them, and the records linked to them, into their own demo batch
-- (separate from DEMO-GADWAL-V1, so the Gadwal cleanup never touches them).
-- The three expert accounts from the same seed are NOT retagged: they are staff
-- sign-in accounts. Nothing is deleted. Reverse with
-- retag-legacy-sample-revert.sql.
--
-- Requires 20261203_provenance_consultations_orchards_devices.sql and
-- 20261204_provenance_advisories_mandi.sql. Safe to re-run.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f scripts/sql/retag-legacy-sample-as-demo.sql
-- =============================================================================

BEGIN;

INSERT INTO "demo_dataset_batches" ("id", "label", "environment", "seedVersion", "status", "summary", "createdBy")
VALUES ('DEMO-LEGACY-SAMPLE', 'Pre-provenance sample farmers (seeded 2026-10-21)', 'DEMO', 'legacy-2026-10-21', 'ACTIVE',
        '{"note": "Retagged from PRODUCTION on 2026-12-01 at the owner''s request"}'::jsonb, 'retag-legacy-sample-as-demo.sql')
ON CONFLICT ("id") DO NOTHING;

CREATE TEMP TABLE legacy_farmers ON COMMIT DROP AS
SELECT "id" FROM "farmers"
WHERE "id" IN ('FARMER-5521', 'FARMER-6634', 'FARMER-7745', 'FARMER-9821', 'FARMER-4412', 'FARMER-3390')
  AND ("dataEnvironment" = 'PRODUCTION' OR "demoBatchId" = 'DEMO-LEGACY-SAMPLE');

UPDATE "farmers" SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA',
       "sourceReference" = 'Early sample seed, 2026-10-21'
WHERE "id" IN (SELECT "id" FROM legacy_farmers) AND "dataEnvironment" = 'PRODUCTION';

UPDATE "notifications"    SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA'
WHERE "farmerId" IN (SELECT "id" FROM legacy_farmers) AND "dataEnvironment" = 'PRODUCTION';
UPDATE "consultations"    SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA'
WHERE "farmerId" IN (SELECT "id" FROM legacy_farmers) AND "dataEnvironment" = 'PRODUCTION';
UPDATE "orchard_requests" SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA'
WHERE "farmerId" IN (SELECT "id" FROM legacy_farmers) AND "dataEnvironment" = 'PRODUCTION';
UPDATE "devices"          SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA'
WHERE "farmerId" IN (SELECT "id" FROM legacy_farmers) AND "dataEnvironment" = 'PRODUCTION';

UPDATE "crop_advisories" SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA',
       "sourceReference" = 'Early sample seed, 2026-10-21'
WHERE "createdAt" < '2026-11-30' AND "dataEnvironment" = 'PRODUCTION';
UPDATE "mandi_prices"    SET "dataEnvironment" = 'DEMO', "demoBatchId" = 'DEMO-LEGACY-SAMPLE', "sourceType" = 'SYNTHETIC_DEMO_DATA',
       "sourceReference" = 'Illustrative prices from early sample seed — not live market data'
WHERE "createdAt" < '2026-11-30' AND "dataEnvironment" = 'PRODUCTION';

COMMIT;
