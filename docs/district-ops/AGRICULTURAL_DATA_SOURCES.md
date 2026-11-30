# Agricultural & Administrative Data Sources

| Source | Used for | Status |
|---|---|---|
| https://gadwal.telangana.gov.in/ | District identity | Verified 2026-11-30 |
| https://gadwal.telangana.gov.in/demography/ | Area, divisions, mandal & GP counts | Verified 2026-11-30 |
| https://gadwal.telangana.gov.in/map-of-district/ | 13-mandal list & spellings | Verified 2026-11-30 |
| https://gadwal.telangana.gov.in/mandals-villages/ | 203 villages, codes, mandal parentage | Extracted 2026-11-30 (HTML tables, no edits) |
| https://gadwal.telangana.gov.in/village-panchayats/ | Same tables (cross-check) | Identical to the above |
| https://gadwal.telangana.gov.in/district-panchayat-office/ | 255 Gram Panchayats; older "12 mandals" figure | Recorded as discrepancy GEO-D1 / GEO-D3 |
| https://www.nabard.org/auth/writereaddata/tender/TLG_Jogulamba_Gadwal.pdf | Initial crop list (as supplied) | Downloaded; scanned image — **not machine-verified**; crops kept PENDING_VERIFICATION |

## Not sourced (therefore not stored)

- Crop duration, suitable soils, water requirement, common problems — empty until an agricultural university / ICAR / KVK source is reviewed.
- Fertilizer or pesticide doses — never stored without a reference; the database rejects a dose without `referenceSource`.
- Knowledge-base content — no new documents were imported; existing `knowledge_documents` (RAG) are unchanged. Import genuine ICAR / SAU / KVK / label documents through the existing KM 360 knowledge workflow with `isVerified` set by a reviewer.
- Weather — no synthetic forecasts were created. The existing live integration (`agricultural-ai-service /api/weather`) remains the only weather source. Mandal coordinates were not added because no verified source was used.

## Standard references used

- Botanical names (Oryza sativa, Gossypium spp., Zea mays, Cajanus cajan, Capsicum annuum, Cicer arietinum, Arachis hypogaea) — standard nomenclature.
- Fertilizer compositions in the demo catalogue (e.g. Urea 46% N, DAP 18-46-0, MOP 60% K2O, SSP 16% P2O5) — standard grade designations of the generic products; prices, stock and suppliers are illustrative.
- Telugu crop names (వరి, పత్తి, మొక్కజొన్న, కంది, మిరప, శనగ, వేరుశనగ) — common names; to be reviewed by the regional team.
