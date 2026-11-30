-- =============================================================================
-- Kissan Mithar — RBAC & access audit schema (idempotent, additive only)
-- =============================================================================
-- Safe to run repeatedly. Creates NEW tables only; never alters or deletes
-- existing user rows. Staff accounts keep referencing their role through the
-- existing "staffRole" column on "admins" / "experts".
--
-- Apply (from services/api-gateway, against the intended database):
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261130_rbac.sql
-- Then seed the catalog:
--   npm run rbac:seed
--
-- Do NOT use `prisma db push` from a service whose schema copy lacks these
-- models — db push drops tables that are absent from the schema.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS "rbac_roles" (
    "key"         TEXT         NOT NULL,
    "name"        TEXT         NOT NULL,
    "description" TEXT,
    "accountType" TEXT         NOT NULL DEFAULT 'ADMIN',
    "isSystem"    BOOLEAN      NOT NULL DEFAULT true,
    "isImmutable" BOOLEAN      NOT NULL DEFAULT false,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "rbac_roles_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "rbac_permissions" (
    "key"         TEXT         NOT NULL,
    "module"      TEXT         NOT NULL,
    "action"      TEXT         NOT NULL,
    "label"       TEXT         NOT NULL,
    "description" TEXT,
    "founderOnly" BOOLEAN      NOT NULL DEFAULT false,
    "sensitive"   BOOLEAN      NOT NULL DEFAULT false,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "rbac_permissions_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "rbac_role_permissions" (
    "roleKey"       TEXT         NOT NULL,
    "permissionKey" TEXT         NOT NULL,
    "grantedBy"     TEXT,
    "grantedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "rbac_role_permissions_pkey" PRIMARY KEY ("roleKey", "permissionKey")
);

CREATE TABLE IF NOT EXISTS "access_audit_logs" (
    "id"            TEXT         NOT NULL,
    "actorUserId"   TEXT,
    "actorRole"     TEXT,
    "actorEmail"    TEXT,
    "action"        TEXT         NOT NULL,
    "module"        TEXT         NOT NULL,
    "resourceType"  TEXT,
    "resourceId"    TEXT,
    "outcome"       TEXT         NOT NULL DEFAULT 'SUCCESS',
    "ipAddress"     TEXT,
    "userAgent"     TEXT,
    "requestId"     TEXT,
    "previousValue" JSONB,
    "newValue"      JSONB,
    "metadata"      JSONB,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "access_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "finance_reconciliations" (
    "id"                   TEXT             NOT NULL,
    "paymentTransactionId" TEXT             NOT NULL,
    "proposedStatus"       TEXT             NOT NULL,
    "amount"               DOUBLE PRECISION NOT NULL,
    "note"                 TEXT,
    "status"               TEXT             NOT NULL DEFAULT 'SUBMITTED',
    "submittedById"        TEXT             NOT NULL,
    "submittedByRole"      TEXT             NOT NULL,
    "reviewedById"         TEXT,
    "reviewedByRole"       TEXT,
    "reviewNote"           TEXT,
    "reviewedAt"           TIMESTAMP(3),
    "createdAt"            TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"            TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_reconciliations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "finance_reconciliations_status_chk"
        CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETED')),
    CONSTRAINT "finance_reconciliations_proposed_chk"
        CHECK ("proposedStatus" IN ('SUCCESS', 'FAILED', 'REFUNDED')),
    -- Separation of duties enforced at the database level as well
    CONSTRAINT "finance_reconciliations_sod_chk"
        CHECK ("reviewedById" IS NULL OR "reviewedById" <> "submittedById")
);

CREATE INDEX IF NOT EXISTS "rbac_permissions_module_idx" ON "rbac_permissions"("module");
CREATE INDEX IF NOT EXISTS "rbac_role_permissions_permissionKey_idx" ON "rbac_role_permissions"("permissionKey");
CREATE INDEX IF NOT EXISTS "access_audit_logs_actorUserId_idx" ON "access_audit_logs"("actorUserId");
CREATE INDEX IF NOT EXISTS "access_audit_logs_action_idx" ON "access_audit_logs"("action");
CREATE INDEX IF NOT EXISTS "access_audit_logs_module_idx" ON "access_audit_logs"("module");
CREATE INDEX IF NOT EXISTS "access_audit_logs_resourceType_resourceId_idx" ON "access_audit_logs"("resourceType", "resourceId");
CREATE INDEX IF NOT EXISTS "access_audit_logs_createdAt_idx" ON "access_audit_logs"("createdAt");
CREATE INDEX IF NOT EXISTS "finance_reconciliations_paymentTransactionId_idx" ON "finance_reconciliations"("paymentTransactionId");
CREATE INDEX IF NOT EXISTS "finance_reconciliations_status_idx" ON "finance_reconciliations"("status");
CREATE INDEX IF NOT EXISTS "finance_reconciliations_submittedById_idx" ON "finance_reconciliations"("submittedById");
-- At most one open reconciliation per payment transaction
CREATE UNIQUE INDEX IF NOT EXISTS "finance_reconciliations_open_uq"
    ON "finance_reconciliations"("paymentTransactionId")
    WHERE "status" IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW');

DO $$ BEGIN
    ALTER TABLE "rbac_role_permissions" ADD CONSTRAINT "rbac_role_permissions_roleKey_fkey"
        FOREIGN KEY ("roleKey") REFERENCES "rbac_roles"("key") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "rbac_role_permissions" ADD CONSTRAINT "rbac_role_permissions_permissionKey_fkey"
        FOREIGN KEY ("permissionKey") REFERENCES "rbac_permissions"("key") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "finance_reconciliations" ADD CONSTRAINT "finance_reconciliations_paymentTransactionId_fkey"
        FOREIGN KEY ("paymentTransactionId") REFERENCES "payment_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- Audit history is append-only: block UPDATE / DELETE at the database level.
-- (Retention purges must be performed by a DBA who temporarily disables this.)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION km_block_audit_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'access_audit_logs is append-only (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "access_audit_logs_append_only" ON "access_audit_logs";
CREATE TRIGGER "access_audit_logs_append_only"
    BEFORE UPDATE OR DELETE ON "access_audit_logs"
    FOR EACH ROW EXECUTE FUNCTION km_block_audit_mutation();

-- -----------------------------------------------------------------------------
-- Row Level Security: the backend connects as the table owner (bypasses RLS).
-- Enabling RLS without policies denies Supabase `anon` / `authenticated`
-- PostgREST access to these tables (the Flutter app ships an anon key).
-- -----------------------------------------------------------------------------
ALTER TABLE "rbac_roles"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rbac_permissions"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rbac_role_permissions"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "access_audit_logs"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finance_reconciliations" ENABLE ROW LEVEL SECURITY;

COMMIT;
