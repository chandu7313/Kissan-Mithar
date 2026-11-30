# RBAC Architecture — Kissan Mithar

**Status:** implemented 2026-11-30 · **Owner:** API Gateway (`services/api-gateway`)
**Related:** [ROLE_PERMISSION_MATRIX.md](./ROLE_PERMISSION_MATRIX.md) · [RBAC_API_DOCUMENTATION.md](./RBAC_API_DOCUMENTATION.md) · [RBAC_SECURITY_TESTS.md](./RBAC_SECURITY_TESTS.md) · [RBAC_DEPLOYMENT_GUIDE.md](./RBAC_DEPLOYMENT_GUIDE.md)

## 1. Audit findings (before this change)

| # | Finding | Severity | Resolution |
|---|---|---|---|
| A1 | `POST /api/auth/verify` and `/api/auth/login` issued a **staff JWT for any admin/expert email** when `role: "ADMIN"` was sent and no `idToken` was supplied (no password, no OTP). In production a farmer session could also be minted from a phone number alone. | Critical | Staff roles are rejected on these endpoints (403); production requires a Firebase `idToken`. |
| A2 | Authorization was role-name based (`requireRole('ADMIN')`). Nine of the ten business roles are stored in the `admins` table, so **every admin-type role** (e.g. Marketing) passed admin checks: user management, audit logs, broadcasts, farmer edits. `requireStaffRole` also short-circuited for `role === 'ADMIN'`. | Critical | Granular permission checks everywhere; role names no longer grant access. |
| A3 | `staffRole` came from the JWT; role changes and deactivation took effect only after the 30-day token expired. | High | Gateway resolves role, active status and permissions **from the database on every request** (≤30 s cache, invalidated on change). |
| A4 | The web portal mounted every page for every user (hidden with CSS), so each page fetched its data regardless of role. Sidebar used hard-coded role conditions. | High | Pages mount only when permitted; navigation generated from the catalog; direct URLs guarded. |
| A5 | Downstream services are exposed through public Lambda Function URLs (`AuthType: NONE`) and accept a Bearer JWT directly, bypassing gateway checks. | High | In production, staff tokens are rejected unless the request comes through the HMAC-signed gateway (`ENFORCE_GATEWAY_FOR_STAFF`). Services also apply their own permission checks. |
| A6 | Personal data (phones, GPS, bank/UPI fields) were returned unfiltered to every staff role. | High | Field-level policies at the gateway (mask contact, strip location, strip financial data). |
| A7 | The Flutter app ships the Supabase anon key; no RLS was found in the repo for `public` tables (incl. `admins.passwordHash`). | High (needs verification in the Supabase console) | New tables have RLS enabled; `20261130_supabase_rls_lockdown.sql` is provided for review. |
| A8 | Audit events for admin CRUD were written as `LOGIN`/`LOGOUT` rows with an `actionType` in metadata; `/auth/logout` trusted `userId` from the request body. | Medium | Dedicated append-only `access_audit_logs`; logout prefers the verified token identity. |
| A9 | Deleting admins only guarded "last admin row", not "last active Super Admin"; no self-protection. | Medium | Last-active-Founder, self-demotion and self-deactivation guards. |

## 2. Model

```
User (admins / experts row) ──staffRole──▶ Role (rbac_roles)
                                              │
                                              ▼
                              Permission (rbac_permissions)  "module.action"
                                              │
                         ┌────────────────────┴───────────────────┐
                    Data scope                            Field policy
         (ROLE_DATA_SCOPES: all | assigned)    (contact / location / financial)
```

* **Single source of truth:** `shared/rbac/catalog.ts` defines modules, 89 permissions, the ten roles and their defaults, founder-only permissions, field policies, data scopes, portal navigation and approval statuses. `node scripts/sync-rbac.mjs` copies it into each service and the web app (each deploys from its own Docker context). CI fails if a copy drifts.
* **User → role:** the existing `staffRole` column on `admins` / `experts` (one role per account). No new user table and no duplicate role column. Role keys match the values already in production (`AGRONOMY_EXPERT`, `FIELD_COORDINATOR`, `MARKETING_MANAGER`, …).
* **Role → permission:** `rbac_role_permissions` (database). If a role has never been seeded, the catalog default applies, so the system works before the seed runs.
* **Invariants enforced in code (not configurable):**
  * `SUPER_ADMIN` always holds every permission (immutable).
  * Founder-only permissions (`users.assign_role`, `roles.manage`, `permissions.manage`, `business_config.manage`) are stripped from every other role, even if present in the database.
  * An actor can only grant or revoke permissions they hold themselves (`canDelegatePermission`).
  * Nobody can change their own role or status; the last active Founder cannot be demoted, deactivated or deleted.

## 3. Request flow

