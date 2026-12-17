-- =============================================================================
-- Kissan Mithar — Farm Records backup (idempotent, additive only)
-- The farmer app keeps its farm record book on the phone. Logged-in farmers'
-- books are now copied here (one latest snapshot per farmer), so a book
-- survives a phone change and staff can see it in the admin portal.
-- Owner service: field-service.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261217_farm_record_books.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS "farm_record_books" (
    "id"                TEXT             NOT NULL,
    "farmerId"          TEXT             NOT NULL,
    -- The app's FarmBook JSON (fields, crop seasons, records). Photo paths are not stored.
    "book"              JSONB            NOT NULL,
    "schemaVersion"     INTEGER          NOT NULL DEFAULT 1,
    -- When the farmer's phone last changed the book.
    "clientUpdatedAt"   TIMESTAMP(3)     NOT NULL,
    -- Totals as the app's Reports screen shows them, kept for portal lists and sums.
    "fieldsCount"       INTEGER          NOT NULL DEFAULT 0,
    "acres"             DOUBLE PRECISION NOT NULL DEFAULT 0,
    "recordsCount"      INTEGER          NOT NULL DEFAULT 0,
    "investment"        DOUBLE PRECISION NOT NULL DEFAULT 0,
    "income"            DOUBLE PRECISION NOT NULL DEFAULT 0,
    "received"          DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pendingFromBuyers" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "owedToShops"       DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastRecordAt"      TIMESTAMP(3),
    -- [{ "crop": "cotton", "acres": 2, "investment": 0, "income": 0 }]
    "crops"             JSONB            NOT NULL DEFAULT '[]',
    -- { "seeds": 1200, "labour": 4000, ... }
    "byCategory"        JSONB            NOT NULL DEFAULT '{}',
    "createdAt"         TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "farm_record_books_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "farm_record_books_farmerId_fkey" FOREIGN KEY ("farmerId")
        REFERENCES "farmers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "farm_record_books_amounts_chk" CHECK (
        "acres" >= 0 AND "investment" >= 0 AND "income" >= 0 AND "received" >= 0
        AND "pendingFromBuyers" >= 0 AND "owedToShops" >= 0
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "farm_record_books_farmerId_key" ON "farm_record_books"("farmerId");
CREATE INDEX IF NOT EXISTS "farm_record_books_updatedAt_idx" ON "farm_record_books"("updatedAt");

-- Services connect as the table owner; this blocks the public Supabase REST roles.
ALTER TABLE "farm_record_books" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    -- The Supabase roles do not exist on a plain local Postgres.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE 'REVOKE ALL ON TABLE "farm_record_books" FROM anon';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'REVOKE ALL ON TABLE "farm_record_books" FROM authenticated';
    END IF;
END $$;

COMMIT;
