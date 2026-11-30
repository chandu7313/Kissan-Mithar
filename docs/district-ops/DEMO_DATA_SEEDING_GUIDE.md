# Demo Data Seeding Guide

## Commands (services/api-gateway)

```bash
# 1. Schema (once per database)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-sql/20261202_district_operations.sql
# 2. Official geography, master lists, crop catalogue
npm run geo:import
# 3. Local dev staff accounts (optional, local only)
npm run seed:dev-staff && npm run rbac:seed
# 4. Synthetic Gadwal dataset (+ assign local dev staff to Gadwal and some demo work)
npm run db:seed:demo -- --assign-local-staff
# Remove ONLY the demo batch
npm run db:seed:demo:cleanup
```

Run with an explicit local database: `DATABASE_URL=postgresql://postgres@127.0.0.1:5432/kissan_local DIRECT_URL=$DATABASE_URL npm run …`. `services/api-gateway/.env` points at the shared remote database; dotenv never overrides a variable you set on the command line.

## Safety guarantees

| Guard | Behaviour |
|---|---|
| `NODE_ENV=production` | seeding refused |
| Non-local `DATABASE_URL` | refused unless `DEMO_SEED_ALLOW_REMOTE=true` **and** `--confirm-host=<host>` both name the host (for a dedicated demo database only) |
| `--assign-local-staff` | local databases only |
| Unset `DATABASE_URL` | refused (the guard runs before `.env` is loaded) |
| Scope of writes | only rows with `dataEnvironment = DEMO`, `demoBatchId = DEMO-GADWAL-V1`; nothing else is updated |
| Atomicity | one database transaction — on any error nothing is written |
| Idempotency | stable ids (`DEMO-…`) + `createMany … skipDuplicates`; a re-run inserts 0 and reports every row as skipped |
| Cleanup | deletes only `demoBatchId = DEMO-GADWAL-V1 AND dataEnvironment = DEMO` (+ their activity logs; orders cascade to items and payments); marks the batch `CLEANED` |
| No wipes | the seeder never truncates, resets or deletes outside the batch |

The run prints an inserted / skipped table and stores it in `demo_dataset_batches.summary`.

## Runtime separation

- The portal header has a **Production / Demo data** switch. Every API call sends `x-data-environment`; the gateway normalises it and services filter on it. Environments are never mixed in one response.
- A **DEMO DATA** banner and per-row `DEMO` badges appear whenever synthetic records are shown.
- Analytics (`analytics-service`) defaults every query on a provenance-tracked model to `PRODUCTION`, so executive KPIs exclude demo rows even if they are present in the same database.
- Farmer-facing / public endpoints (product catalogue, Agri Bazaar lists, broadcasts) always use `PRODUCTION`.
- Notifications, push and SMS are suppressed for non-production farmers at both field-service and notification-service; support "contact" actions return 422 for demo tickets; demo payments cannot be reconciled.

## Local demo stack

`.claude/launch.json` → `api-district-stack` (gateway on 4200, services 4210–4216, `kissan_local` on 127.0.0.1:5432) and `web-district-stack` (Vite on 5189, defaults to the Demo view). `scripts/dev-local-stack.sh` refuses any non-localhost database.

## Refreshing dates

Dates are relative to the first seed run. To re-anchor them to today, run cleanup and seed again.
