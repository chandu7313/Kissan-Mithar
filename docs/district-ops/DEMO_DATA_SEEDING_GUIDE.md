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

## Legacy sample batch (`DEMO-LEGACY-SAMPLE`)

Six farmer profiles created on 2026-10-21 by an early sample seed predate data provenance and were defaulted to PRODUCTION by `20261202_district_operations.sql`. On 2026-12-01 the owner confirmed they are sample data, so `scripts/sql/retag-legacy-sample-as-demo.sql` moved them, with their notifications, consultations, orchard requests and app device, into the separate demo batch `DEMO-LEGACY-SAMPLE`. The same batch also holds that seed's three crop advisories, which included an invented spray schedule, and its seven illustrative mandi prices. Their tables gained provenance columns in `20261204_provenance_advisories_mandi.sql`. After this, the only production rows are the reference crop list and the expert staff sign-in accounts. That migration step required `20261203_provenance_consultations_orchards_devices.sql` first. The three expert accounts from that seed are staff sign-in accounts and stay PRODUCTION.

- `npm run db:seed:demo:cleanup` removes only `DEMO-GADWAL-V1`. It never touches this batch.
- To undo the retag: `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f scripts/sql/retag-legacy-sample-revert.sql`.

## How the PRODUCTION / DEMO view is enforced

The identity, field, marketplace and agricultural-AI services use a Prisma client extension, `src/config/dataView.ts`. It defaults every list or count read on a table with a `dataEnvironment` column to the request's view. Farmers, anonymous callers and internal calls always get PRODUCTION. Staff calling through the signed gateway get the view selected in the portal header. The notification and analytics services read PRODUCTION only. Response caches include the view in their cache key.

## No sample values in the portal

The Services Desk (overview, advisories, soil reports, weather and mandi) and Agri Bazaar (overview, procurement, suppliers, reports) render only API data, with empty states when there is none. Earlier builds hard-coded sample KPIs, rows, suppliers and prices on these pages. The fertilizer-plan and disease-treatment forms start blank: they no longer pre-fill product doses or pesticide rates.
