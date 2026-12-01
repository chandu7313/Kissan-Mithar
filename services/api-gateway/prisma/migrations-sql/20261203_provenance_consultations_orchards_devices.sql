-- =============================================================================
-- Kissan Mithar — data provenance for consultations, orchard requests, devices
-- (idempotent, additive only)
--
-- 20261202_district_operations.sql added dataEnvironment / sourceType /
-- sourceReference / demoBatchId to the operational tables. These three tables
-- also hold farmer-linked records that can be demo or test data, so they get the
-- same columns and constraints. Existing rows default to PRODUCTION.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261203_provenance_consultations_orchards_devices.sql
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.km_add_constraint(tbl TEXT, cname TEXT, ddl TEXT) RETURNS VOID AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = cname) THEN
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', tbl, cname, ddl);
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION pg_temp.km_add_provenance(tbl TEXT) RETURNS VOID AS $$
BEGIN
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "dataEnvironment" TEXT NOT NULL DEFAULT ''PRODUCTION''', tbl);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "sourceType" TEXT', tbl);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "sourceReference" TEXT', tbl);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "demoBatchId" TEXT', tbl);
  PERFORM pg_temp.km_add_constraint(tbl, tbl || '_data_env_chk', 'CHECK ("dataEnvironment" IN (''DEMO'', ''TEST'', ''PRODUCTION''))');
  PERFORM pg_temp.km_add_constraint(tbl, tbl || '_source_type_chk',
    'CHECK ("sourceType" IS NULL OR "sourceType" IN (''OFFICIAL_MASTER_DATA'', ''VERIFIED_BUSINESS_DATA'', ''SYNTHETIC_DEMO_DATA'', ''IMPORTED_DATA'', ''USER_SUBMITTED_DATA''))');
  PERFORM pg_temp.km_add_constraint(tbl, tbl || '_demo_batch_fk', 'FOREIGN KEY ("demoBatchId") REFERENCES "demo_dataset_batches"("id") ON DELETE RESTRICT');
  -- A DEMO row must belong to a demo batch; a PRODUCTION row must never carry one
  PERFORM pg_temp.km_add_constraint(tbl, tbl || '_demo_batch_chk',
    'CHECK (("dataEnvironment" = ''PRODUCTION'' AND "demoBatchId" IS NULL) OR ("dataEnvironment" = ''DEMO'' AND "demoBatchId" IS NOT NULL) OR "dataEnvironment" = ''TEST'')');
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I ("dataEnvironment")', tbl || '_data_env_idx', tbl);
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I ("demoBatchId")', tbl || '_demo_batch_idx', tbl);
END;
$$ LANGUAGE plpgsql;

SELECT pg_temp.km_add_provenance('consultations');
SELECT pg_temp.km_add_provenance('orchard_requests');
SELECT pg_temp.km_add_provenance('devices');

COMMIT;
