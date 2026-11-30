/**
 * Jogulamba Gadwal — connected SYNTHETIC demo dataset.
 *
 *   npm run db:seed:demo                         # seed (idempotent; local DB)
 *   npm run db:seed:demo -- --assign-local-staff # also assign local dev staff to Gadwal + some demo work
 *   npm run db:seed:demo:cleanup                 # delete ONLY this demo batch
 *
 * Safety
 *  - Refuses NODE_ENV=production.
 *  - Refuses any non-local database unless DEMO_SEED_ALLOW_REMOTE=true AND
 *    --confirm-host=<host> both name it (for a dedicated demo/staging DB only).
 *  - Writes only rows with dataEnvironment='DEMO' and demoBatchId=<batch>;
 *    never updates or deletes anything else. Cleanup deletes only that batch.
 *  - Requires the official geography import (npm run geo:import) — demo
 *    records use real mandal / village references, never invented places.
 *  - Every person / provider / price / soil value / diagnosis is synthetic and
 *    labelled DEMO-*. No real-looking phone numbers; no GPS coordinates; no
 *    doses; no confirmed diagnoses; no laboratory-verified soil results.
 *  - Dates are generated relative to the seed time (Asia/Kolkata).
 */
const BATCH_ID = 'DEMO-GADWAL-V1';
const SEED_VERSION = '1.0.0';
const DISTRICT = 'TG-JGW';
const ENV = 'DEMO';
const SRC = 'SYNTHETIC_DEMO_DATA';

const argv = new Set(process.argv.slice(2));
const cleanup = argv.has('--cleanup');
const assignLocalStaff = argv.has('--assign-local-staff');
const confirmHost = [...argv].find((a) => a.startsWith('--confirm-host='))?.split('=')[1];

const dbUrl = process.env.DATABASE_URL || '';
const host = (dbUrl.match(/@([^:/?]+)/) || [])[1] || '';
const isLocal = ['localhost', '127.0.0.1'].includes(host);
if (process.env.NODE_ENV === 'production') {
  console.error('⛔ Demo seeding is disabled when NODE_ENV=production.');
  process.exit(1);
}
if (!isLocal && !(process.env.DEMO_SEED_ALLOW_REMOTE === 'true' && confirmHost === host)) {
  console.error(`⛔ Refusing to seed demo data into non-local host "${host || '(unset)'}".`);
  console.error('   For a dedicated demo database set DEMO_SEED_ALLOW_REMOTE=true and pass --confirm-host=<host>.');
  process.exit(1);
}
if (assignLocalStaff && !isLocal) {
  console.error('⛔ --assign-local-staff is only allowed against a local database.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Deterministic helpers (structure is reproducible; dates are relative to now)
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261202);
const between = (a: number, b: number) => a + rnd() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
const pickN = <T>(arr: readonly T[], n: number) => [...arr].sort(() => rnd() - 0.5).slice(0, n);
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const pad = (n: number, w = 3) => String(n).padStart(w, '0');
/** Weighted shuffle of statuses so counts are exact but order varies. */
const deck = <T extends string>(spec: Record<T, number>) => Object.entries(spec).flatMap(([k, n]) => Array(n as number).fill(k) as T[]).sort(() => rnd() - 0.5);

const IST_OFFSET = 330 * 60_000;
const nowIst = new Date(Date.now() + IST_OFFSET);
const TODAY = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate())); // IST calendar day
const day = (offset: number) => new Date(TODAY.getTime() + Math.round(offset) * 86_400_000);
const at = (offset: number, hour = 10) => new Date(day(offset).getTime() + hour * 3_600_000 - IST_OFFSET); // IST wall time → UTC
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ageDays = (d: Date) => Math.round((TODAY.getTime() - d.getTime()) / 86_400_000);

const prov = { dataEnvironment: ENV, demoBatchId: BATCH_ID, sourceType: SRC, sourceReference: `seed-gadwal-demo ${SEED_VERSION}` };
const SYN = '[SYNTHETIC DEMO]';

// ---------------------------------------------------------------------------
// Agronomic calendar used ONLY to keep synthetic dates internally consistent.
// These synthetic durations are never written to the crop catalogue.
// ---------------------------------------------------------------------------
type CropCode = 'PADDY' | 'COTTON' | 'MAIZE' | 'RED_GRAM' | 'CHILLIES' | 'BENGAL_GRAM' | 'GROUNDNUT';
const CYCLE_SHAPES: Record<string, { crop: CropCode; season: 'KHARIF' | 'RABI'; sow: [string, string]; days: [number, number]; fruiting: boolean }> = {
  cotton_k: { crop: 'COTTON', season: 'KHARIF', sow: ['06-10', '07-10'], days: [170, 200], fruiting: true },
  paddy_k: { crop: 'PADDY', season: 'KHARIF', sow: ['07-01', '08-05'], days: [120, 140], fruiting: false },
  redgram_k: { crop: 'RED_GRAM', season: 'KHARIF', sow: ['06-20', '07-15'], days: [165, 185], fruiting: true },
  chillies_k: { crop: 'CHILLIES', season: 'KHARIF', sow: ['08-01', '08-31'], days: [180, 210], fruiting: true },
  maize_k: { crop: 'MAIZE', season: 'KHARIF', sow: ['06-20', '07-20'], days: [105, 120], fruiting: false },
  groundnut_k: { crop: 'GROUNDNUT', season: 'KHARIF', sow: ['06-15', '07-10'], days: [105, 120], fruiting: true },
  bengalgram_r: { crop: 'BENGAL_GRAM', season: 'RABI', sow: ['10-15', '11-20'], days: [95, 110], fruiting: true },
  groundnut_r: { crop: 'GROUNDNUT', season: 'RABI', sow: ['11-15', '12-20'], days: [105, 120], fruiting: true },
  maize_r: { crop: 'MAIZE', season: 'RABI', sow: ['11-01', '11-30'], days: [110, 125], fruiting: false },
  paddy_r: { crop: 'PADDY', season: 'RABI', sow: ['12-15', '01-10'], days: [120, 135], fruiting: false },
};

/** Season year that is "current" for a sowing window relative to today. */
function sowingDate(shape: (typeof CYCLE_SHAPES)[string], yearOffset = 0) {
  const y = TODAY.getUTCFullYear() + yearOffset;
  const [a, b] = shape.sow;
  const start = new Date(`${y}-${a}T00:00:00Z`);
  let end = new Date(`${y}-${b}T00:00:00Z`);
  if (end < start) end = new Date(`${y + 1}-${b}T00:00:00Z`);
  return new Date(start.getTime() + rnd() * (end.getTime() - start.getTime()));
}

function stageFor(sow: Date | null, harvest: Date | null, fruiting: boolean) {
  if (!sow || !harvest) return { growthStage: 'LAND_PREPARATION', status: 'PLANNED' };
  const elapsed = (TODAY.getTime() - sow.getTime()) / 86_400_000;
  const total = (harvest.getTime() - sow.getTime()) / 86_400_000;
  if (elapsed < 0) return { growthStage: 'LAND_PREPARATION', status: 'PLANNED' };
  const f = elapsed / total;
  if (f < 0.05) return { growthStage: 'SOWING', status: 'ACTIVE' };
  if (f < 0.12) return { growthStage: 'GERMINATION', status: 'ACTIVE' };
  if (f < 0.45) return { growthStage: 'VEGETATIVE', status: 'ACTIVE' };
  if (f < 0.65) return { growthStage: 'FLOWERING', status: 'ACTIVE' };
  if (f < 0.85) return { growthStage: fruiting ? 'FRUITING' : 'MATURITY', status: 'ACTIVE' };
  if (f < 1) return { growthStage: 'MATURITY', status: 'ACTIVE' };
  if (f < 1.15) return { growthStage: 'HARVESTED', status: 'HARVESTED' };
  return { growthStage: 'COMPLETED', status: 'COMPLETED' };
}

