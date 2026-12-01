-- Reverts retag-legacy-sample-as-demo.sql: puts batch DEMO-LEGACY-SAMPLE back into PRODUCTION.
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f scripts/sql/retag-legacy-sample-revert.sql
BEGIN;
UPDATE "mandi_prices"     SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL, "sourceReference" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "crop_advisories"  SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL, "sourceReference" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "devices"          SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "orchard_requests" SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "consultations"    SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "notifications"    SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
UPDATE "farmers"          SET "dataEnvironment" = 'PRODUCTION', "demoBatchId" = NULL, "sourceType" = NULL, "sourceReference" = NULL WHERE "demoBatchId" = 'DEMO-LEGACY-SAMPLE';
DELETE FROM "demo_dataset_batches" WHERE "id" = 'DEMO-LEGACY-SAMPLE';
COMMIT;
