-- =============================================================================
-- Kissan Mithar — idempotent orchard / crop planning submissions
-- (idempotent, additive only; safe to run more than once)
--
-- Adds a client-generated key per submission attempt so a retry, a lost response or a double tap
-- cannot create a second request. The unique index is on (farmerId, clientRequestId); rows without a
-- key (every existing row) are unaffected because NULLs never collide in a unique index.
-- Also adds the index that serves "my requests, newest first".
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261205_orchard_request_idempotency.sql
--
-- Remote databases: apply only with explicit approval (see the project notes on the production DB).
-- =============================================================================

BEGIN;

ALTER TABLE orchard_requests ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS orchard_requests_farmer_client_request_uq
  ON orchard_requests ("farmerId", "clientRequestId");

CREATE INDEX IF NOT EXISTS orchard_requests_farmer_submitted_idx
  ON orchard_requests ("farmerId", "submittedAt" DESC);

COMMIT;
