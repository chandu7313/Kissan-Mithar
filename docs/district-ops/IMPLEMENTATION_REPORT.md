# Implementation Report — Gadwal District Foundation & District Operations

Date: 2026-11-30 · Scope: geography, district administration, provenance & demo separation, farms/crops/soil/fertilizer, labour, machinery, advisory & experts, field visits, procurement, support, dashboards, RBAC + district scoping, seeding, tests, documentation.

## Architecture decisions

- **No new service.** District operations live in **field-service** (`src/modules/districtOps/`: geo, districts, ops routers). Procurement stage changes live in **marketplace-service** (owner of the listing tables). District dashboards live in **analytics-service** (the designated cross-domain reader). Farmer directory scoping lives in **identity-service**.
- **Reuse over duplication** — farmers, labour groups/requests, machinery assets, product catalogue, Agri Bazaar listings/requests, notifications, orders/payments and experts were extended, not copied (see DATA_MODEL_ARCHITECTURE.md).
- **Scope from the database** — the gateway adds `districtScope` to the DB-resolved principal and forwards `x-user-districts` with the HMAC-signed context; clients cannot widen it.
- **Environments never mix** — `x-data-environment` on every portal call, provenance columns + DB constraints, PRODUCTION defaults for analytics, public and farmer paths.

## Delivered

| Area | Delivered |
|---|---|
| Geography | 1 state, Gadwal district (ACTIVE_PILOT), 1 revenue division, 13 mandals, **203 official villages** with codes, 22 mandal aliases, 5 recorded discrepancies, CSV import template, idempotent importer |
| District admin | Founder UI + API: list/add/edit districts, status lifecycle with activation guard, 12 service switches with separate commercial status, staff assignment, mandal/village browser, data-derived rollout checklist |
| Provenance | `dataEnvironment / sourceType / sourceReference / demoBatchId` on 22 tables, `demo_dataset_batches`, DB constraints |
| Farmers & farms | Farmer 360 drawer linking farms, crop cycles, soil, advisory, visits, labour, machinery, recommendations, tickets, procurement, notifications |
| Crops | 7-crop catalogue (pending verification) with Telugu names; crop cycles with season/year/dates/stage/status and date & area guards |
| Soil | 12-parameter soil tests, review workflow, follow-up tests, synthetic-never-lab-verified constraint |
| Fertilizer & inputs | Catalogue fields (type, composition, grade, supplier, stock unit, district availability, label reference); recommendations with soil/crop/stage/product links, source-required doses, two-person approval |
| Labour | Teams with skills/crops/coverage/availability/verification, weekly capacity records, district view, team assignment, status workflow; fixed staff-created requests being attached to the staff id |
| Machinery | Owners (provider directory), listings with specs/service type/listing status, bookings with assignment, cost calculation and status workflow |
| Advisory & experts | Expert district profiles, advisory intake/assignment/review/status, expert assignment scope |
| Field visits | Scheduling, assignment, reports, reschedule/cancel, awaiting-expert follow-up |
| Procurement | Seller requests with 9-stage workflow, buyer requests, matches, commodity supply/demand |
| Support | Tickets, assignment, escalation, resolution, communication log (internal notes; contact disabled on demo) |
| Notifications | Linked to records via relatedType/relatedId; suppressed for non-production farmers (field-service + notification-service + broadcast targets) |
| Finance | Demo orders/payments; finance ledger, summary, export and reconciliation separated by environment |
| Dashboards | Role-specific KPI sets, trends, crop distribution, advisory/field/procurement breakdowns, mandal activity, district comparison, workload, upcoming visits, finance (permission-gated) — all live queries with district/mandal/village/date filters |
| UI | Production/Demo header switch, DEMO DATA banner & badges, District Operations workspace (12 role-gated modules, filters, sortable/paginated tables, detail drawers, create forms), Districts & Rollout page, responsive (no horizontal scroll at 375 px) |

## Database & seeding (local verification)

- Migration applied to a fresh local PostgreSQL (`kissan_local`) and re-applied with no errors (idempotent). `prisma migrate diff` shows no column/type/index drift.
- `npm run geo:import` twice: identical upserts, no duplicates; non-local host refused without `--confirm-host`.
- `npm run db:seed:demo -- --assign-local-staff`: all target quantities inserted in one transaction (recommendations 23 — limited by eligible cases). Second run: **0 inserted, everything skipped**. First run with an ordering bug rolled back completely (atomicity confirmed). 17 SQL integrity checks: **0 violations**.
- **No remote / production database was touched.** The migration has not been applied to Supabase.

## Tests executed (2026-11-30)

| Suite | Result |
|---|---|
| api-gateway `npm test` (RBAC 213, gateway 16, **district 66**) | **295 passed, 0 failed** |
| **district integration** (live local stack; 10 roles, isolation, 3 workflows, finance separation) | **107 passed, 0 failed** |
| identity-service | 13 passed, 0 failed |
| marketplace-service | 7 passed, 0 failed |
| analytics-service | 8 passed, 0 failed |
| notification-service | 9 passed, 0 failed |
| agricultural-ai-service | 8 passed, 0 failed |
| media-service | 9 passed, 0 failed |
| field-service | 9 passed, **1 failed** — pre-existing: "Signed internal machinery lookup returns 200" expects a DB-less response, but the internal availability endpoint was already changed to query the database in the working tree before this work (HEAD returned a hard-coded response) |
| RBAC catalog sync check | in sync |
| Web `tsc` + `vite build` | success (existing chunk-size warning) |
| Browser check (local stack) | Founder dashboard, District Operations, Farmer 360 → advisory drawer, Districts & Rollout, Production↔Demo switch, Agriculture Expert scoped view, 375 px layout — no console errors |

## Remaining gaps & follow-ups

1. **Production rollout** — apply the migration, then `geo:import`, to the shared database deliberately, then deploy services (migration first). Not done here.
2. **Crop catalogue verification** — NABARD PDF is scanned; crops stay PENDING_VERIFICATION; durations / soils / water needs unsourced.
3. **Yerravalli villages** — not published on the portal; GP-to-village and Census/LGD code cross-checks not done.
4. **Knowledge & weather** — no new knowledge content or weather snapshots (deliberately not fabricated); existing RAG and live weather unchanged.
5. **Farmer-facing (Flutter) app** — not changed; Telugu/voice farmer flows for the new modules are future work. Staff UI shows Telugu crop names and farmer language.
6. **Recommendation editing** — no endpoint to add a reference to an existing draft (create a new draft instead).
7. **District assignment latency** — gateway principal cache (≤ 30 s).
8. **Pre-existing issues observed** — anonymous labour requests without a farmer fall back to "the first farmer in the database" (`field-service labour.controller.ts`); the field-service machinery test noted above.
9. **Older local seed** — `scripts/seed-local-demo.ts` (pre-existing) creates `demo-*` rows without provenance; prefer `db:seed:demo`.
