-- =============================================================================
-- Kissan Mithar — District operations foundation (idempotent, ADDITIVE ONLY)
--
--   * Geography: states → districts → revenue divisions → mandals → villages (+ aliases)
--   * District administration: service switches, staff ↔ district assignments
--   * Data provenance: dataEnvironment / sourceType / sourceReference / demoBatchId
--   * Farm & crop management, soil tests, recommendations, advisory cases,
--     field visits, support tickets, machinery bookings, provider directory,
--     labour capacity, configurable master lists, operational activity log
--   * Extends existing tables (farmers, experts, labour_*, machinery_assets,
--     product_catalog, agri_product_*, notifications, orders) with nullable /
--     defaulted columns only. Nothing is dropped, renamed or rewritten.
--
-- Owner service for the new tables: field-service (district operations).
-- Apply BEFORE deploying the services that read these columns:
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261202_district_operations.sql
--
-- Then import the official geography master data (mandals & villages):
--   npm run geo:import          (services/api-gateway)
--
-- Rollback: see docs/district-ops/DATA_MODEL_ARCHITECTURE.md (drop the new
-- tables / columns in reverse order; existing data is untouched).
-- =============================================================================

BEGIN;

-- Helper: add a constraint only if it does not already exist
CREATE OR REPLACE FUNCTION pg_temp.km_add_constraint(tbl TEXT, cname TEXT, ddl TEXT) RETURNS VOID AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = cname) THEN
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', tbl, cname, ddl);
  END IF;
END;
$$ LANGUAGE plpgsql;

-- Helper: add the standard provenance columns to a table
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

-- -----------------------------------------------------------------------------
-- 1. Demo dataset batches (traceability for every synthetic record)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "demo_dataset_batches" (
    "id"          TEXT         NOT NULL,
    "label"       TEXT         NOT NULL,
    "environment" TEXT         NOT NULL DEFAULT 'DEMO',
    "seedVersion" TEXT         NOT NULL,
    "districtId"  TEXT,
    "status"      TEXT         NOT NULL DEFAULT 'ACTIVE',
    "summary"     JSONB,
    "createdBy"   TEXT,
    "seededAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "demo_dataset_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "demo_dataset_batches_env_chk" CHECK ("environment" IN ('DEMO', 'TEST')),
    CONSTRAINT "demo_dataset_batches_status_chk" CHECK ("status" IN ('ACTIVE', 'CLEANED'))
);

