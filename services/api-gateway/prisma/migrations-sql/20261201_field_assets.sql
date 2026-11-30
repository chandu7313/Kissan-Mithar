-- =============================================================================
-- Kissan Mithar — Field operations assets (idempotent, additive only)
-- Machinery fleet and labour groups previously existed only as hard-coded
-- arrays in the web portal; these tables make them persistent.
-- Owner service: field-service.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261201_field_assets.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS "machinery_assets" (
    "id"                 TEXT             NOT NULL,
    "code"               TEXT             NOT NULL,
    "name"               TEXT             NOT NULL,
    "category"           TEXT             NOT NULL,
    "imageUrl"           TEXT,
    "village"            TEXT,
    "district"           TEXT             NOT NULL,
    "state"              TEXT             NOT NULL DEFAULT 'Telangana',
    "rate"               DOUBLE PRECISION NOT NULL,
    "rateUnit"           TEXT             NOT NULL DEFAULT 'per Hour',
    "horsepower"         TEXT,
    "implementsAttached" TEXT,
    "yearModel"          TEXT,
    "ownerName"          TEXT             NOT NULL,
    "ownerPhone"         TEXT             NOT NULL,
    "operatorIncluded"   BOOLEAN          NOT NULL DEFAULT true,
    "status"             TEXT             NOT NULL DEFAULT 'AVAILABLE',
    "rating"             DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes"              TEXT,
    "createdById"        TEXT,
    "createdAt"          TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"          TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "machinery_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "machinery_assets_status_chk" CHECK ("status" IN ('AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE')),
    CONSTRAINT "machinery_assets_rate_chk" CHECK ("rate" >= 0)
);

CREATE TABLE IF NOT EXISTS "labour_groups" (
    "id"              TEXT             NOT NULL,
    "code"            TEXT             NOT NULL,
    "name"            TEXT             NOT NULL,
    "imageUrl"        TEXT,
    "village"         TEXT,
    "district"        TEXT             NOT NULL,
    "state"           TEXT             NOT NULL DEFAULT 'Telangana',
    "workersCount"    INTEGER          NOT NULL DEFAULT 1,
    "wageType"        TEXT             NOT NULL DEFAULT 'Daily Wage',
    "dailyWage"       DOUBLE PRECISION,
    "crops"           TEXT,
    "specialization"  TEXT,
    "experienceYears" INTEGER          NOT NULL DEFAULT 0,
    "leaderName"      TEXT             NOT NULL,
    "leaderPhone"     TEXT             NOT NULL,
    "status"          TEXT             NOT NULL DEFAULT 'AVAILABLE',
    "rating"          DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes"           TEXT,
    "createdById"     TEXT,
    "createdAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "labour_groups_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "labour_groups_status_chk" CHECK ("status" IN ('AVAILABLE', 'BUSY', 'INACTIVE')),
    CONSTRAINT "labour_groups_workers_chk" CHECK ("workersCount" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "machinery_assets_code_key" ON "machinery_assets"("code");
CREATE INDEX IF NOT EXISTS "machinery_assets_status_idx" ON "machinery_assets"("status");
CREATE INDEX IF NOT EXISTS "machinery_assets_category_idx" ON "machinery_assets"("category");
CREATE INDEX IF NOT EXISTS "machinery_assets_district_idx" ON "machinery_assets"("district");
CREATE UNIQUE INDEX IF NOT EXISTS "labour_groups_code_key" ON "labour_groups"("code");
CREATE INDEX IF NOT EXISTS "labour_groups_status_idx" ON "labour_groups"("status");
CREATE INDEX IF NOT EXISTS "labour_groups_district_idx" ON "labour_groups"("district");

ALTER TABLE "machinery_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "labour_groups"    ENABLE ROW LEVEL SECURITY;

COMMIT;
