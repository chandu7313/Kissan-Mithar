-- =============================================================================
-- Kissan Mithar — Supabase PostgREST lockdown (REVIEW BEFORE APPLYING)
-- =============================================================================
-- The Flutter app initialises supabase_flutter with the project's anon key.
-- The anon key is public by design, so any table in the `public` schema
-- WITHOUT Row Level Security is readable/writable through
-- https://<project>.supabase.co/rest/v1/<table> — including `admins`
-- (password hashes), `farmers`, `orders` and `payment_transactions`.
--
-- All application data access goes through the Node.js services, which
-- connect as the table owner and therefore bypass RLS. Enabling RLS with no
-- policies blocks only the `anon` / `authenticated` PostgREST roles.
--
-- Before applying:
--   1. Confirm no client queries tables directly via supabase.from(...)
--      (audit on 2026-11-30 found none in web/ or kissan_mithar_app/).
--   2. Confirm services connect as the owner role (default `postgres`).
--   3. Apply in staging first.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261130_supabase_rls_lockdown.sql
-- =============================================================================

DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename NOT LIKE '\_prisma%'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.tablename);
    END LOOP;
END $$;