```
Browser / App ──Bearer JWT──▶ API Gateway
   1. attachPrincipal / authenticate   verify JWT → load staff row (active?) → role → permissions   [rbac/principal.ts]
   2. enforceRoutePolicy              first matching rule in ROUTE_RULES; staff default-deny          [rbac/routePolicy.ts]
        ├─ escalate(body)             approvals need *.approve (e.g. status=DELIVERED)
        └─ scope                      Agriculture Expert → only assigned/unassigned records (DB lookup)
   3. proxy (HMAC-signed)             forwards DB-resolved x-user-staff-role + x-user-permissions;
                                      client-supplied x-user-* headers are never forwarded
   4. response                        field policies applied for staff; audit record for audited rules
Downstream service
   * staff Bearer tokens without the gateway signature → 403 (production)
   * requirePermission(...) on staff routes (defense in depth)
```

Gateway-native endpoints (`/api/access`, `/api/admin/rbac`, `/api/admin/finance`, `/api/admin/users`, `/api/admin/system-health`) use `authenticate` + `requirePermission` / `authorizeResource` directly.

### Middleware toolkit (`services/api-gateway/src/middleware/authorize.ts`)

| Helper | Purpose |
|---|---|
| `authenticate` | 401 unless the token is valid **and** the account exists; 403 if the account is deactivated |
| `attachPrincipal` | Best-effort version for mixed public/private mounts |
| `requirePermission(...all)` / `requireAnyPermission(...any)` | 403 with an `ACCESS_DENIED` audit record |
| `requireRole(...roleKeys)` | Role-defined rules (use sparingly) |
| `requireStaff` | Rejects farmer tokens |
| `authorizeResource(check)` | Record-level checks (ownership, assignment, separation of duties) |
| `checkAssignedScope` | Data-scope helper used by the route policy |

## 4. Frontend

* `GET /api/access/me` returns the effective profile (permissions, navigation ids, landing tab, field-protection summary). `AccessProvider` refetches it every 60 s and on window focus. On 401/403 the session is cleared and the user returns to login with the server's message.
* `localStorage` holds only the token. The cached `role` / `staffRole` there are ignored for authorization; this was verified in the browser by tampering with the stored role.
* Sidebar = `PORTAL_NAVIGATION` filtered by server permissions. Routes are `/admin/<tab>`; a forbidden tab renders **Access Denied** and its page is never mounted, so its data is never fetched. Nothing renders until the profile has loaded, and if verification fails nothing protected is shown.
* `<Can permission | anyOf | allOf>` hides create/edit/delete/approve/export controls; approval-only status options are hidden or disabled.
* Login role cards still authenticate with real credentials and now send `expectedRole`. The identity service rejects a mismatch **after** verifying the password. The card never grants a role.

## 5. Approval workflows

| Workflow | Edit permission | Approval permission (enforced by gateway `escalate` + service) |
|---|---|---|
| Procurement (Agri Bazaar buyer requests) | `procurement.edit` (sourcing states) | `procurement.approve` for `PROCUREMENT_IN_PROGRESS`, `DELIVERED`, `CANCELLED`, and DELETE |
| Partnerships | `collaborations.edit` | `collaborations.approve` for `ACCEPTED` / `REJECTED` |
| Orchard plans | `agriculture.edit` | `agriculture.approve` for `PLAN_READY` / `COMPLETED` |
| Payment reconciliation (new, over existing `payment_transactions`) | `finance.create` → `SUBMITTED` | `finance.approve` → `APPROVED` / `REJECTED`; the **submitter can never approve** (route check + conditional update + DB `CHECK`) |

Existing domain status enums were not changed. The generic vocabulary `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED/REJECTED → COMPLETED` is used by the new reconciliation workflow (`APPROVAL_STATUSES`).

## 6. Audit

`access_audit_logs` (append-only; a DB trigger blocks UPDATE/DELETE) captures actor id, role and email, action, module, resource type and id, outcome (`SUCCESS`/`DENIED`), IP, user-agent, request id, previous value, new value and metadata. Secrets (`password*`, `token`, `otp`, `authorization`, …) are redacted before writing. Events recorded:

* role changes, permission changes, account deactivation/reactivation, admin account create/update/delete
* every gateway `ACCESS_DENIED`, self-modification attempts, SoD violations
* procurement / partnership / orchard / service-request / labour state changes, broadcasts, mandi price publishing, farmer edits/deletes
* finance reconciliation submit/approve/reject and finance exports

Login/logout events remain in the existing `auth_audit_logs` table (identity service).

## 7. Known limitations / follow-ups

1. **KM 360** has permissions (`km360.*`) and gates the AI chat drawer, but there is no dedicated KM 360 admin workspace (conversation review UI) in the portal yet.
2. **Marketing campaigns** map to the existing broadcast feature only; there is no campaign/content CMS in the codebase.
3. **Finance** covers the existing commerce payment data and the new reconciliation workflow. No revenue/expense/GST ledger exists in the codebase, so none was invented.
4. Principal cache is per-instance (≤30 s). Changes apply instantly on the instance that made them and within 30 s elsewhere. Set `RBAC_PRINCIPAL_CACHE_MS` lower if needed.
5. The gateway → service HMAC signs `service:timestamp:method:path` but not the forwarded user headers. Binding user headers into the signature would harden service-to-service trust further.
6. The **mobile app** (farmer role) is unaffected by staff RBAC. Farmer data ownership continues to be enforced by each service.
7. The UI matrix lets the Founder tune existing roles; creating brand-new roles requires a catalog change (deliberate: keeps roles reviewable in code).
