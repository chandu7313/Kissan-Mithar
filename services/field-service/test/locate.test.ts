/**
 * Farmer location lookup: map names → official geography (no guessing), Google answer parsing,
 * the per-cell cache, and POST /api/geo/locate. The database and Google are in-memory fakes.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/locate.test.ts
 */
import http from 'http';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';

let passed = 0;
let failed = 0;
const assert = (cond: unknown, name: string, detail?: unknown) => {
  if (cond) {
    passed++;
    console.log(`✅ PASS: ${name}`);
  } else {
    failed++;
    console.error(`❌ FAIL: ${name}`, detail ?? '');
  }
};

async function main() {
  const { matchPlace, nameScore, placeSkeleton } = await import('../src/modules/location/placeMatch.js');
  const { googleToPlace, setGeocoderForTests, cellKey } = await import('../src/modules/location/geocoder.js');
  const { createApp } = await import('../src/app.js');
  const { env } = await import('../src/config/env.js');
  const { prisma } = await import('../src/config/db.js');

  // ---- spelling ----
  assert(placeSkeleton('Mahbubnagar') === placeSkeleton('Mahabubnagar'), 'Mahbubnagar = Mahabubnagar');
  assert(nameScore('Bhutpur', 'Bhoothpur') >= 2 && nameScore('Jadcherla Mandal', 'Jadcherla') === 3, 'Bhutpur = Bhoothpur; "Mandal" ignored');
  assert(nameScore('Gadwal', 'Wanaparthy') === 0 && nameScore('Mahabubnagar Urban', 'Mahabubnagar Rural') === 0, 'different places do not match (Urban ≠ Rural)');

  // ---- master data ----
  const master = {
    stateName: () => 'Telangana',
    districts: [
      { id: 'd-mbnr', name: 'Mahabubnagar', stateName: 'Telangana', operational: true },
      { id: 'd-gdwl', name: 'Jogulamba Gadwal', aliases: ['Gadwal'], stateName: 'Telangana', operational: false },
    ],
    mandals: (d: string) => ({
      'd-mbnr': [{ id: 'm-jdc', name: 'Jadcherla', districtId: 'd-mbnr' }, { id: 'm-bhp', name: 'Bhoothpur', districtId: 'd-mbnr' }],
      'd-gdwl': [{ id: 'm-alm', name: 'Alampur', districtId: 'd-gdwl' }],
    } as any)[d] ?? [],
    villages: (d: string) => ({
      'd-mbnr': [
        { id: 'v-gng', name: 'Gangapur', mandalId: 'm-jdc', latitude: 16.77, longitude: 78.14 },
        { id: 'v-kvr', name: 'Kaverammapet', mandalId: 'm-jdc', latitude: 16.74, longitude: 78.12 },
        { id: 'v-gng2', name: 'Gangapur', mandalId: 'm-bhp' },
      ],
      'd-gdwl': [{ id: 'v-kyt', name: 'Kyatur', mandalId: 'm-alm' }],
    } as any)[d] ?? [],
  };
  const P = (p: Partial<Record<'states' | 'districts' | 'subDistricts' | 'localities' | 'postalCodes', string[]>>) =>
    ({ states: ['Telangana'], districts: [], subDistricts: [], localities: [], postalCodes: [], ...p });

  let r = matchPlace(P({ districts: ['Mahbubnagar'], subDistricts: ['Jadcherla'], localities: ['Gangapur'], postalCodes: ['509301'] }), master, { latitude: 16.771, longitude: 78.141 });
  assert(r.status === 'VILLAGE' && r.village?.id === 'v-gng' && r.mandal?.id === 'm-jdc' && r.district?.id === 'd-mbnr' && r.inCoverage && r.pinCode === '509301',
    'village found inside its own mandal (another mandal has a village of the same name)', r);
  assert(r.nearby[0]?.id === 'v-gng' && r.nearby[0].distanceKm !== null, 'nearby villages, nearest first');

  r = matchPlace(P({ districts: ['Mahabubnagar'], localities: ['Gangapur'] }), master);
  assert(r.status === 'DISTRICT' && r.mandal === null && r.village === null, 'same village name in two mandals, mandal unknown → no guess', r);

  r = matchPlace(P({ districts: ['Mahabubnagar'], subDistricts: ['Jadcherla'], localities: ['Some New Colony'] }), master);
  assert(r.status === 'MANDAL' && r.village === null && r.nearby.length === 2, 'village not in list → mandal only, list to choose from', r);

  r = matchPlace(P({ districts: ['Mahabubnagar'], localities: ['Kaverammapet'] }), master);
  assert(r.status === 'VILLAGE' && r.mandal?.id === 'm-jdc', 'unique village name in the district gives its mandal', r);

  r = matchPlace(P({ districts: ['Mahabubnagar'] }), master);
  assert(r.status === 'DISTRICT' && r.mandal === null, 'district only → mandal and village left empty');

  r = matchPlace(P({ districts: ['Wanaparthy'], subDistricts: ['Pebbair'], localities: ['Gangapur'] }), master);
  assert(r.status === 'OUTSIDE' && r.district?.id === null && r.district?.name === 'Wanaparthy' && !r.inCoverage,
    'neighbouring district → outside, kept as Wanaparthy (not moved to Mahabubnagar)', r);

  r = matchPlace(P({ states: ['Karnataka'], districts: ['Raichur'] }), master);
  assert(r.status === 'OUTSIDE' && r.district?.name === 'Raichur', 'another state → outside');

  r = matchPlace(P({ districts: ['Gadwal'], subDistricts: ['Alampur'], localities: ['Kyatur'] }), master);
  assert(r.status === 'VILLAGE' && r.district?.id === 'd-gdwl' && r.inCoverage === false, 'listed but not launched district: found, outside coverage', r);

  r = matchPlace(P({ districts: ['Mahabubnagar'], postalCodes: ['509301', '509302'] }), master);
  assert(r.pinCode === null, 'map gives two PIN codes → no PIN');

  // ---- Google answer ----
  const place = googleToPlace([
    { address_components: [{ long_name: 'NH44', short_name: 'NH44', types: ['route'] }, { long_name: 'Gangapur', short_name: 'Gangapur', types: ['locality', 'political'] },
      { long_name: 'Jadcherla', short_name: 'Jadcherla', types: ['administrative_area_level_3', 'political'] },
      { long_name: 'Mahbubnagar', short_name: 'Mahbubnagar', types: ['administrative_area_level_2', 'political'] },
      { long_name: 'Telangana', short_name: 'TG', types: ['administrative_area_level_1', 'political'] },
      { long_name: '509301', short_name: '509301', types: ['postal_code'] }] },
  ]);
  assert(place.localities.includes('Gangapur') && place.subDistricts[0] === 'Jadcherla' && place.districts.includes('Mahbubnagar')
    && place.states[0] === 'Telangana' && place.postalCodes[0] === '509301' && !place.localities.includes('NH44'), 'Google components read (roads ignored)', place);

  // ---- the route ----
  const t = (rows: any[]) => ({ findMany: async () => rows });
  (prisma as any).geoState = t([{ id: 'st', name: 'Telangana' }]);
  (prisma as any).geoDistrict = t([{ id: 'd-mbnr', name: 'Mahabubnagar', stateId: 'st', operationalStatus: 'ACTIVE' }]);
  (prisma as any).geoMandal = t([{ id: 'm-jdc', name: 'Jadcherla', districtId: 'd-mbnr', isActive: true }]);
  (prisma as any).geoVillage = t([{ id: 'v-gng', name: 'Gangapur', mandalId: 'm-jdc', districtId: 'd-mbnr', latitude: null, longitude: null }]);
  (prisma as any).geoAlias = t([]);
  const cache = new Map<string, any>();
  (prisma as any).geoResolveCache = {
    findUnique: async ({ where }: any) => cache.get(where.cellKey) ?? null,
    upsert: async ({ where, create }: any) => cache.set(where.cellKey, { ...create, createdAt: new Date() }),
  };
  let lookups = 0;
  let mapDown = false;
  setGeocoderForTests({
    name: 'fake',
    reverse: async () => {
      lookups++;
      return mapDown ? null : P({ districts: ['Mahbubnagar'], subDistricts: ['Jadcherla'], localities: ['Gangapur'] });
    },
  });

  const server = http.createServer(createApp());
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  const token = jwt.sign({ userId: 'f-1', farmerId: 'f-1', role: 'FARMER' }, env.JWT_SECRET, { expiresIn: 300 });
  const locate = async (b: unknown, auth = true) => {
    const res = await fetch(`${base}/geo/locate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(b),
    });
    return { status: res.status, json: (await res.json()) as any };
  };
  try {
    let res = await locate({ latitude: 16.7713, longitude: 78.1412 }, false);
    assert(res.status === 401, 'not signed in → 401', res.status);
    res = await locate({ latitude: 'x' });
    assert(res.status === 400, 'bad point → 400');
    res = await locate({ latitude: 16.7713, longitude: 78.1412, accuracyM: 20 });
    assert(res.status === 200 && res.json.data.status === 'VILLAGE' && res.json.data.village.id === 'v-gng' && res.json.data.lookup === 'map'
      && res.json.data.lowAccuracy === false, 'GPS point → village, looked up on the map', res.json);
    res = await locate({ latitude: 16.7714, longitude: 78.1413, accuracyM: 900 });
    assert(res.status === 200 && res.json.data.lookup === 'cache' && lookups === 1 && res.json.data.lowAccuracy === true,
      'a point in the same ~110 m cell → from the cache, no second lookup; weak fix flagged', { lookups, data: res.json.data });
    assert([...cache.keys()][0] === cellKey(16.7713, 78.1412) && !JSON.stringify([...cache.values()]).includes('f-1'), 'cache holds place names only, not who asked');
    mapDown = true;
    res = await locate({ latitude: 17.5, longitude: 78.9 });
    assert(res.status === 200 && res.json.data.status === 'UNKNOWN' && res.json.data.lookup === 'none', 'map unavailable → UNKNOWN (the app shows lists)', res.json);
    for (let i = 0; i < 30; i++) await locate({ latitude: 16.7713, longitude: 78.1412 });
    res = await locate({ latitude: 16.7713, longitude: 78.1412 });
    assert(res.status === 429, 'too many lookups from one farmer → 429', res.status);
  } finally {
    setGeocoderForTests(undefined);
    await new Promise<void>((res) => server.close(() => res()));
  }
  console.log(`\n📊 Location lookup tests: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
