# Geographical Master Data

## Hierarchy

```
Kissan Mithar (one platform)
└── geo_states            (TG — Telangana, country India)
    └── geo_districts     (TG-JGW — Jogulamba Gadwal; operationalStatus)
        ├── geo_revenue_divisions (TG-JGW-RD-GADWAL)
        └── geo_mandals   (13; revenueDivisionId → division)
            └── geo_villages (203; officialCode, codeScheme, source, verifiedAt)
geo_aliases               (MANDAL / VILLAGE / DISTRICT spelling variants → canonical id)
```

Multiple states, districts, mandals per district and villages per mandal are supported. Every location-dependent business record carries `districtId` (and, where meaningful, `mandalId` / `villageId`) enforced by foreign keys.

## Source and import

| File | Purpose |
|---|---|
| `shared/geo/jogulamba-gadwal.json` | Official data extracted from the district portal HTML tables on **2026-11-30** — no manual edits |
| `shared/geo/geo-import-template.csv` | Template for importing the next district from its official listing |
| `services/api-gateway/scripts/import-geo-master.ts` | Idempotent importer (`npm run geo:import`); also loads master lists and the crop catalogue |

Source pages (identical village tables on both):
- https://gadwal.telangana.gov.in/mandals-villages/
- https://gadwal.telangana.gov.in/village-panchayats/

The importer refuses non-local databases unless `--confirm-host=<host>` names the target. It upserts master-data columns only and never touches a district's operational status.

Village ids are `VIL-<officialCode>`; mandal ids are `TG-JGW-<NAME>` (KT Doddi → `TG-JGW-KTDODDI`).

## Village counts per mandal (as published)

| Mandal | Villages | Portal list code |
|---|---:|---:|
| Kaloor Thimmanon Doddi | 16 | 1 |
| Dharoor | 15 | 2 |
| Gadwal | 19 | 3 |
| Itikyal | 21 | 4 |
| Maldakal | 19 | 5 |
| Ghattu | 18 | 6 |
| Ieeza | 19 | 7 |
| Rajoli | 11 | 8 |
| Waddepally | 9 | 9 |
| Manopad | 20 | 10 |
| Undavelli | 17 | 11 |
| Alampur | 19 | 12 |
| Yerravalli | 0 — not published | — |
| **Total** | **203** | |

## Aliases (canonical value stored once)

| Canonical | Aliases (source) |
|---|---|
| Dharoor | Dharur (village table; founder list) |
| Ieeza | Aiza (village table; founder list) |
| Itikyal | Itikyala (founder list) |
| Kaloor Thimmanon Doddi | Kaloor Timmanadoddi, Kaloor_Timmanadoddi (village table), KT Doddi (founder list) |
| Undavelli | Undavelly (map page; founder list) |
| Waddepally | Waddepalle (village table) |
| Yerravalli | Yarravally (founder list) |

Resolution: `GET /api/geo/resolve?q=<text>&type=MANDAL|VILLAGE` normalises (lower-case, alphanumerics only) and returns `RESOLVED`, `AMBIGUOUS` or `NOT_FOUND`. The importer reports any alias that would map to two mandals.

## Known source discrepancies (not silently resolved)

| Id | Discrepancy | Handling |
|---|---|---|
| GEO-D1 | Demography and map pages list **13** mandals; the District Panchayat Office page tables show **12** | 13 used (latest listing incl. Yerravalli); 12 recorded only |
| GEO-D2 | Village tables cover 12 mandals / 203 villages; **Yerravalli has no village table** | Yerravalli created with `villageListStatus = NOT_PUBLISHED_ON_PORTAL`, zero villages; no village reassigned without an official notification |
| GEO-D3 | **255** is the Gram Panchayat count; the Panchayat Office page also mentions "296 Villages" in a programme context | Neither used as a village count |
| GEO-D4 | Mandal spellings differ between pages | Aliases with source |
| GEO-D5 | 6-digit village codes appear to be Census 2011 codes; not cross-checked against Census / LGD | Stored with `codeScheme = DISTRICT_PORTAL_PUBLISHED` |

## Adding a district

See [DISTRICT_EXPANSION_GUIDE.md](DISTRICT_EXPANSION_GUIDE.md). Never invent villages or codes: when a listing is unavailable, create the district and mandals with `villageListStatus = NOT_IMPORTED` and record the gap.
