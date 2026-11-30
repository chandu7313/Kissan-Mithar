# Data Model Architecture — District Operations

All services share one PostgreSQL database (see `docs/DATABASE_OWNERSHIP.md`). Schema changes are hand-written, idempotent, **additive-only** SQL:

`services/api-gateway/prisma/migrations-sql/20261202_district_operations.sql`

Prisma models mirror it in the full schema (`api-gateway`, `identity-service`, `analytics-service` — identical files) and in the service subsets (`field-service`, `marketplace-service`, `notification-service`). `prisma migrate diff` against a migrated database shows **no column / type / index differences** (only FK-name differences, because geography references are scalars in Prisma and enforced as foreign keys in SQL).

## Ownership (single-writer rule)

| Tables | Owner |
|---|---|
| geo_*, district_service_configs, district_staff_assignments, agri_master_values, ops_activity_logs, service_providers, crops, farms, crop_cycles, soil_tests, agri_recommendations, advisory_cases, field_visits, support_tickets, expert_profiles, labour_capacity_records, machinery_bookings, demo_dataset_batches | **field-service** (district operations) |
| new columns on farmers | identity-service |
| procurement columns on agri_product_listings / agri_product_requests, product_catalog columns, orders.districtId | marketplace-service (procurement desk lives there) |
| notifications.relatedType / relatedId | notification-service |
| read-only cross-domain aggregates | analytics-service |

## Reused (not duplicated) existing tables

| Need | Existing table reused |
|---|---|
| Farmer profile | `farmers` (+ farmerCode, profileType, districtId/mandalId/villageId, registration/verification status, preferred channel, irrigation, assigned support staff) |
| Labour teams / requests | `labour_groups`, `labour_requests` (+ geography, skills, availability, verification, assigned team, farm) |
| Machinery listings | `machinery_assets` (+ provider, geography, model, specs, capacity, service type, listing status) |
| Fertilizer / input catalogue | `product_catalog` (+ product type, nutrient composition, grade, supplier, stock unit, district availability, label reference) |
| Farmer / seller procurement requests | `agri_product_listings` (+ `procurementStage`, quality grade, harvest availability, geography) |
| Buyer requests | `agri_product_requests` (+ quality requirements, required-by, district) |
| Experts | `experts` (+ provenance) with district detail in `expert_profiles` |
| Notifications | `notifications` (+ relatedType / relatedId) |
| Finance | `orders`, `order_items`, `payment_transactions` |

## Relationships

```
Farmer ─┬─ Farm (village → mandal → district) ─┬─ CropCycle (crop, season, year, dates, stage, status)
        │                                       └─ SoilTest (sample, 12 parameters, review, previousTestId)
        ├─ AdvisoryCase (farm?, cropCycle?, assignedExpert) ─┬─ FieldVisit (advisoryCase?)
        │                                                    └─ AgriRecommendation (soilTest?, product?, approval)
        ├─ SupportTicket (relatedType/relatedId → any record)
        ├─ LabourRequest (farm?, assignedGroup → LabourGroup ─ LabourCapacityRecord, provider)
        ├─ MachineryBooking (farm?, machinery → MachineryAsset ─ provider)
        ├─ AgriProductListing (procurementStage)   AgriProductRequest (buyer) ─ AgriProductRequestMatch
        ├─ Notification (relatedType/relatedId)
        └─ Order ─ OrderItem ─ PaymentTransaction
ServiceProvider: LABOUR_TEAM | MACHINERY_OWNER | AGRI_EXPERT | INPUT_SUPPLIER | PROCUREMENT_PARTNER | BUYER
OpsActivityLog: status changes, assignments, notes, contact attempts for every workflow entity
```

## Data provenance (every operational row)

| Column | Values |
|---|---|
| `dataEnvironment` | `PRODUCTION` (default for all existing rows) · `DEMO` · `TEST` |
| `sourceType` | `OFFICIAL_MASTER_DATA` · `VERIFIED_BUSINESS_DATA` · `SYNTHETIC_DEMO_DATA` · `IMPORTED_DATA` · `USER_SUBMITTED_DATA` |
| `sourceReference` | free text / URL |
| `demoBatchId` | FK → `demo_dataset_batches` |

Database constraints: a `DEMO` row must carry a batch; a `PRODUCTION` row may never carry one; a synthetic soil test can never be `labVerified`; a recommendation dose requires a reference source; an approved recommendation requires an approver; a completed visit requires an actual visit date; assigned/confirmed bookings require a machine; crop-cycle harvest dates must follow sowing.

## Integrity rules enforced in code

- New records inherit `dataEnvironment` / `demoBatchId` from the farmer they belong to.
- Records of different environments are never linked (demo team ↔ production request, demo expert ↔ production case → 422). Real staff experts may work demo records for training.
- Village → mandal → district is always derived from the official village id, never typed.
- Status changes follow server-side state machines (`TRANSITIONS` in `field-service/src/modules/districtOps/context.ts`); invalid moves return **409**.

## Applying / rolling back

```bash
psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f services/api-gateway/prisma/migrations-sql/20261202_district_operations.sql
cd services/api-gateway && npm run geo:import -- --confirm-host=<db-host>
```

Apply the migration **before** deploying the updated services (they read the new columns). The migration also assigns every existing active non-founder staff account to Gadwal (the only operational district) so current access is preserved, and attributes existing farmers whose free-text district is "Gadwal / Jogulamba Gadwal".

Rollback (nothing existing is altered beyond added columns): drop the new tables in reverse dependency order (machinery_bookings, labour_capacity_records, expert_profiles, support_tickets, field_visits, agri_recommendations, advisory_cases, soil_tests, crop_cycles, farms, crops, service_providers, ops_activity_logs, agri_master_values, district_staff_assignments, district_service_configs, geo_aliases, geo_villages, geo_mandals, geo_revenue_divisions, geo_districts, geo_states, demo_dataset_batches) and the added columns/constraints on the extended tables. Remove demo rows first with `npm run db:seed:demo:cleanup`.
