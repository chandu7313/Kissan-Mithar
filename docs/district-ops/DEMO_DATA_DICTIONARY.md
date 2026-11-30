# Demo Data Dictionary — Gadwal synthetic dataset

Batch `DEMO-GADWAL-V1` · environment `DEMO` · `sourceType = SYNTHETIC_DEMO_DATA`. These are **demonstration quantities only** — not claims about real farmers, providers or operations in Gadwal.

## Quantities (as seeded)

| Category | Target | Seeded | Notes |
|---|---:|---:|---|
| Farmers | 60 | 60 | `DEMO-FARMER-001…060`, names "Demo Farmer NNN" |
| Demo buyer accounts | — | 3 | `DEMO-BUYER-001…003` (`profileType = BUYER`; buyer requests reference a farmers row) |
| Farms | 75 | 75 | 15 farmers own two farms |
| Crop cycles | 100 | 100 | 75 current season + 25 previous rabi (completed) |
| Labour teams | 20 | 20 | `DEMO-LABOUR-001…020` |
| Labour capacity records | 80 | 80 | 4 weekly records per team |
| Machinery owners | 15 | 15 | service providers `DEMO-MACHINERY-OWNER-001…015` |
| Machinery listings | 25 | 25 | `DEMO-MACHINERY-001…025` |
| Machinery requests | 30 | 30 | `DEMO-MBK-001…030` |
| Soil test reports | 40 | 40 | 36 farms + 4 follow-up tests (`previousTestId`) |
| Fertilizer / input products | 30 | 30 | `DEMO-PRD-001…030` |
| Expert profiles | 8 | 8 | `DEMO-EXPERT-001…008` (cannot sign in) |
| Advisory requests | 40 | 40 | `DEMO-ADV-001…040` |
| Recommendations | — | 23 | Limited to advisory cases of a nutrient / fertilizer / soil / pest / disease category with an assigned expert |
| Field visits | 30 | 30 | `DEMO-VISIT-001…030` |
| Labour service requests | 40 | 40 | `DEMO-LABREQ-001…040` |
| Procurement (seller) requests | 20 | 20 | `DEMO-PROC-001…020` |
| Buyer requests | — | 6 | `DEMO-BUYREQ-001…006` + 5 potential matches |
| Support tickets | 25 | 25 | `DEMO-TICKET-001…025` |
| Notifications | — | 37 | linked to the record they describe; never sent |
| Orders / payments | — | 12 / 12 | `DEMO-ORD-*`, `DEMO-TXN-*`; no payment gateway involved |
| Service providers (all types) | — | 46 | 20 labour, 15 machinery, 8 expert, 3 input suppliers |
| Activity log entries | — | 374 | history for cases, visits, tickets, bookings, labour |

## Distribution

Records use only official villages (54 distinct villages for farmers). Mandal weights are deliberately uneven — Gadwal 9, Itikyal 7, Alampur 6, Maldakal 6, Dharoor 5, Ieeza 5, Ghattu 5, Manopad 4, Undavelli 4, KT Doddi 4, Rajoli 3, Waddepally 2, **Yerravalli 0** (no published villages).

## Status mixes

| Entity | Mix |
|---|---|
| Advisory | NEW 6 · PENDING 4 · ASSIGNED 7 · UNDER_REVIEW 7 · WAITING_FOR_INFORMATION 4 · RESOLVED 7 · CLOSED 5 |
| Field visits | COMPLETED 10 (4 awaiting expert follow-up) · SCHEDULED 5 · ASSIGNED 7 (some overdue) · IN_PROGRESS 1 · RESCHEDULED 4 · CANCELLED 3 |
| Labour requests | SUBMITTED 8 · UNDER_REVIEW 4 · APPROVED 5 · LABOURERS_ASSIGNED 7 · IN_PROGRESS 5 · COMPLETED 8 · CANCELLED 3 |
| Machinery bookings | REQUESTED 6 · UNDER_REVIEW 4 · ASSIGNED 5 · CONFIRMED 4 · IN_PROGRESS 2 · COMPLETED 6 · CANCELLED 2 · REJECTED 1 |
| Soil review | PENDING_REVIEW 14 (+4 follow-ups) · UNDER_REVIEW 6 · REVIEWED 17 · REJECTED 3 |
| Procurement stage | across all 9 stages |
| Support tickets | OPEN 4 · ASSIGNED 4 · IN_PROGRESS 4 · WAITING_FOR_FARMER 3 · ESCALATED 2 · RESOLVED 5 · CLOSED 3 |

## Internal consistency (verified by SQL after seeding — all 0 violations)

Crop area ≤ farm area · one current cycle per farm · harvest dates after sowing and not in the future · active cycles not past harvest · growth stage derived from days since sowing · soil test village = farm village · advisory crop cycle belongs to the case's farm · assigned labour team large enough · assigned machine matches the requested category · labour task and machinery category follow the crop's current stage.

Dates are generated relative to the seed time in Asia/Kolkata (sowing windows per season: e.g. kharif cotton sown Jun–Jul, rabi bengal gram Oct–Nov). These synthetic durations are used only for date coherence and are **not** written to the crop catalogue.

## What is never generated

Real-looking names or phone numbers (identifiers like `DEMO-FARMER-007` are used, contact fields are `DEMO-NO-CONTACT`) · GPS coordinates · laboratory-verified soil results (`testingSourceType = SYNTHETIC_DEMO`, `labVerified = false`) · application doses (`doseText` always null) · confirmed diagnoses (`diagnosisStatus = UNCONFIRMED`) · verified providers (only `UNVERIFIED` / `PENDING`) · ratings · weather forecasts · knowledge-base publications.

Prices, rates, stock, wages, budgets, quantities and expected costs are **illustrative** and labelled so in the record notes and the UI.