// ---------------------------------------------------------------------------
async function main() {
  const { prisma } = await import('../src/config/db.js');
  const p: any = prisma;

  if (cleanup) return runCleanup(p);

  const district = await p.geoDistrict.findUnique({ where: { id: DISTRICT } });
  if (!district) throw new Error(`District ${DISTRICT} not found. Apply 20261202_district_operations.sql first.`);
  const mandals = await p.geoMandal.findMany({ where: { districtId: DISTRICT }, include: { villages: { orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } });
  const withVillages = mandals.filter((m: any) => m.villages.length);
  if (!withVillages.length) throw new Error('No official villages imported. Run `npm run geo:import` first.');
  const crops = await p.crop.findMany();
  const cropId = (code: CropCode) => {
    const c = crops.find((x: any) => x.code === code);
    if (!c) throw new Error(`Crop ${code} missing — run npm run geo:import.`);
    return c.id;
  };
  const cropName = (code: CropCode) => crops.find((x: any) => x.code === code)?.name ?? code;
  const mandalById = new Map<string, any>(mandals.map((m: any) => [m.id, m]));

  // Uneven distribution across mandals (Yerravalli has no published villages → no records)
  const WEIGHTS: Record<string, number> = {
    'TG-JGW-GADWAL': 9, 'TG-JGW-ITIKYAL': 7, 'TG-JGW-ALAMPUR': 6, 'TG-JGW-MALDAKAL': 6, 'TG-JGW-DHAROOR': 5, 'TG-JGW-IEEZA': 5,
    'TG-JGW-GHATTU': 5, 'TG-JGW-MANOPAD': 4, 'TG-JGW-UNDAVELLI': 4, 'TG-JGW-KTDODDI': 4, 'TG-JGW-RAJOLI': 3, 'TG-JGW-WADDEPALLY': 2,
  };
  const mandalDeck = Object.entries(WEIGHTS)
    .filter(([id]) => mandalById.get(id)?.villages.length)
    .flatMap(([id, n]) => Array(n).fill(id) as string[])
    .sort(() => rnd() - 0.5);

  // Local dev staff (only used with --assign-local-staff)
  const localStaff: Record<string, string | null> = { ops: null, support: null, field: null, expert: null };
  if (assignLocalStaff) {
    const admins = await p.admin.findMany({ where: { isActive: true }, select: { id: true, staffRole: true } });
    const experts = await p.expert.findMany({ where: { isActive: true, dataEnvironment: 'PRODUCTION', staffRole: 'AGRONOMY_EXPERT' }, select: { id: true } });
    localStaff.ops = admins.find((a: any) => a.staffRole === 'OPERATIONS_MANAGER')?.id ?? null;
    localStaff.support = admins.find((a: any) => a.staffRole === 'FARMER_SUPPORT')?.id ?? null;
    localStaff.field = admins.find((a: any) => a.staffRole === 'FIELD_COORDINATOR')?.id ?? null;
    localStaff.expert = experts[0]?.id ?? null;
  }

  // ===========================================================================
  // Build the dataset in memory (dependency order), then insert atomically
  // ===========================================================================
  const D: Record<string, any[]> = {};
  const push = (k: string, row: any) => (D[k] ||= []).push(row);
  const activity: any[] = [];
  const log = (entityType: string, entityId: string, action: string, when: Date, fromStatus: string | null, toStatus: string | null, note?: string, actorRole = 'DEMO_SEED') =>
    activity.push({ id: `${entityId}-LOG-${pad(activity.length + 1, 4)}`, entityType, entityId, districtId: DISTRICT, action, fromStatus, toStatus, note: note ?? null, actorId: null, actorRole, createdAt: when });

  // ---------------------------------------------------------------- providers
  const providerRow = (code: string, providerType: string, displayName: string, mandalId: string, villageId: string, coverage: string[], verificationStatus = pick(['UNVERIFIED', 'UNVERIFIED', 'PENDING'])) => ({
    id: code, code, providerType, displayName, districtId: DISTRICT, mandalId, villageId, coverageVillageIds: coverage,
    verificationStatus, contactStatus: 'CONTACT_DISABLED', status: 'ACTIVE', notes: `${SYN} Not a real provider. Contact, booking and payment actions are disabled.`, ...prov,
  });
  const villagesOf = (mandalId: string) => mandalById.get(mandalId)!.villages as any[];
  const someVillage = (mandalId: string) => pick(villagesOf(mandalId));

  // ---------------------------------------------------------------- experts (8)
  const SPECS = [
    ['Soil Science & Nutrient Management', ['PADDY', 'MAIZE', 'GROUNDNUT']],
    ['Cotton Agronomy', ['COTTON']],
    ['Plant Pathology', ['CHILLIES', 'COTTON', 'PADDY']],
    ['Entomology', ['COTTON', 'RED_GRAM', 'CHILLIES']],
    ['Pulses Agronomy', ['RED_GRAM', 'BENGAL_GRAM']],
    ['Water & Irrigation Management', ['PADDY', 'MAIZE', 'CHILLIES']],
    ['Oilseeds Agronomy', ['GROUNDNUT']],
    ['General Agronomy & Crop Planning', ['PADDY', 'COTTON', 'MAIZE', 'RED_GRAM', 'BENGAL_GRAM', 'GROUNDNUT', 'CHILLIES']],
  ] as const;
  const expertIds: string[] = [];
  SPECS.forEach(([spec, cropsSupported], i) => {
    const code = `DEMO-EXPERT-${pad(i + 1)}`;
    const id = code.toLowerCase();
    expertIds.push(id);
    push('experts', {
      id, name: `Demo Expert ${pad(i + 1)}`, phoneNumber: code, email: null, passwordHash: null, specialization: `${spec} (synthetic profile)`,
      experienceYears: 0, rating: 0, isAvailable: i !== 6, staffRole: 'AGRONOMY_EXPERT', isActive: true, ...prov,
    });
    const supported = pickN(withVillages.map((m: any) => m.id), int(3, 6));
    push('expertProfiles', {
      id: `${code}-PROFILE`, code: `${code}-TG-JGW`, expertId: id, districtId: DISTRICT,
      experienceCategory: 'Synthetic demo profile — no qualification or certification is claimed',
      supportedCrops: cropsSupported.map((c) => cropName(c as CropCode)), supportedMandalIds: supported,
      languages: pickN(['Telugu', 'Kannada', 'Urdu', 'English'], int(1, 3)).sort((a, b) => (a === 'Telugu' ? -1 : b === 'Telugu' ? 1 : 0)),
      consultationTypes: pickN(['VOICE', 'VIDEO', 'CHAT', 'FIELD_VISIT'], int(2, 4)),
      availability: i === 6 ? 'UNAVAILABLE' : pick(['AVAILABLE', 'AVAILABLE', 'LIMITED']), verificationStatus: pick(['UNVERIFIED', 'PENDING']), ...prov,
    });
    const m = pick(withVillages);
    push('providers', providerRow(`DEMO-PROV-EXPERT-${pad(i + 1)}`, 'AGRI_EXPERT', `Demo Expert ${pad(i + 1)}`, m.id, someVillage(m.id).id, []));
    D.providers[D.providers.length - 1].expertId = id;
  });
  const expertFor = (crop: CropCode) => {
    const fits = SPECS.map((s, i) => ((s[1] as readonly string[]).includes(crop) && i !== 6 ? expertIds[i] : null)).filter(Boolean) as string[];
    return pick(fits.length ? fits : expertIds);
  };

  // ---------------------------------------------------------------- farmers (60) & buyers (3)
  const SOILS = ['SANDY_LOAM', 'RED_SANDY_LOAM', 'BLACK_COTTON', 'SANDY', 'RED_LOAM', 'CLAY_LOAM'];
  const IRR = ['BOREWELL', 'BOREWELL', 'RAINFED', 'RAINFED', 'CANAL', 'TANK', 'DRIP', 'LIFT_IRRIGATION', 'OPEN_WELL'];
  const regDeck = deck({ REGISTERED: 50, PENDING: 6, INCOMPLETE: 4 });
  const farmers: any[] = [];
  for (let i = 0; i < 60; i++) {
    const code = `DEMO-FARMER-${pad(i + 1)}`;
    const mandalId = mandalDeck[i % mandalDeck.length];
    const village = someVillage(mandalId);
    const created = at(-Math.round(Math.pow(rnd(), 1.6) * 200) - 1, int(8, 18));
    const reg = regDeck[i];
    const f = {
      id: code.toLowerCase(), farmerCode: code, firebaseUid: `demo:${code}`, phoneNumber: code, name: `Demo Farmer ${pad(i + 1)}`,
      profileType: 'FARMER', village: village.name, district: 'Jogulamba Gadwal', state: 'Telangana',
      districtId: DISTRICT, mandalId, villageId: village.id,
      languageCode: rnd() < 0.75 ? 'te' : rnd() < 0.6 ? 'kn' : 'en',
      preferredChannel: pick(['VOICE_CALL', 'VOICE_CALL', 'WHATSAPP', 'APP', 'IN_PERSON']),
      irrigationType: pick(IRR), registrationStatus: reg, verificationStatus: reg === 'REGISTERED' ? pick(['UNVERIFIED', 'PENDING']) : 'UNVERIFIED',
      assignedSupportStaffId: localStaff.support, landAcres: 0, primaryCrop: null as string | null, createdAt: created, ...prov,
    };
    farmers.push(f);
  }
  for (let i = 0; i < 3; i++) {
    const code = `DEMO-BUYER-${pad(i + 1)}`;
    const m = pick(withVillages);
    const v = someVillage(m.id);
    farmers.push({
      id: code.toLowerCase(), farmerCode: code, firebaseUid: `demo:${code}`, phoneNumber: code, name: `Demo Buyer ${pad(i + 1)}`, profileType: 'BUYER',
      village: v.name, district: 'Jogulamba Gadwal', state: 'Telangana', districtId: DISTRICT, mandalId: m.id, villageId: v.id,
      languageCode: 'en', preferredChannel: 'APP', registrationStatus: 'REGISTERED', verificationStatus: 'UNVERIFIED', landAcres: 0, createdAt: at(-int(40, 150)), ...prov,
    });
  }
  const realFarmers = farmers.filter((f) => f.profileType === 'FARMER');

  // ---------------------------------------------------------------- farms (75)
  const farms: any[] = [];
  const secondFarmOwners = new Set(pickN(realFarmers.map((f) => f.id), 15));
  for (const f of realFarmers) {
    const n = secondFarmOwners.has(f.id) ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const code = `DEMO-FARM-${pad(farms.length + 1)}`;
      const village = k === 0 || rnd() < 0.5 ? mandalById.get(f.mandalId)!.villages.find((v: any) => v.id === f.villageId) : someVillage(f.mandalId);
      const area = round(Math.min(18, Math.max(0.6, Math.exp(between(Math.log(0.8), Math.log(9))))), 1);
      farms.push({
        id: code.toLowerCase(), code, farmerId: f.id, name: `${k === 0 ? 'Main' : 'Second'} plot — ${village.name}`, districtId: DISTRICT, mandalId: f.mandalId, villageId: village.id,
        areaAcres: area, irrigationType: k === 0 ? f.irrigationType : pick(IRR), soilType: pick(SOILS), landTenure: rnd() < 0.8 ? 'OWNED' : pick(['LEASED', 'SHARED']),
        locationNote: `${SYN} Approximate location: ${village.name} village (no GPS recorded)`, status: 'ACTIVE', createdAt: new Date(f.createdAt.getTime() + 3_600_000), ...prov,
      });
    }
  }

  // ---------------------------------------------------------------- crop cycles (75 current + 25 previous rabi = 100)
  const currentMix = deck({ cotton_k: 22, paddy_k: 14, redgram_k: 9, chillies_k: 7, maize_k: 4, maize_r: 4, bengalgram_r: 9, groundnut_r: 4, groundnut_k: 2 });
  const cycles: any[] = [];
  const currentCycleOfFarm = new Map<string, any>();
  const makeCycle = (farm: any, shapeKey: string, yearOffset: number, forcePast = false) => {
    const shape = CYCLE_SHAPES[shapeKey];
    let sow = sowingDate(shape, yearOffset);
    // Rabi windows that start late in the year belong to the season that is current now
    if (!forcePast && shape.season === 'RABI' && sow.getTime() - TODAY.getTime() > 120 * 86_400_000) sow = sowingDate(shape, yearOffset - 1);
    if (!forcePast && shape.season === 'KHARIF' && sow > TODAY) sow = sowingDate(shape, yearOffset - 1);
    const harvest = new Date(sow.getTime() + int(shape.days[0], shape.days[1]) * 86_400_000);
    const st = stageFor(sow, harvest, shape.fruiting);
    const code = `DEMO-CYCLE-${pad(cycles.length + 1)}`;
    const area = round(Math.max(0.5, farm.areaAcres * between(0.55, 1)), 1);
    const c = {
      id: code.toLowerCase(), code, farmId: farm.id, farmerId: farm.farmerId, cropId: cropId(shape.crop), districtId: DISTRICT, season: shape.season,
      year: sow.getUTCMonth() <= 1 && shape.season === 'RABI' ? sow.getUTCFullYear() - 1 : sow.getUTCFullYear(),
      sowingDate: sow, expectedHarvestDate: harvest,
      actualHarvestDate: st.status === 'COMPLETED' || st.status === 'HARVESTED' ? new Date(harvest.getTime() + int(-4, 6) * 86_400_000) : null,
      areaAcres: Math.min(area, farm.areaAcres), irrigationMethod: farm.irrigationType, growthStage: st.growthStage, status: st.status,
      notes: `${SYN} Synthetic crop cycle for demonstration.`, createdAt: new Date(Math.max(farm.createdAt.getTime(), sow.getTime() - 20 * 86_400_000)), ...prov,
      _crop: shape.crop,
    };
    // Actual harvest must stay after sowing and not in the future
    if (c.actualHarvestDate && (c.actualHarvestDate > TODAY || c.actualHarvestDate <= sow)) c.actualHarvestDate = c.actualHarvestDate > TODAY ? TODAY : harvest;
    cycles.push(c);
    return c;
  };
  farms.forEach((farm, i) => currentCycleOfFarm.set(farm.id, makeCycle(farm, currentMix[i], 0)));
  const historyFarms = pickN(farms, 25);
  for (const farm of historyFarms) {
    const c = makeCycle(farm, pick(['bengalgram_r', 'groundnut_r', 'maize_r']), -1, true);
    c.status = 'COMPLETED';
    c.growthStage = 'COMPLETED';
    c.actualHarvestDate = new Date(c.expectedHarvestDate.getTime() + int(-3, 5) * 86_400_000);
  }
  // farmer totals consistent with farms / crops
  for (const f of realFarmers) {
    const own = farms.filter((x) => x.farmerId === f.id);
    f.landAcres = round(own.reduce((s, x) => s + x.areaAcres, 0), 1);
    f.primaryCrop = cropName(currentCycleOfFarm.get(own[0].id)._crop);
  }
  for (const f of farms) f.createdAt = new Date(Math.min(f.createdAt.getTime(), Date.now()));

  // ---------------------------------------------------------------- soil tests (36 farms + 4 follow-ups = 40)
  const soilFarms = pickN(farms, 36);
  const reviewDeck = deck({ PENDING_REVIEW: 14, UNDER_REVIEW: 6, REVIEWED: 17, REJECTED: 3 });
  const soilTests: any[] = [];
  const soilOfFarm = new Map<string, any>();
  const soilRow = (farm: any, testedOffset: number, previousTestId: string | null) => {
    const code = `DEMO-SOIL-${pad(soilTests.length + 1)}`;
    const tested = day(testedOffset);
    const status = previousTestId ? 'PENDING_REVIEW' : reviewDeck[soilTests.length % reviewDeck.length];
    const reviewer = expertFor('PADDY');
    const row = {
      id: code.toLowerCase(), code, sampleId: `${code}-SAMPLE`, farmerId: farm.farmerId, farmId: farm.id, districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId,
      sampledAt: day(testedOffset - int(3, 10)), testedAt: tested,
      testingSource: 'Synthetic demo values — NOT a laboratory result', testingSourceType: 'SYNTHETIC_DEMO', labVerified: false,
      ph: round(between(6.1, 8.7), 1), ecDsM: round(between(0.1, 1.3), 2), organicCarbonPct: round(between(0.2, 0.95), 2),
      nitrogenKgHa: Math.round(between(130, 330)), phosphorusKgHa: round(between(7, 48), 1), potassiumKgHa: Math.round(between(110, 490)),
      sulphurPpm: round(between(4, 26), 1), zincPpm: round(between(0.3, 1.7), 2), ironPpm: round(between(2, 13), 1), boronPpm: round(between(0.15, 1.05), 2),
      manganesePpm: round(between(2, 16), 1), copperPpm: round(between(0.2, 2.1), 2), soilType: farm.soilType, reportUrl: null,
      reviewStatus: status,
      reviewedById: ['REVIEWED', 'REJECTED', 'UNDER_REVIEW'].includes(status) ? reviewer : null,
      reviewedAt: ['REVIEWED', 'REJECTED'].includes(status) ? at(testedOffset + int(1, 6)) : null,
      reviewNotes:
        status === 'REVIEWED' ? `${SYN} Workflow example review. Values are synthetic and must not be used for any prescription.`
          : status === 'REJECTED' ? `${SYN} Rejected in workflow example: sample details incomplete; re-sampling requested.` : null,
      followUpDueDate: status === 'REJECTED' ? day(int(5, 25)) : status === 'REVIEWED' ? day(testedOffset + 365) : null,
      previousTestId, createdAt: at(testedOffset), ...prov,
    };
    if (row.reviewedAt && row.reviewedAt > new Date()) row.reviewedAt = new Date();
    soilTests.push(row);
    return row;
  };
  soilFarms.forEach((farm) => soilOfFarm.set(farm.id, soilRow(farm, -int(15, 240), null)));
  for (const farm of pickN(soilFarms, 4)) {
    const prev = soilOfFarm.get(farm.id);
    if (ageDays(prev.testedAt) < 30) prev.testedAt = day(-int(120, 240));
    soilRow(farm, -int(1, 12), prev.id);
  }

  // ---------------------------------------------------------------- labour teams (20) + capacity (80)
  const SKILL_TO_TASK: Record<string, string> = {
    LAND_PREPARATION: 'PLOUGHING', SOWING: 'SOWING', TRANSPLANTING: 'TRANSPLANTING', WEEDING: 'WEEDING', COTTON_PICKING: 'HARVESTING',
    HARVESTING: 'HARVESTING', CROP_MAINTENANCE: 'PRUNING', SPRAYING: 'SPRAYING', IRRIGATION_SUPPORT: 'IRRIGATION', OTHER: 'OTHER',
  };
  const SKILLS = Object.keys(SKILL_TO_TASK);
  const availDeck = deck({ AVAILABLE: 9, PARTIALLY_AVAILABLE: 5, BOOKED: 4, UNAVAILABLE: 1, TEMPORARILY_INACTIVE: 1 });
  const teams: any[] = [];
  const capacity: any[] = [];
  for (let i = 0; i < 20; i++) {
    const code = `DEMO-LABOUR-${pad(i + 1)}`;
    const mandalId = mandalDeck[(i * 3) % mandalDeck.length];
    const v = someVillage(mandalId);
    const coverage = [v.id, ...pickN(villagesOf(mandalId).filter((x: any) => x.id !== v.id), int(2, 5)).map((x: any) => x.id)];
    const skills = pickN(SKILLS.filter((s) => s !== 'OTHER'), int(2, 4));
    const availability = availDeck[i];
    const workers = int(4, 14);
    const providerId = `DEMO-PROV-LABOUR-${pad(i + 1)}`;
    push('providers', providerRow(providerId, 'LABOUR_TEAM', `Demo Labour Team ${pad(i + 1)}`, mandalId, v.id, coverage));
    teams.push({
      id: code.toLowerCase(), code, name: `Demo Labour Team ${pad(i + 1)}`, village: v.name, district: 'Jogulamba Gadwal', state: 'Telangana',
      workersCount: workers, wageType: 'Daily Wage', dailyWage: null, crops: null, specialization: skills.map((s) => s.toLowerCase().replace(/_/g, ' ')).join(', '),
      experienceYears: 0, leaderName: `Demo Team Leader ${pad(i + 1)}`, leaderPhone: 'DEMO-NO-CONTACT',
      status: availability === 'BOOKED' ? 'BUSY' : ['UNAVAILABLE', 'TEMPORARILY_INACTIVE'].includes(availability) ? 'INACTIVE' : 'AVAILABLE',
      rating: 0, notes: `${SYN} Not a real labour team. Availability is illustrative; contact actions are disabled.`,
      providerId, districtId: DISTRICT, mandalId, villageId: v.id, coverageVillageIds: coverage, skills,
      supportedCrops: pickN(['Cotton', 'Paddy', 'Maize', 'Red Gram', 'Chillies', 'Bengal Gram', 'Groundnut'], int(2, 5)),
      availability, verificationStatus: pick(['UNVERIFIED', 'PENDING']), capacityAcresPerDay: round(workers * between(0.15, 0.35), 1), ...prov,
    });
    for (let k = 0; k < 4; k++) {
      const start = day(k * 7 - 7);
      const avail = availability === 'TEMPORARILY_INACTIVE' ? 'TEMPORARILY_INACTIVE' : k === 0 && availability === 'BOOKED' ? 'BOOKED' : pick(['AVAILABLE', 'AVAILABLE', 'PARTIALLY_AVAILABLE', 'BOOKED']);
      capacity.push({
        id: `${code}-CAP-${k + 1}`.toLowerCase(), code: `${code}-CAP-${k + 1}`, labourGroupId: code.toLowerCase(), districtId: DISTRICT, skill: skills[k % skills.length],
        workersAvailable: avail === 'BOOKED' || avail === 'TEMPORARILY_INACTIVE' ? 0 : avail === 'PARTIALLY_AVAILABLE' ? Math.ceil(workers / 2) : workers,
        periodStart: start, periodEnd: day(k * 7 - 1), availability: avail, notes: `${SYN} Illustrative weekly capacity`, ...prov,
      });
    }
  }

  // ---------------------------------------------------------------- machinery owners (15), listings (25)
  const owners: any[] = [];
  for (let i = 0; i < 15; i++) {
    const m = withVillages[i % withVillages.length];
    const v = someVillage(m.id);
    const id = `DEMO-MACHINERY-OWNER-${pad(i + 1)}`;
    const cov = [v.id, ...pickN(villagesOf(m.id), int(2, 6)).map((x: any) => x.id)];
    owners.push(providerRow(id, 'MACHINERY_OWNER', `Demo Machinery Owner ${pad(i + 1)}`, m.id, v.id, [...new Set(cov)]));
  }
  D.providers.push(...owners);
  const MACHINES: Array<[string, string, string, [number, number], string]> = [
    ['Tractor', 'per Hour', 'Tillage / haulage with operator', [700, 1100], '35–50 HP class'],
    ['Rotavator', 'per Acre', 'Rotavation', [1200, 1800], '5–7 ft working width'],
    ['Cultivator', 'per Acre', 'Primary tillage', [800, 1300], '9–11 tyne'],
    ['Seed Drill', 'per Acre', 'Line sowing', [900, 1400], '9 row'],
    ['Sprayer', 'per Day', 'Spraying (operator only applies label-approved products)', [500, 900], '16 L knapsack / boom'],
    ['Power Tiller', 'per Day', 'Inter-cultivation', [1400, 2200], '12–15 HP class'],
    ['Tractor Trailer', 'per Hour', 'Produce transport', [500, 800], '3–5 tonne trailer'],
    ['Harvester', 'per Acre', 'Combine harvesting (paddy / maize)', [2200, 3200], 'Track type'],
    ['Thresher', 'per Hour', 'Threshing (pulses / maize)', [600, 1000], 'Multi-crop'],
    ['Water Pump', 'per Day', 'Irrigation support', [300, 600], '5 HP diesel'],
  ];
  const machineMix = deck({ Tractor: 6, Rotavator: 3, Cultivator: 2, 'Seed Drill': 2, Sprayer: 3, 'Power Tiller': 2, 'Tractor Trailer': 2, Harvester: 2, Thresher: 2, 'Water Pump': 1 });
  const mStatus = deck({ AVAILABLE: 16, RENTED: 5, MAINTENANCE: 3, INACTIVE: 1 });
  const machinery: any[] = [];
  machineMix.forEach((cat, i) => {
    const [, rateUnit, serviceType, range, spec] = MACHINES.find((m) => m[0] === cat)!;
    const owner = owners[i % owners.length];
    const code = `DEMO-MACHINERY-${pad(i + 1)}`;
    machinery.push({
      id: code.toLowerCase(), code, name: `Demo ${cat} ${pad(i + 1)}`, category: cat, village: mandalById.get(owner.mandalId)!.villages.find((v: any) => v.id === owner.villageId).name,
      district: 'Jogulamba Gadwal', state: 'Telangana', rate: Math.round(between(range[0], range[1]) / 50) * 50, rateUnit,
      horsepower: cat === 'Tractor' ? `${int(35, 50)} HP (demo)` : null, implementsAttached: null, yearModel: null,
      ownerName: owner.displayName, ownerPhone: 'DEMO-NO-CONTACT', operatorIncluded: !['Sprayer', 'Water Pump'].includes(cat), status: mStatus[i], rating: 0,
      notes: `${SYN} Illustrative rate — not a live price. Availability is synthetic, not real.`,
      providerId: owner.id, districtId: DISTRICT, mandalId: owner.mandalId, villageId: owner.villageId, coverageVillageIds: owner.coverageVillageIds,
      model: 'Demo model (synthetic)', specifications: `${spec} — synthetic specification`, capacity: spec, serviceType,
      listingStatus: mStatus[i] === 'INACTIVE' ? 'SUSPENDED' : 'PUBLISHED', ...prov,
    });
  });

  // ---------------------------------------------------------------- input suppliers (3) + catalogue (30)
  const suppliers = [0, 1, 2].map((i) => {
    const m = withVillages[(i * 4) % withVillages.length];
    return providerRow(`DEMO-PROV-SUPPLIER-${pad(i + 1)}`, 'INPUT_SUPPLIER', `Demo Input Supplier ${pad(i + 1)}`, m.id, someVillage(m.id).id, []);
  });
  D.providers.push(...suppliers);
  // Compositions are the standard grade designations of each generic product; price / stock / supplier are illustrative.
  const PRODUCTS: Array<[string, string, string, string, string, string, string]> = [
    ['Urea', 'FERTILIZERS', 'Straight nitrogenous', '46% N', 'Urea 46-0-0', '45', 'kg'],
    ['DAP', 'FERTILIZERS', 'Complex', '18% N, 46% P2O5', 'DAP 18-46-0', '50', 'kg'],
    ['MOP (Muriate of Potash)', 'FERTILIZERS', 'Straight potassic', '60% K2O', 'MOP 0-0-60', '50', 'kg'],
    ['SSP (Single Super Phosphate)', 'FERTILIZERS', 'Straight phosphatic', '16% P2O5, 11% S', 'SSP 16% P2O5', '50', 'kg'],
    ['NPK 10-26-26', 'FERTILIZERS', 'Complex', '10% N, 26% P2O5, 26% K2O', '10-26-26', '50', 'kg'],
    ['NPK 20-20-0-13', 'FERTILIZERS', 'Complex', '20% N, 20% P2O5, 13% S', '20-20-0-13', '50', 'kg'],
    ['NPK 14-35-14', 'FERTILIZERS', 'Complex', '14% N, 35% P2O5, 14% K2O', '14-35-14', '50', 'kg'],
    ['NPK 17-17-17', 'FERTILIZERS', 'Complex', '17% N, 17% P2O5, 17% K2O', '17-17-17', '50', 'kg'],
    ['NPK 28-28-0', 'FERTILIZERS', 'Complex', '28% N, 28% P2O5', '28-28-0', '50', 'kg'],
    ['NPK 19-19-19 (water soluble)', 'FERTILIZERS', 'Water-soluble complex', '19% N, 19% P2O5, 19% K2O', '19-19-19 WSF', '1', 'kg'],
    ['Ammonium Sulphate', 'FERTILIZERS', 'Straight nitrogenous', '20.6% N, 23% S', 'Ammonium sulphate', '50', 'kg'],
    ['Zinc Sulphate Heptahydrate', 'FERTILIZERS', 'Micronutrient', '21% Zn', 'ZnSO4·7H2O 21% Zn', '10', 'kg'],
    ['Zinc Sulphate Monohydrate', 'FERTILIZERS', 'Micronutrient', '33% Zn', 'ZnSO4·H2O 33% Zn', '5', 'kg'],
    ['Ferrous Sulphate', 'FERTILIZERS', 'Micronutrient', '19% Fe', 'FeSO4 19% Fe', '10', 'kg'],
    ['Disodium Octaborate Tetrahydrate', 'FERTILIZERS', 'Micronutrient', '20% B', 'DOT 20% B', '1', 'kg'],
    ['Micronutrient Mixture (grade as per label)', 'FERTILIZERS', 'Micronutrient mixture', 'As per product label', 'Label grade', '5', 'kg'],
    ['Gypsum (agricultural)', 'FERTILIZERS', 'Soil amendment', 'Calcium sulphate', 'Agricultural grade', '50', 'kg'],
    ['Farmyard Manure (FYM)', 'ORGANIC_INPUTS', 'Organic manure', 'Variable — as tested', 'Bulk', '1', 'tonne'],
    ['Vermicompost', 'ORGANIC_INPUTS', 'Organic manure', 'As per product label', 'Bagged', '40', 'kg'],
    ['Neem Cake', 'ORGANIC_INPUTS', 'Organic manure', 'As per product label', 'Bagged', '25', 'kg'],
    ['City Compost', 'ORGANIC_INPUTS', 'Organic manure', 'As per product label', 'Bagged', '50', 'kg'],
    ['Rhizobium (pulses)', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Carrier / liquid', '1', 'L'],
    ['Azospirillum', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Liquid', '1', 'L'],
    ['Azotobacter', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Liquid', '1', 'L'],
    ['Phosphate Solubilising Bacteria (PSB)', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Liquid', '1', 'L'],
    ['Potash Mobilising Bacteria (KMB)', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Liquid', '1', 'L'],
    ['Zinc Solubilising Bacteria', 'CROP_PROTECTION_BIO', 'Biofertilizer', 'As per product label', 'Liquid', '1', 'L'],
    ['Trichoderma viride', 'CROP_PROTECTION_BIO', 'Bio-agent', 'As per product label', 'Powder', '1', 'kg'],
    ['Pseudomonas fluorescens', 'CROP_PROTECTION_BIO', 'Bio-agent', 'As per product label', 'Powder', '1', 'kg'],
    ['Paddy seed (variety as per label)', 'SEEDS', 'Seed', 'Certified seed as per label', 'Label', '25', 'kg'],
  ];
  const products: any[] = PRODUCTS.map(([name, category, type, comp, grade, size, unit], i) => {
    const code = `DEMO-PRD-${pad(i + 1)}`;
    const mrp = Math.round(between(150, 1900) / 10) * 10;
    return {
      id: code.toLowerCase(), sku: code, name: `${name} — demo listing`, brand: 'Generic (demo)', category, technicalName: name, npkRatio: category === 'FERTILIZERS' ? grade : null,
      applicableCrops: [], dosageGuide: null, packagingSize: `${size} ${unit}`, unit, price: Math.round(mrp * between(0.88, 1) / 5) * 5, mrp, discountPercent: 0,
      stockQuantity: int(0, 400), inStock: true, imageUrls: [], usageInstructions: null, isOrganic: category !== 'FERTILIZERS' && category !== 'SEEDS', rating: 0,
      description: `${SYN} Generic ${name}. Composition shown is the standard grade designation; price, stock and supplier are illustrative and not live commercial information. No application dose is given — follow the product label and validated agronomic advice.`,
      productType: type, nutrientComposition: comp, grade, supplierProviderId: suppliers[i % 3].id, stockUnit: 'packs', availableDistrictIds: [DISTRICT],
      productStatus: 'ACTIVE', labelReference: null, ...prov,
    };
  });
  products.forEach((pr) => (pr.inStock = pr.stockQuantity > 0));

  // ---------------------------------------------------------------- advisory cases (40)
  const ADVICE: Record<string, Array<[string, string, string]>> = {
    COTTON: [
      ['PEST_MANAGEMENT', 'Sucking pest activity suspected on cotton', 'Farmer reports curling leaves and sticky residue on the underside of leaves in part of the field.'],
      ['NUTRIENT_DEFICIENCY', 'Reddening of cotton leaves', 'Older leaves turning reddish on part of the field; farmer asks whether this is nutrient-related.'],
      ['PEST_MANAGEMENT', 'Bollworm damage suspected', 'Some bolls show entry holes; farmer requests identification before any spray.'],
    ],
    PADDY: [
      ['WEATHER_CONCERN', 'Harvest timing with unseasonal rain', 'Crop nearing maturity; farmer worried about rain during harvest window.'],
      ['DISEASE_IDENTIFICATION', 'Brown spots on paddy leaves', 'Spots observed on lower leaves in patches; farmer requests identification.'],
    ],
    RED_GRAM: [
      ['PEST_MANAGEMENT', 'Pod damage suspected in red gram', 'Flowers dropping and a few damaged pods seen; farmer asks what to check.'],
      ['CROP_GROWTH_PROBLEM', 'Wilting patches in red gram', 'Plants wilting in patches despite soil moisture.'],
    ],
    CHILLIES: [
      ['DISEASE_IDENTIFICATION', 'Leaf curl in chilli plants', 'Upward leaf curling and stunted new growth on several plants.'],
      ['SPRAYING_ASSISTANCE', 'Help planning a label-compliant spray', 'Farmer wants guidance on sprayer calibration and protective equipment.'],
    ],
    BENGAL_GRAM: [
      ['NUTRIENT_DEFICIENCY', 'Yellowing of lower leaves in bengal gram', 'Lower leaves yellowing a few weeks after sowing.'],
      ['IRRIGATION', 'Whether to give a protective irrigation', 'Dry spell after sowing; farmer asks about irrigation timing.'],
    ],
    MAIZE: [
      ['PEST_MANAGEMENT', 'Whorl damage in maize', 'Ragged leaves and frass in the whorl on some plants.'],
      ['FERTILIZER_GUIDANCE', 'Fertilizer planning for rabi maize', 'Farmer requests fertilizer guidance based on the recent soil report.'],
    ],
    GROUNDNUT: [
      ['SOIL', 'Interpreting the soil report before sowing', 'Farmer wants the soil report explained before the rabi groundnut crop.'],
      ['CROP_PLANNING', 'Seed and spacing planning for groundnut', 'Farmer asks for crop planning support for the coming season.'],
    ],
  };
  const advDeck = deck({ NEW: 6, PENDING: 4, ASSIGNED: 7, UNDER_REVIEW: 7, WAITING_FOR_INFORMATION: 4, RESOLVED: 7, CLOSED: 5 });
  const advFarms = pickN(farms, 40);
  const advisory: any[] = [];
  advFarms.forEach((farm, i) => {
    const code = `DEMO-ADV-${pad(i + 1)}`;
    const cyc = currentCycleOfFarm.get(farm.id);
    const status = advDeck[i];
    let [category, subject, desc] = pick(ADVICE[cyc._crop]);
    if (soilOfFarm.get(farm.id) && rnd() < 0.4) {
      category = pick(['FERTILIZER_GUIDANCE', 'SOIL']);
      subject = category === 'SOIL' ? 'Explain my soil report' : `Fertilizer guidance for ${cropName(cyc._crop).toLowerCase()}`;
      desc = `Farmer asks for guidance using soil report ${soilOfFarm.get(farm.id).code}.`;
    }
    const createdOffset = status === 'NEW' ? -int(0, 3) : status === 'PENDING' ? -int(2, 8) : ['RESOLVED', 'CLOSED'].includes(status) ? -int(20, 75) : -int(4, 30);
    const created = at(createdOffset, int(7, 19));
    const expert = ['ASSIGNED', 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'RESOLVED', 'CLOSED'].includes(status)
      ? localStaff.expert && i % 6 === 0 ? localStaff.expert : expertFor(cyc._crop)
      : null;
    const reviewed = ['RESOLVED', 'CLOSED'].includes(status) || (status === 'UNDER_REVIEW' && rnd() < 0.5);
    const row = {
      id: code.toLowerCase(), code, farmerId: farm.farmerId, farmId: farm.id, cropCycleId: cyc.id, districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId,
      category, subject: `${subject} (${cropName(cyc._crop)})`,
      description: `${SYN} ${desc} Crop stage: ${cyc.growthStage.toLowerCase().replace(/_/g, ' ')}. This is a synthetic observation — not a confirmed diagnosis.`,
      imageUrls: [], priority: pick(['LOW', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'URGENT']), status, assignedExpertId: expert,
      recommendedAction: reviewed ? `${SYN} Workflow example only — field inspection and validated guidance required. No product or dose is recommended in demo data.` : null,
      supportingReference: null,
      expertReview: reviewed ? `${SYN} Expert review placeholder. Observations are synthetic; diagnosis remains unconfirmed.` : null,
      diagnosisStatus: 'UNCONFIRMED',
      followUpDate: ['WAITING_FOR_INFORMATION', 'UNDER_REVIEW', 'RESOLVED'].includes(status) ? day(int(2, 21)) : null,
      resolvedAt: ['RESOLVED', 'CLOSED'].includes(status) ? at(createdOffset + int(4, 15)) : null,
      createdById: null, createdAt: created, ...prov,
    };
    if (row.resolvedAt && row.resolvedAt > new Date()) row.resolvedAt = new Date();
    advisory.push(row);
    log('advisory_case', row.id, 'CREATED', created, null, 'NEW');
    if (expert) log('advisory_case', row.id, 'ASSIGNED', at(createdOffset + 1), 'NEW', 'ASSIGNED', expert);
    if (['UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'RESOLVED', 'CLOSED'].includes(status)) log('advisory_case', row.id, 'STATUS_CHANGED', at(createdOffset + 2), 'ASSIGNED', 'UNDER_REVIEW');
    if (status === 'WAITING_FOR_INFORMATION') log('advisory_case', row.id, 'STATUS_CHANGED', at(createdOffset + 3), 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'Requested clearer photos from farmer (synthetic)');
    if (['RESOLVED', 'CLOSED'].includes(status)) log('advisory_case', row.id, 'STATUS_CHANGED', row.resolvedAt!, 'UNDER_REVIEW', 'RESOLVED');
    if (status === 'CLOSED') log('advisory_case', row.id, 'STATUS_CHANGED', new Date(Math.min(Date.now(), row.resolvedAt!.getTime() + 3 * 86_400_000)), 'RESOLVED', 'CLOSED');
  });

  // ---------------------------------------------------------------- recommendations (24) — never a dose, never auto-picked
  const recoCases = advisory.filter((a) => ['FERTILIZER_GUIDANCE', 'NUTRIENT_DEFICIENCY', 'SOIL', 'PEST_MANAGEMENT', 'DISEASE_IDENTIFICATION'].includes(a.category) && a.assignedExpertId).slice(0, 24);
  const recoDeck = deck({ DRAFT: 7, PENDING_APPROVAL: 8, APPROVED: 6, REJECTED: 3 });
  const recommendations: any[] = recoCases.map((c, i) => {
    const code = `DEMO-RECO-${pad(i + 1)}`;
    const st = recoDeck[i % recoDeck.length];
    const soil = soilOfFarm.get(c.farmId);
    const type = c.category === 'PEST_MANAGEMENT' ? 'PEST' : c.category === 'DISEASE_IDENTIFICATION' ? 'DISEASE' : c.category === 'SOIL' ? 'NUTRIENT' : 'FERTILIZER';
    const cyc = cycles.find((x) => x.id === c.cropCycleId);
    const createdBy = c.assignedExpertId;
    const approver = expertIds.find((e) => e !== createdBy) ?? expertIds[0];
    return {
      id: code.toLowerCase(), code, farmerId: c.farmerId, farmId: c.farmId, cropCycleId: c.cropCycleId, soilTestId: soil?.id ?? null, advisoryCaseId: c.id,
      productId: type === 'FERTILIZER' && i % 3 === 0 ? products[i % 17].id : null, districtId: DISTRICT, recommendationType: type, growthStage: cyc?.growthStage ?? null,
      issue: c.subject,
      recommendationText: `${SYN} Recommendation workflow example. No application dose is stated; any real advice must come from validated agronomic guidance, the soil report and the product label.${type === 'FERTILIZER' && i % 3 === 0 ? ' Linked catalogue item is for reference only and is not recommended because it is listed.' : ''}`,
      doseText: null,
      referenceSource: ['APPROVED', 'PENDING_APPROVAL'].includes(st) ? '[SYNTHETIC] Placeholder — replace with a validated agronomic source before any real use' : null,
      approvalStatus: st, createdById: createdBy, approvedById: st === 'APPROVED' ? approver : null, approvedAt: st === 'APPROVED' ? at(-int(1, 15)) : null,
      rejectionReason: st === 'REJECTED' ? `${SYN} Rejected in workflow example: needs soil test review first.` : null, createdAt: at(-int(2, 25)), ...prov,
    };
  });

  // ---------------------------------------------------------------- field visits (30)
  const visitDeck = deck({ COMPLETED: 10, SCHEDULED: 5, ASSIGNED: 7, IN_PROGRESS: 1, RESCHEDULED: 4, CANCELLED: 3 });
  const visitCases = advisory.filter((a) => a.assignedExpertId);
  const visits: any[] = [];
  for (let i = 0; i < 30; i++) {
    const code = `DEMO-VISIT-${pad(i + 1)}`;
    const status = visitDeck[i];
    const c = i < 20 ? visitCases[i % visitCases.length] : null;
    const farm = c ? farms.find((f) => f.id === c.farmId) : pick(farms);
    const cyc = currentCycleOfFarm.get(farm.id);
    const overdue = status === 'ASSIGNED' && i % 4 === 0;
    const sched =
      status === 'COMPLETED' || status === 'CANCELLED' ? -int(3, 45) : status === 'IN_PROGRESS' ? 0 : overdue ? -int(1, 4) : int(1, 21);
    const awaiting = status === 'COMPLETED' && i % 3 === 0;
    const expert = c?.assignedExpertId ?? (['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED'].includes(status) ? expertFor(cyc._crop) : null);
    const row = {
      id: code.toLowerCase(), code, farmerId: farm.farmerId, farmId: farm.id, districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId,
      assignedStaffId: localStaff.field && i % 3 === 0 ? localStaff.field : null, assignedExpertId: status === 'SCHEDULED' ? null : expert, advisoryCaseId: c?.id ?? null,
      purpose: c ? `Follow-up on ${c.code}: ${c.subject}` : pick(['Pre-season farm assessment', 'Soil sampling visit', 'Crop stage check', 'Onboarding verification visit']),
      scheduledDate: day(sched), actualVisitDate: status === 'COMPLETED' ? day(sched) : null, status,
      observations: status === 'COMPLETED' ? `${SYN} Visit notes placeholder — crop at ${cyc.growthStage.toLowerCase().replace(/_/g, ' ')} stage. Observations are synthetic.` : null,
      cropCondition: status === 'COMPLETED' ? pick(['Fair (synthetic)', 'Good (synthetic)', 'Uneven stand (synthetic)']) : null,
      soilObservations: status === 'COMPLETED' ? `${SYN} No laboratory test performed during visit.` : null,
      farmerRequirements: status === 'COMPLETED' ? pick(['Labour for harvest', 'Machinery for land preparation', 'Clarification on soil report', 'Market linkage for produce']) : null,
      recommendations: status === 'COMPLETED' ? `${SYN} Next steps recorded for workflow demonstration only.` : null,
      imageUrls: [], followUpDate: awaiting || (status === 'COMPLETED' && rnd() < 0.3) ? day(int(3, 20)) : null,
      nextAction: awaiting ? 'Expert follow-up required' : status === 'RESCHEDULED' ? 'Confirm new date with farmer' : null,
      awaitingExpertFollowUp: awaiting, createdAt: at(Math.min(sched, 0) - int(2, 10)), ...prov,
    };
    visits.push(row);
    log('field_visit', row.id, 'SCHEDULED', row.createdAt, null, 'SCHEDULED');
    if (row.assignedExpertId || row.assignedStaffId) log('field_visit', row.id, 'ASSIGNED', new Date(row.createdAt.getTime() + 86_400_000), 'SCHEDULED', 'ASSIGNED');
    if (status === 'RESCHEDULED') log('field_visit', row.id, 'STATUS_CHANGED', at(-1), 'ASSIGNED', 'RESCHEDULED', 'Farmer unavailable on original date (synthetic)');
    if (status === 'COMPLETED') log('field_visit', row.id, 'STATUS_CHANGED', at(sched, 16), 'IN_PROGRESS', 'COMPLETED');
    if (status === 'CANCELLED') log('field_visit', row.id, 'STATUS_CHANGED', at(sched - 1), 'SCHEDULED', 'CANCELLED', 'Visit no longer required (synthetic)');
  }

  // ---------------------------------------------------------------- labour requests (40)
  const TASK_FOR_STAGE = (crop: CropCode, stage: string) =>
    stage === 'LAND_PREPARATION' ? 'PLOUGHING' : stage === 'SOWING' || stage === 'GERMINATION' ? (crop === 'PADDY' ? 'TRANSPLANTING' : 'SOWING')
      : stage === 'VEGETATIVE' ? 'WEEDING' : stage === 'FLOWERING' ? 'SPRAYING' : stage === 'FRUITING' || stage === 'MATURITY' || stage === 'HARVESTED' ? 'HARVESTING' : 'OTHER';
  const labDeck = deck({ SUBMITTED: 8, UNDER_REVIEW: 4, APPROVED: 5, LABOURERS_ASSIGNED: 7, IN_PROGRESS: 5, COMPLETED: 8, CANCELLED: 3 });
  const labourRequests: any[] = [];
  pickN(farms, 40).forEach((farm, i) => {
    const code = `DEMO-LABREQ-${pad(i + 1)}`;
    const cyc = currentCycleOfFarm.get(farm.id);
    const status = labDeck[i];
    const task = TASK_FOR_STAGE(cyc._crop, cyc.growthStage);
    const workers = int(3, 12);
    const days = int(1, 5);
    const start = status === 'COMPLETED' ? -int(8, 50) : status === 'IN_PROGRESS' ? -int(0, days - 1) : status === 'CANCELLED' ? int(-10, 5) : int(2, 18);
    const wage = Math.round(between(350, 550) / 10) * 10;
    const needsTeam = ['LABOURERS_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'].includes(status);
    const fitting = teams.filter((t) => t.workersCount >= workers && t.availability !== 'TEMPORARILY_INACTIVE');
    const team = needsTeam ? (fitting.find((t) => t.mandalId === farm.mandalId) ?? pick(fitting.length ? fitting : teams)) : null;
    const row = {
      id: code.toLowerCase(), requestCode: code, farmerId: farm.farmerId, status, taskType: task,
      taskDescription: `${SYN} ${task.toLowerCase().replace(/_/g, ' ')} for ${cropName(cyc._crop)} on ${farm.code}`,
      cropType: cropName(cyc._crop), landAcres: farm.areaAcres, labourersRequired: team ? Math.min(workers, team.workersCount) : workers,
      preferredStartDate: at(start, 7), preferredEndDate: at(start + days - 1, 18), durationDays: days, dailyWage: wage, totalBudget: wage * workers * days,
      mealsProvided: rnd() < 0.4, transportProvided: rnd() < 0.3, gps: null, notes: `${SYN} Illustrative budget — not a real offer.`,
      urgency: pick(['NORMAL', 'NORMAL', 'LOW', 'URGENT']), submittedAt: at(Math.min(start, 0) - int(2, 12), int(7, 19)),
      farmId: farm.id, assignedGroupId: team?.id ?? null, districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId, ...prov,
    };
    labourRequests.push(row);
    log('labour_request', row.id, 'CREATED', row.submittedAt, null, 'SUBMITTED');
    if (team) log('labour_request', row.id, 'TEAM_ASSIGNED', new Date(row.submittedAt.getTime() + 2 * 86_400_000), 'APPROVED', 'LABOURERS_ASSIGNED', team.code);
  });

  // ---------------------------------------------------------------- machinery bookings (30)
  const CAT_FOR_STAGE = (crop: CropCode, stage: string) =>
    stage === 'LAND_PREPARATION' ? pick(['Rotavator', 'Cultivator', 'Tractor']) : stage === 'SOWING' || stage === 'GERMINATION' ? 'Seed Drill'
      : stage === 'VEGETATIVE' || stage === 'FLOWERING' ? pick(['Sprayer', 'Power Tiller', 'Water Pump'])
        : crop === 'PADDY' || crop === 'MAIZE' ? pick(['Harvester', 'Tractor Trailer']) : pick(['Thresher', 'Tractor Trailer']);
  const UNIT: Record<string, 'HOURS' | 'DAYS' | 'ACRES'> = { 'per Hour': 'HOURS', 'per Day': 'DAYS', 'per Acre': 'ACRES' };
  const bookDeck = deck({ REQUESTED: 6, UNDER_REVIEW: 4, ASSIGNED: 5, CONFIRMED: 4, IN_PROGRESS: 2, COMPLETED: 6, CANCELLED: 2, REJECTED: 1 });
  const bookings: any[] = [];
  pickN(farms, 30).forEach((farm, i) => {
    const code = `DEMO-MBK-${pad(i + 1)}`;
    const cyc = currentCycleOfFarm.get(farm.id);
    const status = bookDeck[i];
    let cat = CAT_FOR_STAGE(cyc._crop, cyc.growthStage);
    const needsMachine = ['ASSIGNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(status);
    let machine = needsMachine ? machinery.find((m) => m.category === cat && m.listingStatus === 'PUBLISHED') : null;
    if (needsMachine && !machine) {
      machine = machinery.find((m) => m.listingStatus === 'PUBLISHED')!;
      cat = machine.category;
    }
    const meta = MACHINES.find((m) => m[0] === cat)!;
    const unit = UNIT[meta[1]];
    const qty = unit === 'ACRES' ? round(farm.areaAcres * between(0.6, 1), 1) : unit === 'HOURS' ? int(2, 10) : int(1, 3);
    const offset = status === 'COMPLETED' ? -int(5, 45) : status === 'IN_PROGRESS' ? 0 : ['CANCELLED', 'REJECTED'].includes(status) ? int(-6, 8) : int(1, 20);
    const row = {
      id: code.toLowerCase(), code, farmerId: farm.farmerId, farmId: farm.id, machineryId: machine?.id ?? null, providerId: machine?.providerId ?? null,
      districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId, serviceRequired: `${meta[2]} for ${cropName(cyc._crop)}`, machineCategory: cat,
      requestedDate: day(offset), durationValue: qty, durationUnit: unit, farmAreaAcres: farm.areaAcres,
      expectedCost: machine ? Math.round(qty * machine.rate) : null, status,
      notes: `${SYN} Illustrative booking — no real machine, owner or payment is involved.`,
      assignedById: needsMachine ? localStaff.field : null, completedAt: status === 'COMPLETED' ? at(offset, 17) : null,
      cancelReason: status === 'CANCELLED' ? 'Farmer postponed work (synthetic)' : status === 'REJECTED' ? 'No matching machine in coverage area (synthetic)' : null,
      createdAt: at(Math.min(offset, 0) - int(2, 10), int(8, 18)), ...prov,
    };
    bookings.push(row);
    log('machinery_booking', row.id, 'CREATED', row.createdAt, null, 'REQUESTED');
    if (machine) log('machinery_booking', row.id, 'MACHINE_ASSIGNED', new Date(row.createdAt.getTime() + 86_400_000), 'UNDER_REVIEW', 'ASSIGNED', machine.code);
  });

  // ---------------------------------------------------------------- procurement: seller requests (20), buyer requests (6)
  const stageDeck = deck({ SUBMITTED: 3, TEAM_REVIEW: 3, BUYER_MATCHING: 3, PRICE_DISCUSSION: 2, FARMER_APPROVAL: 2, CONFIRMED: 2, FULFILMENT: 1, COMPLETED: 3, CANCELLED: 1 });
  const LISTING_STATUS: Record<string, string> = {
    SUBMITTED: 'ACTIVE', TEAM_REVIEW: 'ACTIVE', BUYER_MATCHING: 'ACTIVE', PRICE_DISCUSSION: 'IN_NEGOTIATION', FARMER_APPROVAL: 'IN_NEGOTIATION',
    CONFIRMED: 'IN_NEGOTIATION', FULFILMENT: 'IN_NEGOTIATION', COMPLETED: 'PROCURED', CANCELLED: 'INACTIVE',
  };
  const harvested = cycles.filter((c) => ['HARVESTED', 'COMPLETED', 'ACTIVE'].includes(c.status) && ['MATURITY', 'HARVESTED', 'COMPLETED', 'FRUITING'].includes(c.growthStage));
  const listings: any[] = pickN(harvested, 20).map((c, i) => {
    const code = `DEMO-PROC-${pad(i + 1)}`;
    const farm = farms.find((f) => f.id === c.farmId);
    const v = mandalById.get(farm.mandalId)!.villages.find((x: any) => x.id === farm.villageId);
    const qty = round(c.areaAcres * between(3, 9), 0);
    const stage = stageDeck[i];
    return {
      id: code.toLowerCase(), listingCode: code, sellerId: c.farmerId, productName: cropName(c._crop), variety: null, minQuantity: null, maxQuantity: qty,
      quantityUnit: 'quintal', price: Math.round(between(1800, 9000) / 50) * 50, priceUnit: 'per quintal', locationType: 'MANUAL', locationName: `${v.name}, Jogulamba Gadwal`,
      village: v.name, mandal: mandalById.get(farm.mandalId)!.name, district: 'Jogulamba Gadwal', state: 'Telangana', pincode: null, latitude: null, longitude: null,
      photos: [], status: LISTING_STATUS[stage], notes: `${SYN} Illustrative quantity and expected price — no real procurement commitment.`,
      adminNotes: null, createdAt: at(-int(1, 40)), districtId: DISTRICT, mandalId: farm.mandalId, villageId: farm.villageId,
      qualityGrade: pick(['FAQ (demo)', 'Grade A (demo)', 'Grade B (demo)']), harvestAvailableFrom: c.actualHarvestDate ?? c.expectedHarvestDate, procurementStage: stage, ...prov,
    };
  });
  const buyers = farmers.filter((f) => f.profileType === 'BUYER');
  const BUYER_STATUS = ['SUBMITTED', 'UNDER_REVIEW', 'SOURCING_IN_PROGRESS', 'SUPPLIER_IDENTIFIED', 'SUBMITTED', 'SOURCING_IN_PROGRESS'];
  const buyerRequests: any[] = ['Cotton', 'Paddy', 'Maize', 'Red Gram', 'Groundnut', 'Chillies'].map((commodity, i) => {
    const code = `DEMO-BUYREQ-${pad(i + 1)}`;
    return {
      id: code.toLowerCase(), requestCode: code, buyerId: buyers[i % buyers.length].id, productName: commodity, variety: null,
      requiredQuantity: int(5, 40) * 10, quantityUnit: 'quintal', expectedPrice: Math.round(between(1800, 9000) / 50) * 50, priceUnit: 'per quintal',
      locationType: 'MANUAL', locationName: 'Gadwal (demo delivery point)', village: null, mandal: 'Gadwal', district: 'Jogulamba Gadwal', state: 'Telangana',
      photos: [], status: BUYER_STATUS[i], adminNotes: `${SYN} Illustrative buyer demand — not a real buyer or commitment.`,
      createdAt: at(-int(3, 30)), districtId: DISTRICT, qualityRequirements: 'FAQ / as agreed (demo)', requiredBy: day(int(10, 45)), ...prov,
    };
  });
  const matches: any[] = [];
  buyerRequests.forEach((br) => {
    listings
      .filter((l) => l.productName === br.productName && ['BUYER_MATCHING', 'PRICE_DISCUSSION', 'FARMER_APPROVAL'].includes(l.procurementStage))
      .slice(0, 2)
      .forEach((l) => matches.push({ id: `${br.id}-${l.id}`, requestId: br.id, listingId: l.id, matchedBy: 'DEMO_SEED', status: 'POTENTIAL', internalNotes: `${SYN} Demo match` }));
  });

  // ---------------------------------------------------------------- support tickets (25)
  const tDeck = deck({ OPEN: 4, ASSIGNED: 4, IN_PROGRESS: 4, WAITING_FOR_FARMER: 3, ESCALATED: 2, RESOLVED: 5, CLOSED: 3 });
  const TICKETS: Array<[string, string, string | null]> = [
    ['BOOKING_ISSUE', 'Machinery booking date needs change', 'machinery_booking'],
    ['BOOKING_ISSUE', 'Labour team arrived late', 'labour_request'],
    ['ADVISORY_FOLLOW_UP', 'Waiting for expert reply on advisory case', 'advisory_case'],
    ['SERVICE_QUESTION', 'How does soil testing work?', null],
    ['INQUIRY', 'Which services are available in my village?', null],
    ['ACCOUNT', 'Unable to update preferred language', null],
    ['COMPLAINT', 'Field visit was rescheduled twice', 'field_visit'],
    ['SERVICE_QUESTION', 'How to list produce for procurement?', null],
  ];
  const tickets: any[] = [];
  for (let i = 0; i < 25; i++) {
    const code = `DEMO-TICKET-${pad(i + 1)}`;
    const [category, subject, relType] = pick(TICKETS);
    const rel =
      relType === 'machinery_booking' ? pick(bookings) : relType === 'labour_request' ? pick(labourRequests) : relType === 'advisory_case' ? pick(advisory) : relType === 'field_visit' ? pick(visits) : null;
    const farmer = rel ? farmers.find((f) => f.id === rel.farmerId) : pick(realFarmers);
    const status = tDeck[i];
    const created = at(['OPEN'].includes(status) ? -int(0, 2) : -int(3, 40), int(8, 19));
    const row = {
      id: code.toLowerCase(), code, farmerId: farmer.id, districtId: DISTRICT, mandalId: farmer.mandalId, villageId: farmer.villageId, category,
      subject: `${subject}${rel ? ` (${rel.code ?? rel.requestCode})` : ''}`,
      description: `${SYN} Synthetic support request for demonstration. No message was received from a real person.`,
      priority: status === 'ESCALATED' ? 'HIGH' : pick(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH']), status, channel: farmer.preferredChannel,
      assignedStaffId: status === 'OPEN' ? null : localStaff.support, relatedType: relType, relatedId: rel?.id ?? null,
      resolutionNotes: ['RESOLVED', 'CLOSED'].includes(status) ? `${SYN} Resolved in workflow example.` : null,
      resolvedAt: ['RESOLVED', 'CLOSED'].includes(status) ? new Date(Math.min(Date.now(), created.getTime() + int(1, 6) * 86_400_000)) : null,
      createdAt: created, updatedAt: new Date(Math.min(Date.now(), created.getTime() + int(0, 3) * 86_400_000)), ...prov,
    };
    tickets.push(row);
    log('support_ticket', row.id, 'CREATED', created, null, 'OPEN', null as any);
    if (status !== 'OPEN') log('support_ticket', row.id, 'ASSIGNED', new Date(created.getTime() + 3_600_000), 'OPEN', 'ASSIGNED');
    if (['IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED', 'CLOSED'].includes(status)) {
      activity.push({ id: `${row.id}-LOG-NOTE`, entityType: 'support_ticket', entityId: row.id, districtId: DISTRICT, action: 'NOTE', fromStatus: null, toStatus: null, channel: 'INTERNAL', note: `${SYN} Internal note — contact actions are disabled for demo records.`, actorId: null, actorRole: 'DEMO_SEED', createdAt: new Date(created.getTime() + 7_200_000) });
    }
    if (status !== 'OPEN' && status !== 'ASSIGNED') log('support_ticket', row.id, 'STATUS_CHANGED', row.updatedAt, 'ASSIGNED', status);
  }

  // ---------------------------------------------------------------- notifications (linked to records)
  const notifications: any[] = [];
  const note = (farmerId: string, title: string, body: string, type: string, relatedType: string, relatedId: string, when: Date) =>
    notifications.push({ id: `demo-notif-${pad(notifications.length + 1)}`, farmerId, title, body: `[Demo] ${body}`, type, deepLink: null, isRead: rnd() < 0.45, createdAt: when, relatedType, relatedId, ...prov });
  realFarmers.slice(0, 8).forEach((f) => note(f.id, 'Welcome to Kissan Mithar', 'Your registration was received.', 'SUCCESS', 'farmer', f.id, new Date(f.createdAt.getTime() + 600_000)));
  advisory.filter((a) => a.assignedExpertId).slice(0, 6).forEach((a) => note(a.farmerId, 'Advisory request assigned', `Your request ${a.code} was assigned to an expert.`, 'CONSULTATION', 'advisory_case', a.id, at(-int(0, 10))));
  labourRequests.filter((r) => r.assignedGroupId).slice(0, 5).forEach((r) => note(r.farmerId, 'Labour team assigned', `A labour team was assigned to ${r.requestCode}.`, 'SUCCESS', 'labour_request', r.id, at(-int(0, 10))));
  bookings.filter((b) => b.status === 'CONFIRMED').forEach((b) => note(b.farmerId, 'Machinery booking confirmed', `Booking ${b.code} is confirmed.`, 'SUCCESS', 'machinery_booking', b.id, at(-int(0, 5))));
  visits.filter((v) => ['ASSIGNED', 'SCHEDULED'].includes(v.status) && v.scheduledDate >= TODAY).slice(0, 5).forEach((v) => note(v.farmerId, 'Field visit reminder', `Visit ${v.code} is scheduled for ${iso(v.scheduledDate)}.`, 'INFO', 'field_visit', v.id, at(-1)));
  listings.filter((l) => ['PRICE_DISCUSSION', 'FARMER_APPROVAL'].includes(l.procurementStage)).forEach((l) => note(l.sellerId, 'Procurement update', `Your produce request ${l.listingCode} moved to ${l.procurementStage.replace(/_/g, ' ').toLowerCase()}.`, 'MARKET', 'procurement_listing', l.id, at(-int(0, 6))));
  tickets.filter((t) => ['WAITING_FOR_FARMER', 'RESOLVED'].includes(t.status)).slice(0, 5).forEach((t) => note(t.farmerId, 'Support ticket update', `Ticket ${t.code} was updated.`, 'INFO', 'support_ticket', t.id, t.updatedAt));
  for (const n of notifications) if (n.createdAt > new Date()) n.createdAt = new Date();

  // ---------------------------------------------------------------- finance demo records (orders, items, payments)
  const orders: any[] = [];
  const orderItems: any[] = [];
  const payments: any[] = [];
  const payDeck = deck({ SUCCESS: 6, PENDING: 3, FAILED: 1, REFUNDED: 1, AUTHORIZED: 1 });
  for (let i = 0; i < 12; i++) {
    const f = realFarmers[(i * 5) % realFarmers.length];
    const code = `DEMO-ORD-${pad(i + 1)}`;
    const items = pickN(products.slice(0, 21), int(1, 3)).map((pr, k) => {
      const qty = int(1, 6);
      return { id: `${code}-ITEM-${k + 1}`.toLowerCase(), orderId: code.toLowerCase(), productId: pr.id, productName: pr.name, packaging: pr.packagingSize, quantity: qty, unitPrice: pr.price, totalPrice: qty * pr.price };
    });
    const total = items.reduce((s, it) => s + it.totalPrice, 0);
    const pay = payDeck[i];
    const placed = at(-int(1, 60), int(9, 18));
    orders.push({
      id: code.toLowerCase(), orderNumber: code, farmerId: f.id, totalAmount: total, discountAmount: 0, deliveryFee: 0, finalAmount: total,
      orderStatus: pay === 'SUCCESS' ? pick(['DELIVERED', 'DISPATCHED', 'CONFIRMED']) : pay === 'REFUNDED' || pay === 'FAILED' ? 'CANCELLED' : 'PLACED',
      paymentStatus: pay, paymentMethod: pick(['CASH_ON_DELIVERY', 'UPI']), shippingAddress: { synthetic: true, village: f.village, district: 'Jogulamba Gadwal' },
      notes: `${SYN} Synthetic invoice — not connected to any payment gateway.`, placedAt: placed, districtId: DISTRICT, ...prov,
    });
    orderItems.push(...items);
    payments.push({
      id: `${code}-PAY`.toLowerCase(), orderId: code.toLowerCase(), transactionRef: `DEMO-TXN-${pad(i + 1)}`, amount: total, gateway: orders[i].paymentMethod, status: pay,
      rawResponse: { synthetic: true, note: 'Demo transaction — no payment gateway was called' }, createdAt: new Date(placed.getTime() + 600_000),
    });
  }

  // ---------------------------------------------------------------- strip helper fields
  for (const c of cycles) delete c._crop;

  const plan: Array<[string, string, any[]]> = [
    ['experts', 'expert', D.experts],
    ['providers', 'serviceProvider', D.providers],
    ['expertProfiles', 'expertProfile', D.expertProfiles],
    ['farmers', 'farmer', farmers],
    ['farms', 'farm', farms],
    ['cropCycles', 'cropCycle', cycles],
    ['soilTests', 'soilTest', soilTests],
    ['labourTeams', 'labourGroup', teams],
    ['labourCapacity', 'labourCapacityRecord', capacity],
    ['machineryListings', 'machineryAsset', machinery],
    ['products', 'productCatalog', products],
    ['advisoryCases', 'advisoryCase', advisory],
    ['recommendations', 'agriRecommendation', recommendations],
    ['fieldVisits', 'fieldVisit', visits],
    ['labourRequests', 'labourRequest', labourRequests],
    ['machineryBookings', 'machineryBooking', bookings],
    ['procurementSellerRequests', 'agriProductListing', listings],
    ['procurementBuyerRequests', 'agriProductRequest', buyerRequests],
    ['procurementMatches', 'agriProductRequestMatch', matches],
    ['supportTickets', 'supportTicket', tickets],
    ['notifications', 'notification', notifications],
    ['orders', 'order', orders],
    ['orderItems', 'orderItem', orderItems],
    ['paymentTransactions', 'paymentTransaction', payments],
    ['activityLogs', 'opsActivityLog', activity],
  ];
  // Soil follow-ups reference earlier tests in the same table: insert parents first
  soilTests.sort((a, b) => (a.previousTestId ? 1 : 0) - (b.previousTestId ? 1 : 0));

  const summary: Record<string, { attempted: number; inserted: number; skipped: number }> = {};
  await p.$transaction(
    async (tx: any) => {
      await tx.demoDatasetBatch.upsert({
        where: { id: BATCH_ID },
        update: { status: 'ACTIVE' },
        create: { id: BATCH_ID, label: 'Jogulamba Gadwal connected demo dataset', environment: ENV, seedVersion: SEED_VERSION, districtId: DISTRICT, createdBy: 'seed-gadwal-demo' },
      });
      for (const [label, model, rows] of plan) {
        const res = await tx[model].createMany({ data: rows, skipDuplicates: true });
        summary[label] = { attempted: rows.length, inserted: res.count, skipped: rows.length - res.count };
      }
      if (assignLocalStaff) {
        const staff = await tx.admin.findMany({ where: { isActive: true, NOT: { staffRole: 'SUPER_ADMIN' } }, select: { id: true, staffRole: true } });
        const experts = await tx.expert.findMany({ where: { isActive: true, dataEnvironment: 'PRODUCTION' }, select: { id: true } });
        const rows = [
          ...staff.map((s: any) => ({ id: `DSA-${DISTRICT}-${s.id}`, districtId: DISTRICT, staffId: s.id, accountType: 'ADMIN', assignmentRole: s.staffRole === 'OPERATIONS_MANAGER' ? 'DISTRICT_MANAGER' : 'STAFF', assignedById: 'seed-gadwal-demo' })),
          ...experts.map((e: any) => ({ id: `DSA-${DISTRICT}-${e.id}`, districtId: DISTRICT, staffId: e.id, accountType: 'EXPERT', assignmentRole: 'STAFF', assignedById: 'seed-gadwal-demo' })),
        ];
        const res = await tx.districtStaffAssignment.createMany({ data: rows, skipDuplicates: true });
        summary.localStaffAssignments = { attempted: rows.length, inserted: res.count, skipped: rows.length - res.count };
      }
      await tx.demoDatasetBatch.update({ where: { id: BATCH_ID }, data: { summary: { lastRunAt: new Date().toISOString(), counts: summary } } });
    },
    { timeout: Number(process.env.DB_TX_TIMEOUT_MS) || 180_000, maxWait: 20_000 }
  );

  console.log(`\n🌾 Gadwal demo dataset — batch ${BATCH_ID} (environment ${ENV})`);
  console.log('   ' + 'table'.padEnd(28) + 'inserted'.padStart(9) + 'skipped'.padStart(9));
  for (const [k, v] of Object.entries(summary)) console.log('   ' + k.padEnd(28) + String(v.inserted).padStart(9) + String(v.skipped).padStart(9));
  console.log('\n   All rows: dataEnvironment=DEMO, demoBatchId=' + BATCH_ID + '. Re-running inserts nothing new (stable ids).');
  await p.$disconnect();
}

async function runCleanup(p: any) {
  const where = { demoBatchId: BATCH_ID, dataEnvironment: ENV };
  const batch = await p.demoDatasetBatch.findUnique({ where: { id: BATCH_ID } });
  if (!batch) {
    console.log(`Nothing to clean: batch ${BATCH_ID} not found.`);
    return p.$disconnect();
  }
  const counts: Record<string, number> = {};
  await p.$transaction(
    async (tx: any) => {
      // Activity logs of demo records (they carry no provenance column of their own)
      const ids: string[] = [];
      for (const m of ['advisoryCase', 'fieldVisit', 'supportTicket', 'labourRequest', 'machineryBooking', 'agriRecommendation', 'soilTest', 'farm', 'cropCycle', 'agriProductListing']) {
        ids.push(...(await tx[m].findMany({ where, select: { id: true } })).map((r: any) => r.id));
      }
      counts.activityLogs = (await tx.opsActivityLog.deleteMany({ where: { entityId: { in: ids } } })).count;
      const order = [
        'notification', 'order', 'agriProductRequest', 'agriProductListing', 'machineryBooking', 'labourRequest', 'agriRecommendation', 'fieldVisit',
        'supportTicket', 'advisoryCase', 'soilTest', 'cropCycle', 'farm', 'labourCapacityRecord', 'machineryAsset', 'labourGroup', 'productCatalog',
        'expertProfile', 'expert', 'serviceProvider', 'farmer',
      ];
      for (const m of order) counts[m] = (await tx[m].deleteMany({ where })).count; // orders cascade to items & payments
      await tx.demoDatasetBatch.update({ where: { id: BATCH_ID }, data: { status: 'CLEANED', summary: { cleanedAt: new Date().toISOString(), deleted: counts } } });
    },
    { timeout: Number(process.env.DB_TX_TIMEOUT_MS) || 180_000, maxWait: 20_000 }
  );
  console.log(`🧹 Removed demo batch ${BATCH_ID}:`, counts);
  await p.$disconnect();
}

main().catch((err) => {
  console.error('❌ Demo seed failed (transaction rolled back, nothing written):', err?.message ?? err);
  process.exit(1);
});
