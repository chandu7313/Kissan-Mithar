# Kissan Mithar location architecture

How the farmer's location is found, confirmed, stored, changed and audited.

## 1. Two different locations

| What | Where it is stored | Set by |
|---|---|---|
| **Farmer location**: where the farmer registered or lives | `farmers` (`districtId`, `mandalId`, `villageId`, names, GPS fix) | The farmer (onboarding, Profile) or staff |
| **Farm locations**: each farm the farmer owns or cultivates | `farms` (one row per farm: `districtId`, `mandalId`, `villageId`) | Farm and district-operations flows |

The phone's GPS position describes only the farmer's own location. It is never copied to their farms.

## 2. First-run flow (after the name)

1. The screen explains why location is needed, by voice and in text ("To show services and weather for your village…").
2. The farmer taps **Find my village**. Only then does the app ask for foreground location permission.
3. GPS gives latitude, longitude, accuracy and time. If there is no fresh fix within 20 s, the last known fix is used.
4. `POST /api/geo/locate` asks the server where the point is (section 3).
5. **Village found**: the app shows village, mandal, district and state. The voice asks "ఇది మీ గ్రామమేనా?" The farmer chooses **అవును** (Yes) or **మార్చండి** (Change).
6. **Only the mandal found**: that mandal's villages are listed, nearest first.
7. **Only the district found**: its mandals are listed. Nothing is guessed.
8. **Outside our area**: the place is kept as the map named it. The voice says local services are not available there yet, and registration still continues.
9. **Change, or nothing found**: lists of district, then mandal, then village, with search for long lists. "My village is not in the list" lets the farmer write the name in their own script; English typing is never required. "My district is not in the list" covers places outside our area.
10. Nothing is saved until the farmer says yes or picks a place. Saving finishes onboarding.

GPS off, permission refused, no fix or no internet: each has a spoken and written message, a **Try again** button, and the lists as an alternative.

## 3. Finding the place (server)

`field-service`, `src/modules/location/`:

- **`geocoder.ts`**: Google Geocoding API (reverse). Only area names are kept: state, district, sub-district, locality and PIN.
  - Answers are cached in `geo_resolve_cache` per cell of about 110 m (latitude and longitude rounded to 3 decimals) for 180 days. Nearby farmers share one paid lookup. The cache holds place names only, never who asked.
- **`placeMatch.ts`**: matches the names against the official lists. **The official lists decide; the map only supports them.**
  - Each level is matched only inside the one above it: district within the state, mandal within the district, village within the mandal. Neighbouring districts can't be mixed up.
  - A name matches if it is spelled the same, or the same once vowels, aspirate "h" and doubled letters are ignored ("Mahbubnagar" = "Mahabubnagar", "Bhutpur" = "Bhoothpur"), or one letter apart for names of 6+ letters. Alternative spellings in `geo_aliases` count too.
  - Two equally good matches means no pick.
  - If only the district is clear, the mandal and village stay empty.
  - A PIN code is returned only when the map gives a single PIN.
  - If villages have coordinates (`geo_villages.latitude/longitude`), the mandal's villages are listed nearest first.
- **`POST /api/geo/locate`**: for signed-in users only, at most 30 lookups per person per hour.
  - Returns `status` (`VILLAGE` / `MANDAL` / `DISTRICT` / `OUTSIDE` / `UNKNOWN`), the place, `inCoverage`, `nearby` villages, and `lowAccuracy` (true when the fix is worse than 500 m).

## 4. Saving and validation (server)

`identity-service`, `src/services/location.service.ts`:

| Route | Who | Notes |
|---|---|---|
| `PUT /farmers/me/onboarding {location}` | Farmer | Finishes the location step |
| `GET` / `PUT /farmers/me/location` | Farmer | Profile → Change my village |
| `PUT /farmers/:id/location` | Staff with `farmers.edit` | Reason required; only within the staff member's districts; gateway audit `FARMER_LOCATION_CHANGED` |
| `GET /farmers/:id/location-history` | Staff with `farmers.view` | Within their districts |

**Validation:**
- A village must belong to the given mandal, and the mandal to the district.
- Names always come from the official records, never from the app.
- Unknown ids are refused.
- Coordinates must be in range.
- A PIN must be 6 digits.

**Status stored in `farmers.locationStatus`:**
- `VILLAGE`: village id known.
- `MANDAL`: mandal known; the village may be a name the farmer wrote.
- `DISTRICT`: district only.
- `UNLISTED`: outside our lists; names only, never moved into a covered district.

**History:** every change adds a row to `farmer_location_changes` with the farmer, who changed it (id and role), the reason, and the full **before** and **after** values, with a timestamp. Confirming the same place again adds nothing.

The general profile update (`PATCH /farmers/me`, `PATCH /farmers/:id`) no longer changes village, district or state. Only the routes above do. Staff registering a new farmer still enter the place as text, and the farmer confirms it later.

## 5. Coverage

- Coverage is set per district in the backend (`geo_districts.operationalStatus`). `ACTIVE` and `ACTIVE_PILOT` count as in coverage.
- Staff change it on the portal's Districts page, so Kissan Mithar can expand district by district without an app release.
- The launch district is **Mahabubnagar**. It needs its official mandal and village list imported, then its status set to `ACTIVE` (section 8).

## 6. Admin portal

The Farmers dossier Overview has a **Farmer location** panel showing:
- the place, status, source (phone GPS / chosen by farmer / set by staff), a map link and accuracy, and the PIN;
- **Change location** (with `farmers.edit`): district, mandal and village pickers, "Not in the list…", and a required reason;
- **Location history**: who changed it, when, why, and before → after.

The farmer app has no admin operations.

## 7. Privacy

- Precise location is personal data under the DPDP Act 2023.
- Location is asked only after the explanation, only in the foreground, and only when the farmer taps the button.
- Coordinates are visible only to staff with `farmers.view` in their districts, and are never written to logs.
- The lookup cache holds place names per 110 m cell, without any farmer id.
- iOS: `NSLocationWhenInUseUsageDescription` explains the use.

## 8. Configuration and outstanding dependencies

| Item | Status |
|---|---|
| `GOOGLE_GEOCODING_API_KEY` (GitHub secret, then SAM `GoogleGeocodingApiKey`, then field-service) | **Needed from the owner.** Without it, `/geo/locate` returns `UNKNOWN` and farmers choose from the lists. |
| Mahabubnagar official mandal and village list | **Needed from the owner.** Import with `npm run geo:import`, then set the district to `ACTIVE`. |
| Migration `20261220_farmer_location.sql` | Must be applied before deploying this code. |
| Village and mandal boundary polygons (point-in-polygon) | **Not available yet.** No open, verified boundary data for Mahabubnagar was found. When polygons are obtained, add them to `geo_mandals` / `geo_villages` and check containment before name matching. |
| Village centre coordinates | Optional. Fill `geo_villages.latitude/longitude` (with `coordSource`) to list the nearest villages first. |
| Voice-assisted village entry (saying the village name) | Not built. Farmers pick from lists or write the name. Spoken village names need Telugu village names in the master list. |
| Native-speaker review of the location words and voice | Required before launch. |
| Several older service screens still default to "Gadwal" (machinery, fertilizer and disease help forms) | To be cleaned up module by module. The shared "detect location" helper now uses the server lookup. |
