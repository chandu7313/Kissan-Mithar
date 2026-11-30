# Jogulamba Gadwal — District Profile

Kissan Mithar's first operational district. Status in the platform: **ACTIVE_PILOT** (set by migration `20261202_district_operations.sql`).

## Published administrative reference figures

These are official district facts, **not** Kissan Mithar coverage, customer or provider counts.

| Item | Value | Source (verified 2026-11-30) |
|---|---|---|
| Country / State | India / Telangana | — |
| District | Jogulamba Gadwal | https://gadwal.telangana.gov.in/ |
| Headquarters | Gadwal | https://gadwal.telangana.gov.in/demography/ |
| Area | 2,575.5 sq. km | https://gadwal.telangana.gov.in/demography/ |
| Revenue divisions | 1 (Gadwal) | https://gadwal.telangana.gov.in/demography/ |
| Revenue mandals | 13 | demography & https://gadwal.telangana.gov.in/map-of-district/ |
| Gram Panchayats | 255 (a GP count — not a village count) | demography & https://gadwal.telangana.gov.in/district-panchayat-office/ |
| Revenue villages in master data | 203 (12 mandals) | https://gadwal.telangana.gov.in/mandals-villages/ |

## Revenue mandals (canonical names)

Alampur · Dharoor · Gadwal · Ghattu · Ieeza · Itikyal · Kaloor Thimmanon Doddi · Maldakal · Manopad · Rajoli · Waddepally · Undavelli · Yerravalli

Spelling variants are stored as aliases — see [GEOGRAPHICAL_MASTER_DATA.md](GEOGRAPHICAL_MASTER_DATA.md).

## Initial service configuration

`status` = configured in the platform. `commercialStatus` is tracked separately and starts at `NOT_LAUNCHED` for every service: an enabled module does **not** mean it is commercially operational or has verified providers.

| Service | Status |
|---|---|
| Farmer Management, Labour Management, Machinery Management, Soil Management, Crop Management, Fertilizer Guidance, Agriculture Advisory, Field Visits, Expert Consultations | ENABLED |
| Agri Bazaar, Procurement, KM 360 AI | PILOT |

All switches are editable by the Founder / Super Admin under **Administration → Districts & Rollout**.

## Crop catalogue (initial)

Paddy, Cotton, Maize, Red Gram, Chillies, Bengal Gram, Groundnut — **PENDING_VERIFICATION**. The list was supplied for the launch and attributed to the NABARD district reference (https://www.nabard.org/auth/writereaddata/tender/TLG_Jogulamba_Gadwal.pdf). That PDF is a scanned image and could not be machine-verified in this implementation, so no crop is marked verified and no crop is claimed for any specific mandal or village. Duration, soil suitability and water requirement are left empty until sourced.