-- -----------------------------------------------------------------------------
-- 2. Geography
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "geo_states" (
    "id"          TEXT         NOT NULL,
    "code"        TEXT         NOT NULL,
    "name"        TEXT         NOT NULL,
    "countryCode" TEXT         NOT NULL DEFAULT 'IN',
    "countryName" TEXT         NOT NULL DEFAULT 'India',
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_states_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_states_code_key" ON "geo_states"("code");

CREATE TABLE IF NOT EXISTS "geo_districts" (
    "id"                        TEXT             NOT NULL,
    "code"                      TEXT             NOT NULL,
    "name"                      TEXT             NOT NULL,
    "stateId"                   TEXT             NOT NULL,
    "headquarters"              TEXT,
    "areaSqKm"                  DOUBLE PRECISION,
    "publishedRevenueDivisions" INTEGER,
    "publishedRevenueMandals"   INTEGER,
    "publishedGramPanchayats"   INTEGER,
    "operationalStatus"         TEXT             NOT NULL DEFAULT 'PLANNED',
    "launchedAt"                TIMESTAMP(3),
    "notes"                     TEXT,
    "sourceType"                TEXT,
    "sourceReference"           TEXT,
    "verifiedAt"                TIMESTAMP(3),
    "createdAt"                 TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"                 TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_districts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "geo_districts_state_fk" FOREIGN KEY ("stateId") REFERENCES "geo_states"("id") ON DELETE RESTRICT,
    CONSTRAINT "geo_districts_status_chk" CHECK ("operationalStatus" IN ('PLANNED', 'ONBOARDING', 'ACTIVE_PILOT', 'ACTIVE', 'PAUSED', 'INACTIVE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_districts_code_key" ON "geo_districts"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "geo_districts_state_name_key" ON "geo_districts"("stateId", "name");

CREATE TABLE IF NOT EXISTS "geo_revenue_divisions" (
    "id"              TEXT         NOT NULL,
    "code"            TEXT         NOT NULL,
    "name"            TEXT         NOT NULL,
    "districtId"      TEXT         NOT NULL,
    "sourceReference" TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_revenue_divisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "geo_revenue_divisions_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_revenue_divisions_code_key" ON "geo_revenue_divisions"("code");

CREATE TABLE IF NOT EXISTS "geo_mandals" (
    "id"                TEXT         NOT NULL,
    "code"              TEXT         NOT NULL,
    "name"              TEXT         NOT NULL,
    "slug"              TEXT         NOT NULL,
    "districtId"        TEXT         NOT NULL,
    "revenueDivisionId" TEXT,
    "portalListCode"    INTEGER,
    "villageListStatus" TEXT         NOT NULL DEFAULT 'NOT_IMPORTED',
    "isActive"          BOOLEAN      NOT NULL DEFAULT true,
    "sourceType"        TEXT,
    "sourceReference"   TEXT,
    "verifiedAt"        TIMESTAMP(3),
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_mandals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "geo_mandals_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "geo_mandals_division_fk" FOREIGN KEY ("revenueDivisionId") REFERENCES "geo_revenue_divisions"("id") ON DELETE SET NULL,
    CONSTRAINT "geo_mandals_village_status_chk" CHECK ("villageListStatus" IN ('IMPORTED', 'NOT_PUBLISHED_ON_PORTAL', 'NOT_IMPORTED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_mandals_code_key" ON "geo_mandals"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "geo_mandals_district_name_key" ON "geo_mandals"("districtId", "name");

CREATE TABLE IF NOT EXISTS "geo_villages" (
    "id"              TEXT         NOT NULL,
    "officialCode"    TEXT,
    "codeScheme"      TEXT         NOT NULL DEFAULT 'DISTRICT_PORTAL_PUBLISHED',
    "name"            TEXT         NOT NULL,
    "mandalId"        TEXT         NOT NULL,
    "districtId"      TEXT         NOT NULL,
    "isActive"        BOOLEAN      NOT NULL DEFAULT true,
    "sourceType"      TEXT,
    "sourceReference" TEXT,
    "verifiedAt"      TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_villages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "geo_villages_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "geo_villages_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_villages_mandal_name_key" ON "geo_villages"("mandalId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "geo_villages_official_code_key" ON "geo_villages"("codeScheme", "officialCode");
CREATE INDEX IF NOT EXISTS "geo_villages_district_idx" ON "geo_villages"("districtId");

CREATE TABLE IF NOT EXISTS "geo_aliases" (
    "id"              TEXT         NOT NULL,
    "entityType"      TEXT         NOT NULL,
    "entityId"        TEXT         NOT NULL,
    "alias"           TEXT         NOT NULL,
    "normalizedAlias" TEXT         NOT NULL,
    "source"          TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "geo_aliases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "geo_aliases_entity_chk" CHECK ("entityType" IN ('STATE', 'DISTRICT', 'MANDAL', 'VILLAGE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "geo_aliases_entity_alias_key" ON "geo_aliases"("entityType", "entityId", "normalizedAlias");
CREATE INDEX IF NOT EXISTS "geo_aliases_lookup_idx" ON "geo_aliases"("entityType", "normalizedAlias");

-- -----------------------------------------------------------------------------
-- 3. District administration
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "district_service_configs" (
    "id"               TEXT         NOT NULL,
    "districtId"       TEXT         NOT NULL,
    "serviceKey"       TEXT         NOT NULL,
    "status"           TEXT         NOT NULL DEFAULT 'DISABLED',
    "commercialStatus" TEXT         NOT NULL DEFAULT 'NOT_LAUNCHED',
    "notes"            TEXT,
    "updatedById"      TEXT,
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "district_service_configs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "district_service_configs_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE CASCADE,
    CONSTRAINT "district_service_configs_status_chk" CHECK ("status" IN ('ENABLED', 'PILOT', 'DISABLED')),
    CONSTRAINT "district_service_configs_commercial_chk" CHECK ("commercialStatus" IN ('NOT_LAUNCHED', 'PILOT', 'OPERATIONAL'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "district_service_configs_key" ON "district_service_configs"("districtId", "serviceKey");

CREATE TABLE IF NOT EXISTS "district_staff_assignments" (
    "id"             TEXT         NOT NULL,
    "districtId"     TEXT         NOT NULL,
    "staffId"        TEXT         NOT NULL,
    "accountType"    TEXT         NOT NULL,
    "assignmentRole" TEXT         NOT NULL DEFAULT 'STAFF',
    "assignedById"   TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "district_staff_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "district_staff_assignments_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE CASCADE,
    CONSTRAINT "district_staff_assignments_type_chk" CHECK ("accountType" IN ('ADMIN', 'EXPERT')),
    CONSTRAINT "district_staff_assignments_role_chk" CHECK ("assignmentRole" IN ('DISTRICT_MANAGER', 'STAFF'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "district_staff_assignments_key" ON "district_staff_assignments"("districtId", "staffId");
CREATE INDEX IF NOT EXISTS "district_staff_assignments_staff_idx" ON "district_staff_assignments"("staffId");

-- Configurable master lists (soil types, labour skills, machinery categories, …)
CREATE TABLE IF NOT EXISTS "agri_master_values" (
    "id"        TEXT         NOT NULL,
    "listKey"   TEXT         NOT NULL,
    "value"     TEXT         NOT NULL,
    "label"     TEXT         NOT NULL,
    "labelTe"   TEXT,
    "sortOrder" INTEGER      NOT NULL DEFAULT 0,
    "isActive"  BOOLEAN      NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agri_master_values_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "agri_master_values_key" ON "agri_master_values"("listKey", "value");

-- Operational activity / communication log (status changes, notes, contact attempts)
CREATE TABLE IF NOT EXISTS "ops_activity_logs" (
    "id"              TEXT         NOT NULL,
    "entityType"      TEXT         NOT NULL,
    "entityId"        TEXT         NOT NULL,
    "districtId"      TEXT,
    "action"          TEXT         NOT NULL,
    "fromStatus"      TEXT,
    "toStatus"        TEXT,
    "channel"         TEXT,
    "note"            TEXT,
    "actorId"         TEXT,
    "actorRole"       TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ops_activity_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ops_activity_logs_entity_idx" ON "ops_activity_logs"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "ops_activity_logs_created_idx" ON "ops_activity_logs"("createdAt");

-- -----------------------------------------------------------------------------
-- 4. Provider directory, crops, farms, crop cycles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "service_providers" (
    "id"                 TEXT         NOT NULL,
    "code"               TEXT         NOT NULL,
    "providerType"       TEXT         NOT NULL,
    "displayName"        TEXT         NOT NULL,
    "districtId"         TEXT         NOT NULL,
    "mandalId"           TEXT,
    "villageId"          TEXT,
    "coverageVillageIds" TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "verificationStatus" TEXT         NOT NULL DEFAULT 'UNVERIFIED',
    "contactStatus"      TEXT         NOT NULL DEFAULT 'NOT_CONTACTED',
    "status"             TEXT         NOT NULL DEFAULT 'ACTIVE',
    "expertId"           TEXT,
    "notes"              TEXT,
    "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "service_providers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "service_providers_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "service_providers_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "service_providers_village_fk" FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE RESTRICT,
    CONSTRAINT "service_providers_expert_fk" FOREIGN KEY ("expertId") REFERENCES "experts"("id") ON DELETE SET NULL,
    CONSTRAINT "service_providers_type_chk" CHECK ("providerType" IN ('LABOUR_TEAM', 'MACHINERY_OWNER', 'AGRI_EXPERT', 'INPUT_SUPPLIER', 'PROCUREMENT_PARTNER', 'BUYER')),
    CONSTRAINT "service_providers_verif_chk" CHECK ("verificationStatus" IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED')),
    CONSTRAINT "service_providers_contact_chk" CHECK ("contactStatus" IN ('CONTACT_DISABLED', 'NOT_CONTACTED', 'CONTACTED', 'ONBOARDED')),
    CONSTRAINT "service_providers_status_chk" CHECK ("status" IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "service_providers_code_key" ON "service_providers"("code");
CREATE INDEX IF NOT EXISTS "service_providers_district_type_idx" ON "service_providers"("districtId", "providerType");
SELECT pg_temp.km_add_provenance('service_providers');

CREATE TABLE IF NOT EXISTS "crops" (
    "id"                 TEXT         NOT NULL,
    "code"               TEXT         NOT NULL,
    "name"               TEXT         NOT NULL,
    "nameTe"             TEXT,
    "category"           TEXT         NOT NULL,
    "scientificName"     TEXT,
    "seasons"            TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "typicalDurationDays" INTEGER,
    "suitableSoilTypes"  TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "waterRequirement"   TEXT,
    "growthStages"       TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "commonIssues"       TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "advisoryCategories" TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "knowledgeReferences" TEXT[]      NOT NULL DEFAULT ARRAY[]::TEXT[],
    "verificationStatus" TEXT         NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "status"             TEXT         NOT NULL DEFAULT 'ACTIVE',
    "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crops_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "crops_verif_chk" CHECK ("verificationStatus" IN ('PENDING_VERIFICATION', 'VERIFIED')),
    CONSTRAINT "crops_status_chk" CHECK ("status" IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "crops_code_key" ON "crops"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "crops_name_key" ON "crops"("name");
SELECT pg_temp.km_add_provenance('crops');

CREATE TABLE IF NOT EXISTS "farms" (
    "id"             TEXT             NOT NULL,
    "code"           TEXT             NOT NULL,
    "farmerId"       TEXT             NOT NULL,
    "name"           TEXT             NOT NULL,
    "districtId"     TEXT             NOT NULL,
    "mandalId"       TEXT             NOT NULL,
    "villageId"      TEXT             NOT NULL,
    "areaAcres"      DOUBLE PRECISION NOT NULL,
    "irrigationType" TEXT,
    "soilType"       TEXT,
    "landTenure"     TEXT,
    "locationNote"   TEXT,
    "status"         TEXT             NOT NULL DEFAULT 'ACTIVE',
    "createdAt"      TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "farms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "farms_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "farms_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "farms_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "farms_village_fk" FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE RESTRICT,
    CONSTRAINT "farms_area_chk" CHECK ("areaAcres" > 0 AND "areaAcres" <= 10000),
    CONSTRAINT "farms_tenure_chk" CHECK ("landTenure" IS NULL OR "landTenure" IN ('OWNED', 'LEASED', 'SHARED', 'UNKNOWN')),
    CONSTRAINT "farms_status_chk" CHECK ("status" IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "farms_code_key" ON "farms"("code");
CREATE INDEX IF NOT EXISTS "farms_farmer_idx" ON "farms"("farmerId");
CREATE INDEX IF NOT EXISTS "farms_geo_idx" ON "farms"("districtId", "mandalId", "villageId");
SELECT pg_temp.km_add_provenance('farms');

CREATE TABLE IF NOT EXISTS "crop_cycles" (
    "id"                  TEXT             NOT NULL,
    "code"                TEXT             NOT NULL,
    "farmId"              TEXT             NOT NULL,
    "farmerId"            TEXT             NOT NULL,
    "cropId"              TEXT             NOT NULL,
    "districtId"          TEXT             NOT NULL,
    "season"              TEXT             NOT NULL,
    "year"                INTEGER          NOT NULL,
    "sowingDate"          DATE,
    "expectedHarvestDate" DATE,
    "actualHarvestDate"   DATE,
    "areaAcres"           DOUBLE PRECISION NOT NULL,
    "irrigationMethod"    TEXT,
    "growthStage"         TEXT             NOT NULL DEFAULT 'LAND_PREPARATION',
    "status"              TEXT             NOT NULL DEFAULT 'PLANNED',
    "notes"               TEXT,
    "createdAt"           TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"           TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crop_cycles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "crop_cycles_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE,
    CONSTRAINT "crop_cycles_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "crop_cycles_crop_fk" FOREIGN KEY ("cropId") REFERENCES "crops"("id") ON DELETE RESTRICT,
    CONSTRAINT "crop_cycles_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "crop_cycles_season_chk" CHECK ("season" IN ('KHARIF', 'RABI', 'ZAID')),
    CONSTRAINT "crop_cycles_stage_chk" CHECK ("growthStage" IN ('LAND_PREPARATION', 'SOWING', 'GERMINATION', 'VEGETATIVE', 'FLOWERING', 'FRUITING', 'MATURITY', 'HARVESTED', 'COMPLETED')),
    CONSTRAINT "crop_cycles_status_chk" CHECK ("status" IN ('PLANNED', 'ACTIVE', 'HARVESTED', 'COMPLETED', 'FAILED', 'ABANDONED')),
    CONSTRAINT "crop_cycles_dates_chk" CHECK ("expectedHarvestDate" IS NULL OR "sowingDate" IS NULL OR "expectedHarvestDate" > "sowingDate"),
    CONSTRAINT "crop_cycles_actual_chk" CHECK ("actualHarvestDate" IS NULL OR "sowingDate" IS NULL OR "actualHarvestDate" > "sowingDate"),
    CONSTRAINT "crop_cycles_area_chk" CHECK ("areaAcres" > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "crop_cycles_code_key" ON "crop_cycles"("code");
CREATE INDEX IF NOT EXISTS "crop_cycles_farm_idx" ON "crop_cycles"("farmId");
CREATE INDEX IF NOT EXISTS "crop_cycles_farmer_idx" ON "crop_cycles"("farmerId");
CREATE INDEX IF NOT EXISTS "crop_cycles_district_status_idx" ON "crop_cycles"("districtId", "status");
SELECT pg_temp.km_add_provenance('crop_cycles');

-- -----------------------------------------------------------------------------
-- 5. Soil tests & recommendations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "soil_tests" (
    "id"                TEXT             NOT NULL,
    "code"              TEXT             NOT NULL,
    "sampleId"          TEXT             NOT NULL,
    "farmerId"          TEXT             NOT NULL,
    "farmId"            TEXT             NOT NULL,
    "districtId"        TEXT             NOT NULL,
    "mandalId"          TEXT             NOT NULL,
    "villageId"         TEXT             NOT NULL,
    "sampledAt"         DATE,
    "testedAt"          DATE,
    "testingSource"     TEXT,
    "testingSourceType" TEXT             NOT NULL DEFAULT 'UNKNOWN',
    "labVerified"       BOOLEAN          NOT NULL DEFAULT false,
    "ph"                DOUBLE PRECISION,
    "ecDsM"             DOUBLE PRECISION,
    "organicCarbonPct"  DOUBLE PRECISION,
    "nitrogenKgHa"      DOUBLE PRECISION,
    "phosphorusKgHa"    DOUBLE PRECISION,
    "potassiumKgHa"     DOUBLE PRECISION,
    "sulphurPpm"        DOUBLE PRECISION,
    "zincPpm"           DOUBLE PRECISION,
    "ironPpm"           DOUBLE PRECISION,
    "boronPpm"          DOUBLE PRECISION,
    "manganesePpm"      DOUBLE PRECISION,
    "copperPpm"         DOUBLE PRECISION,
    "soilType"          TEXT,
    "reportUrl"         TEXT,
    "reviewStatus"      TEXT             NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewedById"      TEXT,
    "reviewedAt"        TIMESTAMP(3),
    "reviewNotes"       TEXT,
    "followUpDueDate"   DATE,
    "previousTestId"    TEXT,
    "createdAt"         TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "soil_tests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "soil_tests_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "soil_tests_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE,
    CONSTRAINT "soil_tests_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "soil_tests_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "soil_tests_village_fk" FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE RESTRICT,
    CONSTRAINT "soil_tests_previous_fk" FOREIGN KEY ("previousTestId") REFERENCES "soil_tests"("id") ON DELETE SET NULL,
    CONSTRAINT "soil_tests_source_chk" CHECK ("testingSourceType" IN ('GOVT_SOIL_TESTING_LAB', 'PRIVATE_LAB', 'MOBILE_LAB', 'SYNTHETIC_DEMO', 'UNKNOWN')),
    CONSTRAINT "soil_tests_review_chk" CHECK ("reviewStatus" IN ('PENDING_REVIEW', 'UNDER_REVIEW', 'REVIEWED', 'REJECTED')),
    CONSTRAINT "soil_tests_ph_chk" CHECK ("ph" IS NULL OR ("ph" >= 0 AND "ph" <= 14)),
    -- A synthetic record can never be marked laboratory-verified
    CONSTRAINT "soil_tests_synthetic_lab_chk" CHECK (NOT ("testingSourceType" = 'SYNTHETIC_DEMO' AND "labVerified"))
);
CREATE UNIQUE INDEX IF NOT EXISTS "soil_tests_code_key" ON "soil_tests"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "soil_tests_sample_key" ON "soil_tests"("sampleId");
CREATE INDEX IF NOT EXISTS "soil_tests_farm_idx" ON "soil_tests"("farmId");
CREATE INDEX IF NOT EXISTS "soil_tests_review_idx" ON "soil_tests"("districtId", "reviewStatus");
SELECT pg_temp.km_add_provenance('soil_tests');

CREATE TABLE IF NOT EXISTS "advisory_cases" (
    "id"                  TEXT         NOT NULL,
    "code"                TEXT         NOT NULL,
    "farmerId"            TEXT         NOT NULL,
    "farmId"              TEXT,
    "cropCycleId"         TEXT,
    "districtId"          TEXT         NOT NULL,
    "mandalId"            TEXT         NOT NULL,
    "villageId"           TEXT         NOT NULL,
    "category"            TEXT         NOT NULL,
    "subject"             TEXT         NOT NULL,
    "description"         TEXT,
    "imageUrls"           TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "priority"            TEXT         NOT NULL DEFAULT 'MEDIUM',
    "status"              TEXT         NOT NULL DEFAULT 'NEW',
    "assignedExpertId"    TEXT,
    "recommendedAction"   TEXT,
    "supportingReference" TEXT,
    "expertReview"        TEXT,
    "diagnosisStatus"     TEXT         NOT NULL DEFAULT 'UNCONFIRMED',
    "followUpDate"        DATE,
    "resolvedAt"          TIMESTAMP(3),
    "createdById"         TEXT,
    "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "advisory_cases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "advisory_cases_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "advisory_cases_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE SET NULL,
    CONSTRAINT "advisory_cases_cycle_fk" FOREIGN KEY ("cropCycleId") REFERENCES "crop_cycles"("id") ON DELETE SET NULL,
    CONSTRAINT "advisory_cases_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "advisory_cases_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "advisory_cases_village_fk" FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE RESTRICT,
    CONSTRAINT "advisory_cases_expert_fk" FOREIGN KEY ("assignedExpertId") REFERENCES "experts"("id") ON DELETE SET NULL,
    CONSTRAINT "advisory_cases_priority_chk" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    CONSTRAINT "advisory_cases_status_chk" CHECK ("status" IN ('NEW', 'PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'RESOLVED', 'CLOSED')),
    CONSTRAINT "advisory_cases_diagnosis_chk" CHECK ("diagnosisStatus" IN ('UNCONFIRMED', 'EXPERT_CONFIRMED', 'NOT_APPLICABLE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "advisory_cases_code_key" ON "advisory_cases"("code");
CREATE INDEX IF NOT EXISTS "advisory_cases_farmer_idx" ON "advisory_cases"("farmerId");
CREATE INDEX IF NOT EXISTS "advisory_cases_expert_idx" ON "advisory_cases"("assignedExpertId");
CREATE INDEX IF NOT EXISTS "advisory_cases_status_idx" ON "advisory_cases"("districtId", "status");
SELECT pg_temp.km_add_provenance('advisory_cases');

CREATE TABLE IF NOT EXISTS "agri_recommendations" (
    "id"                 TEXT         NOT NULL,
    "code"               TEXT         NOT NULL,
    "farmerId"           TEXT         NOT NULL,
    "farmId"             TEXT,
    "cropCycleId"        TEXT,
    "soilTestId"         TEXT,
    "advisoryCaseId"     TEXT,
    "productId"          TEXT,
    "districtId"         TEXT         NOT NULL,
    "recommendationType" TEXT         NOT NULL,
    "growthStage"        TEXT,
    "issue"              TEXT,
    "recommendationText" TEXT         NOT NULL,
    "doseText"           TEXT,
    "referenceSource"    TEXT,
    "approvalStatus"     TEXT         NOT NULL DEFAULT 'DRAFT',
    "createdById"        TEXT,
    "approvedById"       TEXT,
    "approvedAt"         TIMESTAMP(3),
    "rejectionReason"    TEXT,
    "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agri_recommendations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agri_recommendations_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "agri_recommendations_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE SET NULL,
    CONSTRAINT "agri_recommendations_cycle_fk" FOREIGN KEY ("cropCycleId") REFERENCES "crop_cycles"("id") ON DELETE SET NULL,
    CONSTRAINT "agri_recommendations_soil_fk" FOREIGN KEY ("soilTestId") REFERENCES "soil_tests"("id") ON DELETE SET NULL,
    CONSTRAINT "agri_recommendations_case_fk" FOREIGN KEY ("advisoryCaseId") REFERENCES "advisory_cases"("id") ON DELETE SET NULL,
    CONSTRAINT "agri_recommendations_product_fk" FOREIGN KEY ("productId") REFERENCES "product_catalog"("id") ON DELETE SET NULL,
    CONSTRAINT "agri_recommendations_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "agri_recommendations_type_chk" CHECK ("recommendationType" IN ('FERTILIZER', 'NUTRIENT', 'PEST', 'DISEASE', 'IRRIGATION', 'CROP_PLANNING', 'GENERAL')),
    CONSTRAINT "agri_recommendations_approval_chk" CHECK ("approvalStatus" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    -- A dose may only be stored together with the reference it came from
    CONSTRAINT "agri_recommendations_dose_ref_chk" CHECK ("doseText" IS NULL OR "referenceSource" IS NOT NULL),
    -- Approval requires an approver
    CONSTRAINT "agri_recommendations_approver_chk" CHECK ("approvalStatus" <> 'APPROVED' OR "approvedById" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "agri_recommendations_code_key" ON "agri_recommendations"("code");
CREATE INDEX IF NOT EXISTS "agri_recommendations_farmer_idx" ON "agri_recommendations"("farmerId");
CREATE INDEX IF NOT EXISTS "agri_recommendations_approval_idx" ON "agri_recommendations"("districtId", "approvalStatus");
SELECT pg_temp.km_add_provenance('agri_recommendations');

-- -----------------------------------------------------------------------------
-- 6. Field visits, support tickets
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "field_visits" (
    "id"                     TEXT         NOT NULL,
    "code"                   TEXT         NOT NULL,
    "farmerId"               TEXT         NOT NULL,
    "farmId"                 TEXT,
    "districtId"             TEXT         NOT NULL,
    "mandalId"               TEXT         NOT NULL,
    "villageId"              TEXT         NOT NULL,
    "assignedStaffId"        TEXT,
    "assignedExpertId"       TEXT,
    "advisoryCaseId"         TEXT,
    "purpose"                TEXT         NOT NULL,
    "scheduledDate"          DATE         NOT NULL,
    "actualVisitDate"        DATE,
    "status"                 TEXT         NOT NULL DEFAULT 'SCHEDULED',
    "observations"           TEXT,
    "cropCondition"          TEXT,
    "soilObservations"       TEXT,
    "farmerRequirements"     TEXT,
    "recommendations"        TEXT,
    "imageUrls"              TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "followUpDate"           DATE,
    "nextAction"             TEXT,
    "awaitingExpertFollowUp" BOOLEAN      NOT NULL DEFAULT false,
    "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "field_visits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "field_visits_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "field_visits_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE SET NULL,
    CONSTRAINT "field_visits_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "field_visits_mandal_fk" FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE RESTRICT,
    CONSTRAINT "field_visits_village_fk" FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE RESTRICT,
    CONSTRAINT "field_visits_expert_fk" FOREIGN KEY ("assignedExpertId") REFERENCES "experts"("id") ON DELETE SET NULL,
    CONSTRAINT "field_visits_case_fk" FOREIGN KEY ("advisoryCaseId") REFERENCES "advisory_cases"("id") ON DELETE SET NULL,
    CONSTRAINT "field_visits_status_chk" CHECK ("status" IN ('SCHEDULED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED', 'CANCELLED')),
    CONSTRAINT "field_visits_completed_chk" CHECK ("status" <> 'COMPLETED' OR "actualVisitDate" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "field_visits_code_key" ON "field_visits"("code");
CREATE INDEX IF NOT EXISTS "field_visits_farmer_idx" ON "field_visits"("farmerId");
CREATE INDEX IF NOT EXISTS "field_visits_schedule_idx" ON "field_visits"("districtId", "scheduledDate");
SELECT pg_temp.km_add_provenance('field_visits');

CREATE TABLE IF NOT EXISTS "support_tickets" (
    "id"              TEXT         NOT NULL,
    "code"            TEXT         NOT NULL,
    "farmerId"        TEXT         NOT NULL,
    "districtId"      TEXT         NOT NULL,
    "mandalId"        TEXT,
    "villageId"       TEXT,
    "category"        TEXT         NOT NULL,
    "subject"         TEXT         NOT NULL,
    "description"     TEXT,
    "priority"        TEXT         NOT NULL DEFAULT 'MEDIUM',
    "status"          TEXT         NOT NULL DEFAULT 'OPEN',
    "channel"         TEXT,
    "assignedStaffId" TEXT,
    "relatedType"     TEXT,
    "relatedId"       TEXT,
    "resolutionNotes" TEXT,
    "resolvedAt"      TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_tickets_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "support_tickets_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "support_tickets_priority_chk" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    CONSTRAINT "support_tickets_status_chk" CHECK ("status" IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED', 'CLOSED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "support_tickets_code_key" ON "support_tickets"("code");
CREATE INDEX IF NOT EXISTS "support_tickets_status_idx" ON "support_tickets"("districtId", "status");
CREATE INDEX IF NOT EXISTS "support_tickets_farmer_idx" ON "support_tickets"("farmerId");
SELECT pg_temp.km_add_provenance('support_tickets');

-- -----------------------------------------------------------------------------
-- 7. Expert district profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "expert_profiles" (
    "id"                 TEXT         NOT NULL,
    "code"               TEXT         NOT NULL,
    "expertId"           TEXT         NOT NULL,
    "districtId"         TEXT         NOT NULL,
    "experienceCategory" TEXT,
    "supportedCrops"     TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "supportedMandalIds" TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "languages"          TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "consultationTypes"  TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
    "availability"       TEXT         NOT NULL DEFAULT 'AVAILABLE',
    "verificationStatus" TEXT         NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expert_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expert_profiles_expert_fk" FOREIGN KEY ("expertId") REFERENCES "experts"("id") ON DELETE CASCADE,
    CONSTRAINT "expert_profiles_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "expert_profiles_availability_chk" CHECK ("availability" IN ('AVAILABLE', 'LIMITED', 'UNAVAILABLE')),
    CONSTRAINT "expert_profiles_verif_chk" CHECK ("verificationStatus" IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "expert_profiles_code_key" ON "expert_profiles"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "expert_profiles_expert_district_key" ON "expert_profiles"("expertId", "districtId");
SELECT pg_temp.km_add_provenance('expert_profiles');

-- -----------------------------------------------------------------------------
-- 8. Extend existing tables (additive; defaults keep current rows = PRODUCTION)
-- -----------------------------------------------------------------------------
-- farmers
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "farmerCode" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "profileType" TEXT NOT NULL DEFAULT 'FARMER';
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "mandalId" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "villageId" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "registrationStatus" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "preferredChannel" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "irrigationType" TEXT;
ALTER TABLE "farmers" ADD COLUMN IF NOT EXISTS "assignedSupportStaffId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "farmers_farmer_code_key" ON "farmers"("farmerCode");
CREATE INDEX IF NOT EXISTS "farmers_geo_idx" ON "farmers"("districtId", "mandalId", "villageId");
SELECT pg_temp.km_add_constraint('farmers', 'farmers_profile_type_chk', 'CHECK ("profileType" IN (''FARMER'', ''BUYER''))');
SELECT pg_temp.km_add_constraint('farmers', 'farmers_district_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('farmers', 'farmers_mandal_fk', 'FOREIGN KEY ("mandalId") REFERENCES "geo_mandals"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('farmers', 'farmers_village_fk', 'FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('farmers', 'farmers_registration_chk', 'CHECK ("registrationStatus" IS NULL OR "registrationStatus" IN (''REGISTERED'', ''PENDING'', ''INCOMPLETE''))');
SELECT pg_temp.km_add_constraint('farmers', 'farmers_verification_chk', 'CHECK ("verificationStatus" IS NULL OR "verificationStatus" IN (''UNVERIFIED'', ''PENDING'', ''VERIFIED''))');
SELECT pg_temp.km_add_provenance('farmers');

-- experts (district profile lives in expert_profiles)
SELECT pg_temp.km_add_provenance('experts');

-- labour requests
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "requestCode" TEXT;
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "farmId" TEXT;
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "assignedGroupId" TEXT;
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "mandalId" TEXT;
ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "villageId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "labour_requests_code_key" ON "labour_requests"("requestCode");
CREATE INDEX IF NOT EXISTS "labour_requests_district_idx" ON "labour_requests"("districtId");
SELECT pg_temp.km_add_constraint('labour_requests', 'labour_requests_farm_fk', 'FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_requests', 'labour_requests_group_fk', 'FOREIGN KEY ("assignedGroupId") REFERENCES "labour_groups"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_requests', 'labour_requests_district_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_requests', 'labour_requests_village_fk', 'FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_provenance('labour_requests');

-- labour groups (teams)
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "providerId" TEXT;
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "mandalId" TEXT;
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "villageId" TEXT;
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "coverageVillageIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "skills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "supportedCrops" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "availability" TEXT;
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "capacityAcresPerDay" DOUBLE PRECISION;
CREATE INDEX IF NOT EXISTS "labour_groups_district_id_idx" ON "labour_groups"("districtId");
SELECT pg_temp.km_add_constraint('labour_groups', 'labour_groups_provider_fk', 'FOREIGN KEY ("providerId") REFERENCES "service_providers"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_groups', 'labour_groups_district_ref_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_groups', 'labour_groups_village_fk', 'FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('labour_groups', 'labour_groups_availability_chk',
  'CHECK ("availability" IS NULL OR "availability" IN (''AVAILABLE'', ''PARTIALLY_AVAILABLE'', ''BOOKED'', ''UNAVAILABLE'', ''TEMPORARILY_INACTIVE''))');
SELECT pg_temp.km_add_constraint('labour_groups', 'labour_groups_verif_chk', 'CHECK ("verificationStatus" IN (''UNVERIFIED'', ''PENDING'', ''VERIFIED'', ''REJECTED''))');
SELECT pg_temp.km_add_provenance('labour_groups');

CREATE TABLE IF NOT EXISTS "labour_capacity_records" (
    "id"               TEXT         NOT NULL,
    "code"             TEXT         NOT NULL,
    "labourGroupId"    TEXT         NOT NULL,
    "districtId"       TEXT         NOT NULL,
    "skill"            TEXT         NOT NULL,
    "workersAvailable" INTEGER      NOT NULL,
    "periodStart"      DATE         NOT NULL,
    "periodEnd"        DATE         NOT NULL,
    "availability"     TEXT         NOT NULL DEFAULT 'AVAILABLE',
    "notes"            TEXT,
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "labour_capacity_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "labour_capacity_records_group_fk" FOREIGN KEY ("labourGroupId") REFERENCES "labour_groups"("id") ON DELETE CASCADE,
    CONSTRAINT "labour_capacity_records_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "labour_capacity_records_workers_chk" CHECK ("workersAvailable" >= 0),
    CONSTRAINT "labour_capacity_records_period_chk" CHECK ("periodEnd" >= "periodStart"),
    CONSTRAINT "labour_capacity_records_availability_chk" CHECK ("availability" IN ('AVAILABLE', 'PARTIALLY_AVAILABLE', 'BOOKED', 'UNAVAILABLE', 'TEMPORARILY_INACTIVE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "labour_capacity_records_code_key" ON "labour_capacity_records"("code");
CREATE INDEX IF NOT EXISTS "labour_capacity_records_group_idx" ON "labour_capacity_records"("labourGroupId");
SELECT pg_temp.km_add_provenance('labour_capacity_records');

-- machinery listings
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "providerId" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "mandalId" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "villageId" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "coverageVillageIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "model" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "specifications" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "capacity" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "serviceType" TEXT;
ALTER TABLE "machinery_assets" ADD COLUMN IF NOT EXISTS "listingStatus" TEXT NOT NULL DEFAULT 'PUBLISHED';
CREATE INDEX IF NOT EXISTS "machinery_assets_district_id_idx" ON "machinery_assets"("districtId");
SELECT pg_temp.km_add_constraint('machinery_assets', 'machinery_assets_provider_fk', 'FOREIGN KEY ("providerId") REFERENCES "service_providers"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('machinery_assets', 'machinery_assets_district_ref_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('machinery_assets', 'machinery_assets_village_fk', 'FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('machinery_assets', 'machinery_assets_listing_chk', 'CHECK ("listingStatus" IN (''DRAFT'', ''PUBLISHED'', ''SUSPENDED''))');
SELECT pg_temp.km_add_provenance('machinery_assets');

CREATE TABLE IF NOT EXISTS "machinery_bookings" (
    "id"              TEXT             NOT NULL,
    "code"            TEXT             NOT NULL,
    "farmerId"        TEXT             NOT NULL,
    "farmId"          TEXT,
    "machineryId"     TEXT,
    "providerId"      TEXT,
    "districtId"      TEXT             NOT NULL,
    "mandalId"        TEXT,
    "villageId"       TEXT,
    "serviceRequired" TEXT             NOT NULL,
    "machineCategory" TEXT             NOT NULL,
    "requestedDate"   DATE             NOT NULL,
    "durationValue"   DOUBLE PRECISION,
    "durationUnit"    TEXT,
    "farmAreaAcres"   DOUBLE PRECISION,
    "expectedCost"    DOUBLE PRECISION,
    "status"          TEXT             NOT NULL DEFAULT 'REQUESTED',
    "notes"           TEXT,
    "assignedById"    TEXT,
    "completedAt"     TIMESTAMP(3),
    "cancelReason"    TEXT,
    "createdAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "machinery_bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "machinery_bookings_farmer_fk" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE CASCADE,
    CONSTRAINT "machinery_bookings_farm_fk" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE SET NULL,
    CONSTRAINT "machinery_bookings_machine_fk" FOREIGN KEY ("machineryId") REFERENCES "machinery_assets"("id") ON DELETE SET NULL,
    CONSTRAINT "machinery_bookings_provider_fk" FOREIGN KEY ("providerId") REFERENCES "service_providers"("id") ON DELETE SET NULL,
    CONSTRAINT "machinery_bookings_district_fk" FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE RESTRICT,
    CONSTRAINT "machinery_bookings_status_chk" CHECK ("status" IN ('REQUESTED', 'UNDER_REVIEW', 'ASSIGNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED')),
    CONSTRAINT "machinery_bookings_unit_chk" CHECK ("durationUnit" IS NULL OR "durationUnit" IN ('HOURS', 'DAYS', 'ACRES')),
    CONSTRAINT "machinery_bookings_assigned_chk" CHECK ("status" NOT IN ('ASSIGNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED') OR "machineryId" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "machinery_bookings_code_key" ON "machinery_bookings"("code");
CREATE INDEX IF NOT EXISTS "machinery_bookings_status_idx" ON "machinery_bookings"("districtId", "status");
CREATE INDEX IF NOT EXISTS "machinery_bookings_farmer_idx" ON "machinery_bookings"("farmerId");
SELECT pg_temp.km_add_provenance('machinery_bookings');

-- product catalogue (fertilizer & input management)
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "productType" TEXT;
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "nutrientComposition" TEXT;
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "grade" TEXT;
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "supplierProviderId" TEXT;
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "stockUnit" TEXT;
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "availableDistrictIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "productStatus" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "product_catalog" ADD COLUMN IF NOT EXISTS "labelReference" TEXT;
SELECT pg_temp.km_add_constraint('product_catalog', 'product_catalog_supplier_fk', 'FOREIGN KEY ("supplierProviderId") REFERENCES "service_providers"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('product_catalog', 'product_catalog_status_chk', 'CHECK ("productStatus" IN (''ACTIVE'', ''INACTIVE'', ''PENDING_VERIFICATION''))');
SELECT pg_temp.km_add_provenance('product_catalog');

-- procurement (seller listings = farmer procurement requests; buyer requests)
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "listingCode" TEXT;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "mandalId" TEXT;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "villageId" TEXT;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "qualityGrade" TEXT;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "harvestAvailableFrom" DATE;
ALTER TABLE "agri_product_listings" ADD COLUMN IF NOT EXISTS "procurementStage" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "agri_product_listings_code_key" ON "agri_product_listings"("listingCode");
CREATE INDEX IF NOT EXISTS "agri_product_listings_district_idx" ON "agri_product_listings"("districtId");
SELECT pg_temp.km_add_constraint('agri_product_listings', 'agri_product_listings_district_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('agri_product_listings', 'agri_product_listings_village_fk', 'FOREIGN KEY ("villageId") REFERENCES "geo_villages"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_constraint('agri_product_listings', 'agri_product_listings_stage_chk',
  'CHECK ("procurementStage" IS NULL OR "procurementStage" IN (''SUBMITTED'', ''TEAM_REVIEW'', ''BUYER_MATCHING'', ''PRICE_DISCUSSION'', ''FARMER_APPROVAL'', ''CONFIRMED'', ''FULFILMENT'', ''COMPLETED'', ''CANCELLED''))');
SELECT pg_temp.km_add_provenance('agri_product_listings');

ALTER TABLE "agri_product_requests" ADD COLUMN IF NOT EXISTS "requestCode" TEXT;
ALTER TABLE "agri_product_requests" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
ALTER TABLE "agri_product_requests" ADD COLUMN IF NOT EXISTS "qualityRequirements" TEXT;
ALTER TABLE "agri_product_requests" ADD COLUMN IF NOT EXISTS "requiredBy" DATE;
CREATE UNIQUE INDEX IF NOT EXISTS "agri_product_requests_code_key" ON "agri_product_requests"("requestCode");
CREATE INDEX IF NOT EXISTS "agri_product_requests_district_idx" ON "agri_product_requests"("districtId");
SELECT pg_temp.km_add_constraint('agri_product_requests', 'agri_product_requests_district_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_provenance('agri_product_requests');

-- notifications (link each notification to the record it is about)
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "relatedType" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "relatedId" TEXT;
SELECT pg_temp.km_add_provenance('notifications');

-- orders (finance)
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "districtId" TEXT;
SELECT pg_temp.km_add_constraint('orders', 'orders_district_fk', 'FOREIGN KEY ("districtId") REFERENCES "geo_districts"("id") ON DELETE SET NULL');
SELECT pg_temp.km_add_provenance('orders');

-- -----------------------------------------------------------------------------
-- 9. Initial district configuration — Jogulamba Gadwal (ACTIVE PILOT)
--    Figures from https://gadwal.telangana.gov.in/demography/ (verified 2026-11-30).
--    Mandals and villages are imported separately from shared/geo/jogulamba-gadwal.json.
-- -----------------------------------------------------------------------------
INSERT INTO "geo_states" ("id", "code", "name", "countryCode", "countryName", "updatedAt")
VALUES ('TG', 'TG', 'Telangana', 'IN', 'India', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "geo_districts" ("id", "code", "name", "stateId", "headquarters", "areaSqKm", "publishedRevenueDivisions",
  "publishedRevenueMandals", "publishedGramPanchayats", "operationalStatus", "launchedAt", "sourceType", "sourceReference", "verifiedAt", "updatedAt")
VALUES ('TG-JGW', 'TG-JGW', 'Jogulamba Gadwal', 'TG', 'Gadwal', 2575.5, 1, 13, 255, 'ACTIVE_PILOT', CURRENT_TIMESTAMP,
  'OFFICIAL_MASTER_DATA', 'https://gadwal.telangana.gov.in/demography/', '2026-11-30', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "geo_revenue_divisions" ("id", "code", "name", "districtId", "sourceReference", "updatedAt")
VALUES ('TG-JGW-RD-GADWAL', 'TG-JGW-RD-GADWAL', 'Gadwal', 'TG-JGW', 'https://gadwal.telangana.gov.in/demography/', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "geo_aliases" ("id", "entityType", "entityId", "alias", "normalizedAlias", "source")
VALUES ('ALIAS-DISTRICT-TG-JGW-GADWAL', 'DISTRICT', 'TG-JGW', 'Gadwal', 'gadwal', 'district headquarters name commonly used for the district'),
       ('ALIAS-DISTRICT-TG-JGW-JOGULAMBA', 'DISTRICT', 'TG-JGW', 'Jogulamba', 'jogulamba', 'short form of the district name')
ON CONFLICT ("id") DO NOTHING;

-- Service switches (status = configured in the platform; commercialStatus is separate
-- and starts at NOT_LAUNCHED — enabled ≠ commercially operational ≠ verified providers)
INSERT INTO "district_service_configs" ("id", "districtId", "serviceKey", "status", "commercialStatus", "updatedAt")
SELECT 'DSC-TG-JGW-' || k, 'TG-JGW', k, s, 'NOT_LAUNCHED', CURRENT_TIMESTAMP
FROM (VALUES
  ('FARMER_MANAGEMENT', 'ENABLED'), ('LABOUR_MANAGEMENT', 'ENABLED'), ('MACHINERY_MANAGEMENT', 'ENABLED'),
  ('SOIL_MANAGEMENT', 'ENABLED'), ('CROP_MANAGEMENT', 'ENABLED'), ('FERTILIZER_GUIDANCE', 'ENABLED'),
  ('AGRICULTURE_ADVISORY', 'ENABLED'), ('FIELD_VISITS', 'ENABLED'), ('EXPERT_CONSULTATIONS', 'ENABLED'),
  ('AGRI_BAZAAR', 'PILOT'), ('PROCUREMENT', 'PILOT'), ('KM360_AI', 'PILOT')
) AS v(k, s)
ON CONFLICT ("districtId", "serviceKey") DO NOTHING;

-- Preserve current access: Gadwal is the only operational district, so every
-- existing active non-founder staff account is assigned to it. The Founder /
-- Super Admin is company-wide and needs no assignment.
INSERT INTO "district_staff_assignments" ("id", "districtId", "staffId", "accountType", "assignmentRole")
SELECT 'DSA-TG-JGW-' || a."id", 'TG-JGW', a."id", 'ADMIN', 'STAFF'
FROM "admins" a WHERE a."isActive" = true AND COALESCE(a."staffRole", '') <> 'SUPER_ADMIN'
ON CONFLICT ("districtId", "staffId") DO NOTHING;

INSERT INTO "district_staff_assignments" ("id", "districtId", "staffId", "accountType", "assignmentRole")
SELECT 'DSA-TG-JGW-' || e."id", 'TG-JGW', e."id", 'EXPERT', 'STAFF'
FROM "experts" e WHERE e."isActive" = true AND e."dataEnvironment" = 'PRODUCTION'
ON CONFLICT ("districtId", "staffId") DO NOTHING;

-- Attribute existing farmers whose free-text district names Gadwal
UPDATE "farmers" SET "districtId" = 'TG-JGW'
WHERE "districtId" IS NULL
  AND lower(regexp_replace(COALESCE("district", ''), '[^a-zA-Z]', '', 'g')) IN ('jogulambagadwal', 'gadwal', 'jogulamba');

DROP FUNCTION IF EXISTS pg_temp.km_add_provenance(TEXT);
DROP FUNCTION IF EXISTS pg_temp.km_add_constraint(TEXT, TEXT, TEXT);

COMMIT;
