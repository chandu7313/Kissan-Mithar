# RBAC Deployment Guide

Deploy **staging first**. Every database step is additive and idempotent. No existing rows are modified, except one optional founder bootstrap that is guarded.

## 0. Pre-flight

* Check that at least one active admin account will be Founder (`staffRole = 'SUPER_ADMIN'`):
  ```sql
  SELECT id, email, "staffRole", "isActive" FROM admins ORDER BY "createdAt";
  SELECT id, email, "staffRole", "isActive" FROM experts ORDER BY "createdAt";
  ```
  * Rows with `staffRole IS NULL` resolve to `SYSTEM_ADMIN` (admins) or `AGRONOMY_EXPERT` (experts). This matches the previous identity-service default.
  * Rows with an unknown `staffRole` value get **no permissions** (default deny). Fix them before cut-over.
* Back up the database (Supabase → Database → Backups, or `pg_dump`).

## 1. Apply the schema migration

```bash
cd services/api-gateway
psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261130_rbac.sql
```

This creates `rbac_roles`, `rbac_permissions`, `rbac_role_permissions`, `access_audit_logs` (append-only trigger) and `finance_reconciliations` (status, separation-of-duties and one-open-per-transaction constraints), all with RLS enabled.

> ⚠️ Do **not** use `prisma db push` from `field-service`, `marketplace-service`, `agricultural-ai-service` or `notification-service`. Their schema copies do not contain these models, and `db push` would drop the tables. The `api-gateway`, `identity-service` and `analytics-service` schema copies are identical and include them.

## 2. Seed the catalog

```bash
npm run rbac:seed -- --dry-run   # review the plan
npm run rbac:seed
```

The seed is idempotent. It upserts permission and role metadata, writes default role permissions **only for roles seeded for the first time**, adds permissions newly introduced in the catalog to roles whose defaults include them, and never touches user rows. Restore one role to defaults with `npm run rbac:seed -- --reset=ROLE_KEY`.

## 3. Bootstrap the Founder (only if no active Super Admin exists)

```bash
npm run rbac:bootstrap-founder -- --email=<existing admin email>
```

This refuses to run if any active Super Admin exists. After that, role changes happen only through the audited **Users, Roles & Access** screen.

## 4. Environment variables

| Service | Variable | Default | Purpose |
|---|---|---|---|
| identity-service | `STAFF_JWT_EXPIRES_IN` | `12h` | Staff session lifetime (farmers keep `JWT_EXPIRES_IN`) |
| all services | `ENFORCE_GATEWAY_FOR_STAFF` | `true` when `NODE_ENV=production` | Reject staff Bearer tokens that bypass the gateway |
| api-gateway | `RBAC_PRINCIPAL_CACHE_MS` | `30000` | Principal cache TTL per instance |

There are no new secrets. Existing `JWT_SECRET` and `INTERNAL_SERVICE_SECRET` must stay identical across services.

## 5. Deploy order

1. `identity-service` (closes the `/auth/verify` staff bypass; adds `expectedRole`)
2. Downstream services (`field`, `marketplace`, `agricultural-ai`, `analytics`, `notification`)
3. `api-gateway`
4. `web`

The gateway works before step 2 (services ignore the new headers), and before the seed (catalog defaults apply). After the deploy, existing staff sessions expire per their old lifetime (up to 30 days); the gateway re-checks role and active status on every request regardless.

## 6. Smoke test (staging)

```bash
# as each demo/staff account
curl -s -H "Authorization: Bearer $TOKEN" "$API/access/me" | jq '.data.roleKey, .data.navigation'
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $ANALYST" -X DELETE "$API/farmers/x"     # 403
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $SYSADMIN" "$API/admin/finance/summary"  # 403
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/auth/verify" -H 'content-type: application/json' \
     -d '{"email":"founder@…","role":"ADMIN"}'                                                             # 403
```

Check **Users, Roles & Access → Access Audit** for the `ACCESS_DENIED` entries, and confirm that direct Function URL calls with a staff token return 403.

## 7. Supabase RLS lockdown (separate, reviewed change)

`prisma/migrations-sql/20261130_supabase_rls_lockdown.sql` enables RLS and revokes `anon`/`authenticated` privileges on **all** `public` tables. Apply it only after confirming that no client queries tables directly through PostgREST (none found in `web/` or `kissan_mithar_app/` on 2026-11-30) and that services connect as the table owner. Test in staging first.

## 8. Rollback

* **Code:** redeploy the previous images. The new tables are ignored by the old code.
* **Database:** the new tables can stay in place. If removal is required:
  ```sql
  DROP TABLE IF EXISTS finance_reconciliations, rbac_role_permissions, rbac_permissions, rbac_roles;
  -- access_audit_logs: keep for compliance; if it must go: DROP TRIGGER access_audit_logs_append_only ON access_audit_logs; DROP TABLE access_audit_logs;
  ```

## 9. Changing the catalog later

1. Edit `shared/rbac/catalog.ts` (new permission, role default, route rule in `services/api-gateway/src/rbac/routePolicy.ts`).
2. `node scripts/sync-rbac.mjs`
3. `cd services/api-gateway && npx tsx ../../scripts/generate-rbac-matrix.ts && npm run test:rbac`
4. Deploy, then `npm run rbac:seed` (adds new permissions to roles whose defaults include them).
