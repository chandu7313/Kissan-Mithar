# District Expansion Guide

One platform, one database, one frontend — a new district is data, not a deployment.

1. **Create district master data** — Founder: *Districts & Rollout → Add district* (`POST /api/districts`). Enter only published figures with the official source URL. The district starts `PLANNED`; every service `DISABLED`.
2. **Import verified mandals & villages** — extract the district portal's official listing into `shared/geo/<district>.json` (same shape as `jogulamba-gadwal.json`; template: `shared/geo/geo-import-template.csv`), record discrepancies, then run `npm run geo:import -- --confirm-host=<db-host>` (extend the importer's file list). Never invent villages or codes; unpublished mandals keep `villageListStatus = NOT_PUBLISHED_ON_PORTAL`.
3. **Assign district staff** — *District staff* panel; mark the district manager. Access applies within ~30 s.
4. **Configure services** — set each switch to ENABLED / PILOT; keep `commercialStatus = NOT_LAUNCHED` until the service is genuinely live.
5. **Onboard local providers** — labour teams, machinery owners, input suppliers, experts (`expert_profiles` per district); verify before setting `VERIFIED`.
6. **Register farmers** — staff-assisted registration + farms on official villages.
7. **Activate** — `ONBOARDING → ACTIVE_PILOT` (blocked until villages and staff exist) → `ACTIVE`.

The rollout checklist in the portal tracks steps 1–6 from data; demo records never complete a step.

## What scales automatically

District filters, dashboards, district comparison, staff scoping, analytics, procurement and all operational lists are keyed by `districtId`; nothing in the code is Gadwal-specific except the initial migration seed and the demo dataset.
