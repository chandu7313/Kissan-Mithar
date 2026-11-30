# RBAC Security Tests

## How to run

```bash
cd services/api-gateway
npm run test:rbac        # RBAC authorization suite (in-memory store, never touches a database)
npm test                 # RBAC suite + gateway ↔ 7 services integration suite
node ../../scripts/sync-rbac.mjs --check   # catalog copies in sync
```

The RBAC suite forces `DATABASE_URL` to an unreachable local address, so it can never touch a real database. It runs the **real** gateway (routes, middleware, policy table, field masking, admin and finance services) against `test/support/memoryRbacRepository.ts` and a stub upstream service. Section 4 boots the real field-service and identity-service apps.

## Results (2026-11-30, local run)

| Suite | Result |
|---|---|
| `api-gateway` · `test/rbac.test.ts` | **213 passed, 0 failed** |
| `api-gateway` · `test/gateway.test.ts` | 16 passed, 0 failed (run with a dummy `DATABASE_URL`) |
| `identity-service` | 13 passed, 0 failed |
| `field-service` | 10 passed, 0 failed |
| `marketplace-service` | 7 passed, 0 failed |
| `agricultural-ai-service` | 8 passed, 0 failed |
| `analytics-service` | 8 passed, 0 failed |
| `notification-service` | 9 passed, 0 failed |
| `media-service` | 9 passed, 0 failed |
| `web` · `tsc` + `vite build` | pass |

A mutation check (weakening the `farmers.delete` rule to `farmers.view`) made 3 RBAC assertions fail, confirming the suite detects regressions.

Two pre-existing tests were updated because behaviour intentionally changed:
* `gateway.test.ts`: the forged admin token now needs a registered staff account (in-memory), and farmer → analytics is denied **at the gateway** (no `x-served-by`).
* `notification-service`: an admin token with no stored role (System Admin by default) can no longer broadcast. The test now uses Marketing and adds the System Admin negative case.

## Coverage

### 1. Catalog
* Ten roles exist; every default permission key exists; every role has an explicit non-empty set whose landing tab it can open.
* Founder = all permissions; no other role holds a founder-only permission.
* Business Analyst: no create/edit/delete/approve/assign/publish/admin permissions and no PII permissions.
* System Admin: no finance, revenue analytics, bank data, role assignment or permission management; has audit, settings and integrations.
* Per-role assertions for Expert, Farmer Support, Marketing, Finance, Procurement, Field Services.
* Delegation: immutable Founder role, founder-only keys, cannot delegate what you don't hold.
* Generated navigation per role (Founder, Expert, Procurement, Marketing, System Admin, Analyst).

### 2. Route policy (pure) — includes every denial from the specification

| Case | Expected |
|---|---|
| Agriculture Expert → marketing stats / finance | DENY |
| Marketing → financial transactions, farmer directory | DENY |
| Business Analyst → delete farmer, change procurement status, accept partnership | DENY |
| Farmer Support → manage roles (HTTP), approve procurement | DENY |
| Procurement Manager → manage users (HTTP), assign labour | DENY |
| System Admin → finance records (HTTP), edit farmer | DENY |
| Normal user / System Admin / Farmer → assign self Super Admin (HTTP) | DENY |
| Unauthenticated → protected API | 401 |
| Staff → any endpoint without a policy rule | DENY (default deny) |
| `procurement.edit` without `procurement.approve` → `CANCELLED` | DENY |

### 2b. Field-level protection
Analyst: name visible; phone/email masked; bank details and GPS removed; village kept. Operations: contact and location visible, bank still forbidden. Founder: full record. The source object is not mutated.

### 3. HTTP enforcement through the gateway
* **Authentication:** no token, expired token, forged signature → 401; deactivated account → 403; deleted account → 401.
* **Profiles:** `/api/access/me` for each of the ten roles matches the matrix exactly.
* **Module matrix:** positive and negative calls for every role (24 cases).
* **Masking** through the proxy; Finance sees payment payloads, others don't.
* **Trusted identity:** spoofed `x-user-staff-role` / `x-user-permissions` headers replaced; a token claiming `SUPER_ADMIN` for an analyst is ignored (DB wins, `roleChangedSinceLogin` reported); body `role` / `permissions` ignored.
* **Escalation:** self role change, Founder self-demotion and self-deactivation, System Admin disabling the Founder, editing the immutable Founder role, delegating a founder-only permission, role/account-type mismatch, deactivated Founder acting, and last-active-Founder demote/deactivate/delete (409).
* **Lifecycle & refresh:** role change takes effect on the next request; deactivate → locked out; reactivate → access restored; revoking `farmers.view` → next request 403 and navigation updated; reset restores defaults.
* **IDOR / record scope:** an expert can change assigned and unassigned orchard requests, but not another expert's (403); Founder can change any.
* **Separation of duties:** submit → 201; duplicate open → 409; submitter approve → 403; analyst approve → 403; second finance user approve → 200; re-decide → 409.
* **Audit:** all key actions recorded, with actor and previous/new values; no tokens or passwords stored; no edit/delete endpoint.

### 4. Downstream defense in depth
* Staff token sent directly to field-service with `ENFORCE_GATEWAY_FOR_STAFF=true` → 403.
* HMAC-signed gateway call carrying Marketing's permissions → field-service denies collaborations (403).
* Identity `/auth/verify` and `/auth/login` with `role: ADMIN/EXPERT` and no credential → 403 (closes finding A1).
* Unknown `expectedRole` → 400.

## Browser verification (manual E2E, local harness)

Run against the real gateway with the in-memory RBAC store and the Vite dev server:
* Business Analyst with **localStorage tampered to `SUPER_ADMIN`**: sees only the analyst workspaces; the role label comes from the server.
* `/admin/access-control` and `/admin/finance` typed directly → **Access Denied**; protected pages are not mounted.
* Founder: full navigation incl. Finance and Administration. Revoked `farmers.view` from Business Analyst in the matrix UI → saved, audit entry shown → analyst's next load has no Farmers item and `/admin/farmers` is denied.
* Expert sidebar: Dashboard, Farmers, Services Desk, Orchard Surveys, Expert Consultations, Experts Directory.
* Marketing sidebar: Dashboard, Marketing & Broadcast, Analytics & Reports; export buttons hidden.
* Mobile width (375 px): bottom navigation shows only permitted workspaces.
* Found and fixed during E2E: a CORS-blocked request header on `/access/me`; the header's system-health poll ran for every role; one crashing page blanked the whole portal (now contained by a per-workspace error boundary).

## Not covered by automated tests
* `expectedRole` mismatch with a **correct** password, because it needs a staff row in a database. The code path is reviewed, but only schema validation is exercised.
* Prisma repository queries against PostgreSQL. Run the migration and seed in staging and smoke-test (see the deployment guide).
* There is no frontend unit-test framework in `web/`. Frontend logic is verified through the shared catalog tests, `tsc`, the production build and the browser checks above.
