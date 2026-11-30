# Operational Workflows

All transitions are validated server-side (field-service `TRANSITIONS`, marketplace procurement `FLOW`); invalid moves return **409**, missing prerequisites **422**. Each step writes an `ops_activity_logs` entry shown as history in the portal drawers.

## Advisory (farmer → expert → field → recommendation → follow-up)

```
NEW → PENDING → ASSIGNED → UNDER_REVIEW → RESOLVED → CLOSED
          ↘ WAITING_FOR_INFORMATION ↗        ↖ (reopen) ↙
```

| Step | Endpoint | Rule |
|---|---|---|
| Register farmer | `POST /api/farmers` | staff-assisted registration (identity-service) |
| Add farm | `POST /api/district-ops/farms` | village from master list; mandal & district derived |
| Crop cycle | `POST /api/district-ops/crop-cycles` | harvest after sowing; area ≤ farm area |
| Soil test | `POST /api/district-ops/soil-tests` | unique sample id; never lab-verified on entry |
| Advisory request | `POST /api/district-ops/advisory-cases` | duplicate open case (same subject, 24 h) → 409 |
| Assign expert | `PATCH …/advisory-cases/:id/assign` | expert active, serves the district; demo expert never on production case |
| Field visit | `POST /api/district-ops/field-visits` | farm of the farmer; date not in the past |
| Visit report | `PATCH …/field-visits/:id` | COMPLETED needs actual date + observations |
| Expert review | `PATCH …/advisory-cases/:id/review` | → UNDER_REVIEW; confirmed diagnosis needs reference + `agriculture.approve`; impossible on demo data |
| Recommendation | `POST /api/district-ops/recommendations` → `PATCH …/approval` | DRAFT → PENDING_APPROVAL → APPROVED/REJECTED; dose only with source; approval needs reference and a different person |
| Resolve / close | `PATCH …/advisory-cases/:id/status` | RESOLVED needs a recorded recommended action; CLOSED is final |

## Labour (existing `LabourRequestStatus`)

| Business term | Stored status |
|---|---|
| PENDING | SUBMITTED / UNDER_REVIEW |
| CONFIRMED (request accepted) | APPROVED |
| ASSIGNED (team assigned) | LABOURERS_ASSIGNED |
| IN_PROGRESS · COMPLETED · CANCELLED | same |

`POST /api/labour-requests` (staff must pass `farmerId`; district & environment inherited from the farmer) → `PATCH /api/district-ops/labour-requests/:id/assign-team` (team available, large enough, same environment & district) → `…/status` IN_PROGRESS → COMPLETED. Starting without a team → 409.

## Machinery

```
REQUESTED → UNDER_REVIEW → ASSIGNED → CONFIRMED → IN_PROGRESS → COMPLETED
     ↘ REJECTED / CANCELLED (reason required)
```

`POST /api/district-ops/machinery-bookings` (category from master list, date not past, duplicate guard) → `…/assign` (machine of the requested category, AVAILABLE + PUBLISHED, same environment; expected cost = duration × rate when units match) → `…/status`.

## Field visits

`SCHEDULED → ASSIGNED → IN_PROGRESS → COMPLETED`, `RESCHEDULED` (new date required), `CANCELLED`. Experts see only visits assigned to them or unassigned. Visits record village only — no GPS is captured.

## Support

`OPEN → ASSIGNED → IN_PROGRESS → WAITING_FOR_FARMER → RESOLVED → CLOSED`, `ESCALATED` (needs `support.assign`). RESOLVED needs resolution notes. Notes are logged, never sent; demo tickets accept internal notes only.

## Procurement (marketplace-service)

```
SUBMITTED → TEAM_REVIEW → BUYER_MATCHING → PRICE_DISCUSSION → FARMER_APPROVAL → CONFIRMED → FULFILMENT → COMPLETED
                                                                    (CANCELLED from any open stage)
```

`PATCH /api/district-ops/procurement/listings/:id/stage`. Stages cannot be skipped; CONFIRMED / COMPLETED / CANCELLED need `procurement.approve`. The public listing status follows the stage (ACTIVE → IN_NEGOTIATION → PROCURED / INACTIVE).

## District rollout

`PLANNED → ONBOARDING → ACTIVE_PILOT → ACTIVE` (+ PAUSED / INACTIVE). Activation needs imported villages and at least one assigned staff member. New districts start PLANNED with every service DISABLED and are never shown as operational until activated.
