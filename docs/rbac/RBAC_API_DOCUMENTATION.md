# RBAC API Documentation

All endpoints are served by the API gateway under `/api`. Responses use the existing envelope:
`{ "success": true, "data": … }` or `{ "success": false, "error": { "message", "statusCode", "timestamp" } }`.

| Status | Meaning |
|---|---|
| `401` | No/invalid/expired token, or the staff account no longer exists |
| `403` | Authenticated but not permitted, or the account is deactivated |
| `409` | Business-rule conflict (last active Founder, reconciliation already decided/open) |

## 1. Access profile

### `GET /api/access/me` — any authenticated user
Returns the effective access profile resolved from the database (`Cache-Control: no-store`).

```json
{
  "userId": "…", "kind": "staff", "accountType": "ADMIN",
  "roleKey": "BUSINESS_ANALYST", "roleName": "Business Analyst",
  "permissions": ["analytics.view", "…"],
  "permissionSource": "database | catalog-default",
  "roleChangedSinceLogin": false,
  "navigation": ["dashboard", "reports", "…"],
  "defaultTab": "reports",
  "dataScopes": {},
  "fieldProtection": { "contact": "masked", "location": "hidden", "financial": "hidden" }
}
```

## 2. Role & permission administration — `/api/admin/rbac`

| Method & path | Permission | Notes |
|---|---|---|
| `GET /catalog` | `roles.view` or `users.view` | Modules, permissions, roles with defaults |
| `GET /roles` | `roles.view` | Effective permissions per role, `editablePermissions` for the caller, members |
| `PUT /roles/:roleKey/permissions` | `permissions.manage` 🔒 | Body `{ "permissions": string[] }` (full set). Every added/removed key must pass delegation rules. `SUPER_ADMIN` → 403 |
| `POST /roles/:roleKey/reset` | `permissions.manage` 🔒 | Restore catalog defaults |
| `GET /users` | `users.view` | All staff (admins + experts); phone masked without `pii.contact.view` |
| `PATCH /users/:id/role` | `users.assign_role` 🔒 | Body `{ "roleKey" }`. Not self; role must match account table; last active Founder protected |
| `PATCH /users/:id/status` | `users.disable` | Body `{ "isActive": boolean }`. Not self; Founder accounts only by Founder; last active Founder protected |
| `GET /audit?module=&action=&actorUserId=&resourceId=&limit=` | `audit_logs.view` | Read-only; no edit/delete endpoints exist |

## 3. Finance & Compliance — `/api/admin/finance`

| Method & path | Permission | Notes |
|---|---|---|
| `GET /summary` | `finance.view` | Totals by payment status, open reconciliations |
| `GET /transactions?limit=` | `finance.view` | `rawResponse` removed without `pii.financial.view` |
| `GET /transactions/export` | `finance.export` | CSV; audited |
| `GET /reconciliations` | `finance.view` | `canReview` computed for the caller |
| `POST /transactions/:id/reconciliations` | `finance.create` | Body `{ proposedStatus: SUCCESS|FAILED|REFUNDED, note }` → `SUBMITTED` |
| `POST /reconciliations/:id/approve` | `finance.approve` | **Separation of duties**: submitter → 403 |
| `POST /reconciliations/:id/reject` | `finance.approve` | Same SoD rule |

## 4. Legacy admin endpoints (now permission-based)

| Method & path | Before | Now |
|---|---|---|
| `GET /api/admin/users` | any `ADMIN` | `users.view` |
| `POST /api/admin/users` | any `ADMIN` | `users.create` + `users.assign_role` |
| `PATCH /api/admin/users/:id` | any `ADMIN` | `users.edit` + Founder-account protection |
| `DELETE /api/admin/users/:id` | any `ADMIN` | `users.assign_role` + not self + last-active-Founder protection |
| `GET /api/admin/system-health` | any `ADMIN` | `system.health.view` |
| `GET /api/auth/audit-logs` | any `ADMIN` | `audit_logs.view` |

## 5. Proxied endpoints (route policy)

The full table is `services/api-gateway/src/rbac/routePolicy.ts` (`ROUTE_RULES`). Representative rows:

| Endpoint | Staff permission (any-of) | Extra (from body) | Scope / audit |
|---|---|---|---|
| `GET /farmers`, `GET /farmers/:id` | `farmers.view` | | masked fields |
| `PATCH /farmers/:id` | `farmers.edit` | | audit `FARMER_UPDATED` |
| `DELETE /farmers/:id` | `farmers.delete` | | audit |
| `PATCH /agri-bazaar/requests/:id/status` | `procurement.edit` | `procurement.approve` for `PROCUREMENT_IN_PROGRESS/DELIVERED/CANCELLED` | audit |
| `POST /agri-bazaar/requests/:id/match` | `procurement.assign` | | audit |
| `PATCH /admin/collaborations/:id/review-status` | `collaborations.edit` | `collaborations.approve` for `ACCEPTED/REJECTED` | audit |
| `PATCH /orchard-requests/:id/status` | `agriculture.edit` | `agriculture.approve` for `PLAN_READY/COMPLETED` | expert scope `assigned`; audit |
| `POST /fertilizer-requests/:id/plan`, `/disease-requests/:id/treatment` | `agriculture.create` | | expert scope; audit `RECOMMENDATION_ISSUED` |
| `POST /labour-requests/:id/assign` | `field_services.assign` | | audit |
| `POST /notifications/admin-broadcast` | `marketing.publish` | | audit `BROADCAST_PUBLISHED` |
| `POST /mandi-prices` | `pricing.edit` | | audit |
| `GET /analytics/*` | `analytics.view` or `dashboard.view` | | |
| `/ai/*` | `km360.view` | | |
| *anything not listed* | **denied for staff** | | `ACCESS_DENIED` audit |

Farmer and anonymous access to public/farmer endpoints is unchanged; ownership remains enforced by each service.

## 6. Identity service changes

| Endpoint | Change |
|---|---|
| `POST /api/auth/verify`, `/api/auth/login` | Staff roles → **403**; production requires a Firebase `idToken` |
| `POST /api/auth/login-password` | Optional `expectedRole` (one of the ten role keys). Mismatch with the stored role → **403** (checked after password verification; audited as `DENIED_ROLE_MISMATCH`) |
| `POST /api/auth/logout` | Uses the verified token identity when present |
| Staff JWT lifetime | `STAFF_JWT_EXPIRES_IN` (default `12h`); farmers keep `JWT_EXPIRES_IN` |

## 7. Headers forwarded to services (gateway → service, HMAC-signed calls only)

| Header | Source |
|---|---|
| `x-user-id`, `x-user-role`, `x-farmer-id`, `x-expert-id`, `x-user-email` | Verified JWT |
| `x-user-staff-role` | **Database** (not the token claim) |
| `x-user-permissions` | **Database**-resolved effective permissions (comma-separated) |

Client-supplied `x-user-*` headers are never forwarded.
