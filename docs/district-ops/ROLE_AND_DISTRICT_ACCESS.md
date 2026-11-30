# Role and District Access

Authorization chain for every district endpoint:

```
AUTHENTICATION  (JWT verified at the gateway; principal re-read from the database)
      ↓
PERMISSION      (gateway route policy rbac/routePolicy.ts + service requirePermission)
      ↓
DISTRICT SCOPE  (x-user-districts, resolved by the gateway from district_staff_assignments)
      ↓
RESOURCE SCOPE  (Agriculture Expert → assigned or unassigned records only)
      ↓
ACTION          (server-side state machine, environment and linkage checks)
```

Frontend navigation is presentation only; every decision above is enforced on the backend and covered by direct-API tests.

## District scope

| Principal | Scope |
|---|---|
| Founder / Super Admin (`COMPANY_WIDE_ROLES`) | `*` — all districts |
| Any other staff | the districts in `district_staff_assignments` (+ legacy records with no district) |
| Staff with no assignment | no district records |
| Farmer | own records (ownership checks), not district scope |

The scope is computed by the gateway from the database (cached ≤ 30 s), forwarded as `x-user-districts` only over the HMAC-signed gateway → service channel, and never read from tokens, bodies or browser storage. Records outside scope return **404** (existence is not revealed); an explicit out-of-scope `districtId` filter returns **403**.

District assignment is managed by the Founder in **Districts & Rollout → District staff** (`districts.manage`, founder-only).

## New permissions

| Permission | Purpose |
|---|---|
| `districts.view` | View districts, mandals, villages, services, rollout |
| `districts.manage` *(founder-only)* | Create/edit/activate districts, service switches, assign district staff |
| `field_visits.view / create / edit / assign` | Field visit schedule and reports |
| `support.view / create / edit / assign` | Farmer support tickets, escalation, communication log |

Existing permissions reused: `farmers.*` (farmers, farms, crop cycles), `agriculture.*` (soil, recommendations, expert review, approval), `service_requests.*` (advisory intake, assignment, status), `field_services.*` (labour, machinery, bookings), `procurement.*` / `agri_bazaar.*`, `products.view`, `analytics.*`, `finance.*`.

## Role summary (defaults)

| Role | District data |
|---|---|
| Founder / Super Admin | Everything, all districts; district administration |
| System Admin | Technical only. Farmer directory read (PII masked); no district operations, no finance |
| Operations Manager | Farmers, farms, advisory intake/assignment, field visits (incl. assign), support (incl. assign), labour & machinery, procurement |
| Agriculture Expert | Farmers (read), crops, soil review, advisory review, recommendations (draft/approve others'), field visits — **assigned or unassigned only** |
| Procurement Manager | Procurement desk (seller/buyer requests, stages incl. confirm/complete), product catalogue |
| Farmer Support | Farmers, support tickets (incl. assign/escalate), advisory intake, labour/machinery requests, field visits (read), procurement (read) |
| Field Services Manager | Labour teams & requests, machinery listings & bookings, field visits (incl. assign), service-request read |
| Finance & Compliance | Finance (environment-separated), financial KPIs; no farmer operations |
| Marketing & Communications | Dashboard aggregates only; no district operations |
| Business Analyst | Read-only dashboards and lists; every write returns 403 |

Separation of duties: a recommendation cannot be approved by its author; confirming a diagnosis needs `agriculture.approve` **and** a supporting reference; confirming / completing / cancelling procurement needs `procurement.approve`; escalating a ticket needs `support.assign`.

## Verified by tests

- `services/api-gateway/test/district.test.ts` — route policy for 25 endpoint/body combinations × all 10 roles, scope helpers, principal scope resolution (66 checks, offline).
- `services/api-gateway/test/district.integration.ts` — live direct API calls for all 10 roles, cross-district isolation with a second district, expert assignment scope, finance separation (107 checks).
