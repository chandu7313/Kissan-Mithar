/**
 * Imports OFFICIAL geography master data and platform reference lists.
 *
 *   npm run geo:import                                  # local DB
 *   npm run geo:import -- --confirm-host=<db-host>      # any non-local DB (explicit)
 *   npm run geo:import -- --dry-run                     # report only
 *
 * Sources (no fabricated records):
 *   shared/geo/jogulamba-gadwal.json  — mandals, villages, codes and aliases
 *   extracted from https://gadwal.telangana.gov.in/mandals-villages/ (2026-11-30)
 *
 * Idempotent: every row has a stable id derived from its official code, and is
 * upserted. Existing rows are updated only in their master-data columns.
 * Nothing is deleted.
 */
import fs from 'fs';
import path from 'path';
const GEO_FILE = path.resolve(__dirname, '../../../shared/geo/jogulamba-gadwal.json');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const confirmHost = [...args].find((a) => a.startsWith('--confirm-host='))?.split('=')[1];

const dbUrl = process.env.DATABASE_URL || '';
const host = (dbUrl.match(/@([^:/?]+)/) || [])[1] || '';
const isLocal = ['localhost', '127.0.0.1'].includes(host);
if (!isLocal && confirmHost !== host) {
  console.error(`⛔ geo:import targets non-local host "${host}". Re-run with --confirm-host=${host} to proceed deliberately.`);
  process.exit(1);
}

export const normalizeGeoName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

interface GeoFile {
  verifiedAt: string;
  sources: Record<string, string>;
  state: { code: string; name: string };
  district: {
    code: string; name: string; headquarters: string; areaSqKm: number;
    publishedRevenueDivisions: number; publishedRevenueMandals: number; publishedGramPanchayats: number; publishedFiguresSource: string;
  };
  revenueDivisions: Array<{ code: string; name: string; source: string }>;
  mandals: Array<{
    code: string; name: string; slug: string; portalListCode: number | null; villageListStatus: string;
    aliases: Array<{ alias: string; source: string }>;
    villages: Array<{ officialCode: string; name: string; portalSerial: number }>;
  }>;
}

/** Configurable master lists. These are form vocabularies, not claims about any district. */
const MASTER_LISTS: Record<string, Array<[string, string, string?]>> = {
  SOIL_TYPE: [
    ['SANDY', 'Sandy'], ['SANDY_LOAM', 'Sandy loam'], ['LOAM', 'Loam'], ['CLAY_LOAM', 'Clay loam'],
    ['RED_SANDY_LOAM', 'Red sandy loam'], ['RED_LOAM', 'Red loam'], ['BLACK_COTTON', 'Black cotton soil'], ['OTHER', 'Other / not known'],
  ],
  IRRIGATION_TYPE: [
    ['RAINFED', 'Rainfed'], ['BOREWELL', 'Borewell'], ['OPEN_WELL', 'Open well'], ['CANAL', 'Canal'], ['TANK', 'Tank'],
    ['LIFT_IRRIGATION', 'Lift irrigation'], ['DRIP', 'Drip'], ['SPRINKLER', 'Sprinkler'],
  ],
  LABOUR_SKILL: [
    ['LAND_PREPARATION', 'Land preparation'], ['SOWING', 'Sowing'], ['TRANSPLANTING', 'Transplanting'], ['WEEDING', 'Weeding'],
    ['COTTON_PICKING', 'Cotton picking'], ['HARVESTING', 'Harvesting'], ['CROP_MAINTENANCE', 'Crop maintenance'],
    ['SPRAYING', 'Spraying'], ['IRRIGATION_SUPPORT', 'Irrigation support'], ['OTHER', 'Other agricultural work'],
  ],
  MACHINERY_CATEGORY: [
    ['Tractor', 'Tractor'], ['Rotavator', 'Rotavator'], ['Cultivator', 'Cultivator'], ['Seed Drill', 'Seed drill'],
    ['Sprayer', 'Sprayer'], ['Drone Sprayer', 'Drone sprayer'], ['Power Tiller', 'Power tiller'], ['Tractor Trailer', 'Tractor trailer'],
    ['Harvester', 'Harvester'], ['Thresher', 'Thresher'], ['Water Pump', 'Water pump'], ['Other', 'Other agricultural equipment'],
  ],
  ADVISORY_CATEGORY: [
    ['CROP_PLANNING', 'Crop planning'], ['SOIL', 'Soil-related query'], ['NUTRIENT_DEFICIENCY', 'Nutrient deficiency'],
    ['FERTILIZER_GUIDANCE', 'Fertilizer guidance'], ['DISEASE_IDENTIFICATION', 'Disease identification'], ['PEST_MANAGEMENT', 'Pest management'],
    ['SPRAYING_ASSISTANCE', 'Spraying assistance'], ['IRRIGATION', 'Irrigation'], ['WEATHER_CONCERN', 'Weather-related crop concern'],
    ['CROP_GROWTH_PROBLEM', 'Crop growth problem'], ['GENERAL', 'General agricultural consultation'],
  ],
  SUPPORT_CATEGORY: [
    ['INQUIRY', 'Farmer inquiry'], ['COMPLAINT', 'Complaint'], ['SERVICE_QUESTION', 'Service-related question'], ['BOOKING_ISSUE', 'Booking issue'],
    ['ADVISORY_FOLLOW_UP', 'Advisory follow-up'], ['ACCOUNT', 'Account-related issue'], ['ESCALATION', 'Escalation'],
  ],
  CONTACT_CHANNEL: [['VOICE_CALL', 'Voice call'], ['WHATSAPP', 'WhatsApp'], ['SMS', 'SMS'], ['APP', 'Mobile app'], ['IN_PERSON', 'In person']],
  DISTRICT_SERVICE: [
    ['FARMER_MANAGEMENT', 'Farmer Management'], ['LABOUR_MANAGEMENT', 'Labour Management'], ['MACHINERY_MANAGEMENT', 'Machinery Management'],
    ['SOIL_MANAGEMENT', 'Soil Management'], ['CROP_MANAGEMENT', 'Crop Management'], ['FERTILIZER_GUIDANCE', 'Fertilizer Guidance'],
    ['AGRICULTURE_ADVISORY', 'Agriculture Advisory'], ['FIELD_VISITS', 'Field Visits'], ['EXPERT_CONSULTATIONS', 'Expert Consultations'],
    ['AGRI_BAZAAR', 'Agri Bazaar'], ['PROCUREMENT', 'Procurement'], ['KM360_AI', 'KM 360 AI'],
  ],
};

/**
 * District crop catalogue. The crop list is the one supplied for the Gadwal
 * launch, attributed to the NABARD district reference; that PDF is a scanned
 * image and could not be machine-verified, so every crop stays
 * PENDING_VERIFICATION. Botanical names are standard nomenclature. Duration,
 * soil suitability and water requirement are left empty until sourced.
 */
const NABARD_REF = 'https://www.nabard.org/auth/writereaddata/tender/TLG_Jogulamba_Gadwal.pdf';
const ALL_STAGES = ['LAND_PREPARATION', 'SOWING', 'GERMINATION', 'VEGETATIVE', 'FLOWERING', 'MATURITY', 'HARVESTED', 'COMPLETED'];
const FRUITING = ['LAND_PREPARATION', 'SOWING', 'GERMINATION', 'VEGETATIVE', 'FLOWERING', 'FRUITING', 'MATURITY', 'HARVESTED', 'COMPLETED'];
const CROPS = [
  { code: 'PADDY', name: 'Paddy', nameTe: 'వరి', category: 'CEREAL', scientificName: 'Oryza sativa', seasons: ['KHARIF', 'RABI'], growthStages: ALL_STAGES },
  { code: 'COTTON', name: 'Cotton', nameTe: 'పత్తి', category: 'FIBRE', scientificName: 'Gossypium spp.', seasons: ['KHARIF'], growthStages: FRUITING },
  { code: 'MAIZE', name: 'Maize', nameTe: 'మొక్కజొన్న', category: 'CEREAL', scientificName: 'Zea mays', seasons: ['KHARIF', 'RABI'], growthStages: ALL_STAGES },
  { code: 'RED_GRAM', name: 'Red Gram', nameTe: 'కంది', category: 'PULSE', scientificName: 'Cajanus cajan', seasons: ['KHARIF'], growthStages: FRUITING },
  { code: 'CHILLIES', name: 'Chillies', nameTe: 'మిరప', category: 'SPICE', scientificName: 'Capsicum annuum', seasons: ['KHARIF'], growthStages: FRUITING },
  { code: 'BENGAL_GRAM', name: 'Bengal Gram', nameTe: 'శనగ', category: 'PULSE', scientificName: 'Cicer arietinum', seasons: ['RABI'], growthStages: FRUITING },
  { code: 'GROUNDNUT', name: 'Groundnut', nameTe: 'వేరుశనగ', category: 'OILSEED', scientificName: 'Arachis hypogaea', seasons: ['KHARIF', 'RABI'], growthStages: FRUITING },
];
const ADVISORY_ALL = MASTER_LISTS.ADVISORY_CATEGORY.map(([v]) => v);

async function main() {
  const geo: GeoFile = JSON.parse(fs.readFileSync(GEO_FILE, 'utf8'));
  const verifiedAt = new Date(`${geo.verifiedAt}T00:00:00+05:30`);
  const villages = geo.mandals.flatMap((m) => m.villages.map((v) => ({ ...v, mandal: m })));
  console.log(`📍 ${geo.district.name}: ${geo.mandals.length} mandals, ${villages.length} villages (verified ${geo.verifiedAt})`);
  if (dryRun) {
    for (const m of geo.mandals) console.log(`  ${m.name.padEnd(24)} ${String(m.villages.length).padStart(3)} villages  [${m.villageListStatus}]`);
    return;
  }

  const { prisma } = await import('../src/config/db.js');
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] || 0) + 1);

  await prisma.$transaction(async (tx: any) => {
    await tx.geoState.upsert({
      where: { id: geo.state.code },
      update: { name: geo.state.name },
      create: { id: geo.state.code, code: geo.state.code, name: geo.state.name },
    });
    const d = geo.district;
    await tx.geoDistrict.upsert({
      where: { id: d.code },
      // Master-data columns only; operationalStatus / launchedAt are business settings and are never overwritten
      update: {
        name: d.name, headquarters: d.headquarters, areaSqKm: d.areaSqKm,
        publishedRevenueDivisions: d.publishedRevenueDivisions, publishedRevenueMandals: d.publishedRevenueMandals,
        publishedGramPanchayats: d.publishedGramPanchayats, sourceType: 'OFFICIAL_MASTER_DATA', sourceReference: d.publishedFiguresSource, verifiedAt,
      },
      create: {
        id: d.code, code: d.code, name: d.name, stateId: geo.state.code, headquarters: d.headquarters, areaSqKm: d.areaSqKm,
        publishedRevenueDivisions: d.publishedRevenueDivisions, publishedRevenueMandals: d.publishedRevenueMandals,
        publishedGramPanchayats: d.publishedGramPanchayats, operationalStatus: 'PLANNED',
        sourceType: 'OFFICIAL_MASTER_DATA', sourceReference: d.publishedFiguresSource, verifiedAt,
      },
    });
    bump('districts');
    for (const rd of geo.revenueDivisions) {
      await tx.geoRevenueDivision.upsert({
        where: { id: rd.code },
        update: { name: rd.name, sourceReference: rd.source },
        create: { id: rd.code, code: rd.code, name: rd.name, districtId: d.code, sourceReference: rd.source },
      });
      bump('revenueDivisions');
    }
    const divisionId = geo.revenueDivisions[0]?.code ?? null;

    for (const m of geo.mandals) {
      const data = {
        name: m.name, slug: m.slug, districtId: d.code, revenueDivisionId: divisionId, portalListCode: m.portalListCode,
        villageListStatus: m.villageListStatus, sourceType: 'OFFICIAL_MASTER_DATA', sourceReference: geo.sources.mandalMaps, verifiedAt,
      };
      await tx.geoMandal.upsert({ where: { id: m.code }, update: data, create: { id: m.code, code: m.code, ...data } });
      bump('mandals');
      for (const a of [{ alias: m.name, source: 'canonical' }, ...m.aliases]) {
        const normalizedAlias = normalizeGeoName(a.alias);
        await tx.geoAlias.upsert({
          where: { entityType_entityId_normalizedAlias: { entityType: 'MANDAL', entityId: m.code, normalizedAlias } },
          update: { alias: a.alias, source: a.source },
          create: { id: `ALIAS-MANDAL-${m.code}-${normalizedAlias}`, entityType: 'MANDAL', entityId: m.code, alias: a.alias, normalizedAlias, source: a.source },
        });
        bump('mandalAliases');
      }
      for (const v of m.villages) {
        const id = `VIL-${v.officialCode}`;
        const vdata = {
          officialCode: v.officialCode, codeScheme: 'DISTRICT_PORTAL_PUBLISHED', name: v.name, mandalId: m.code, districtId: d.code,
          sourceType: 'OFFICIAL_MASTER_DATA', sourceReference: geo.sources.villages, verifiedAt,
        };
        await tx.geoVillage.upsert({ where: { id }, update: vdata, create: { id, ...vdata } });
        bump('villages');
      }
    }

    for (const [listKey, values] of Object.entries(MASTER_LISTS)) {
      let i = 0;
      for (const [value, label, labelTe] of values) {
        await tx.agriMasterValue.upsert({
          where: { listKey_value: { listKey, value } },
          update: { label, labelTe: labelTe ?? null, sortOrder: i },
          create: { id: `MV-${listKey}-${value}`.replace(/\s+/g, '_').toUpperCase(), listKey, value, label, labelTe: labelTe ?? null, sortOrder: i },
        });
        i++;
        bump('masterValues');
      }
    }

    for (const c of CROPS) {
      const data = {
        name: c.name, nameTe: c.nameTe, category: c.category, scientificName: c.scientificName, seasons: c.seasons,
        growthStages: c.growthStages, advisoryCategories: ADVISORY_ALL, knowledgeReferences: [NABARD_REF],
        sourceType: 'IMPORTED_DATA',
        sourceReference: `Gadwal launch crop list attributed to ${NABARD_REF} (scanned PDF, not machine-verified); botanical names: standard nomenclature`,
      };
      // verificationStatus is never downgraded/upgraded here — an expert sets it to VERIFIED
      await tx.crop.upsert({ where: { id: `CROP-${c.code}` }, update: data, create: { id: `CROP-${c.code}`, code: c.code, ...data } });
      bump('crops');
    }
  }, { timeout: Number(process.env.DB_TX_TIMEOUT_MS) || 120_000, maxWait: 20_000 });

  // Alias collision report: one alias must resolve to exactly one mandal within a district
  const collisions = await prisma.$queryRaw<Array<{ normalizedAlias: string; n: bigint }>>`
    SELECT "normalizedAlias", COUNT(DISTINCT "entityId") AS n FROM "geo_aliases"
    WHERE "entityType" = 'MANDAL' GROUP BY "normalizedAlias" HAVING COUNT(DISTINCT "entityId") > 1`;
  console.log('✅ Upserted:', counts);
  if (collisions.length) console.warn('⚠️  Ambiguous mandal aliases:', collisions);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('❌ geo:import failed:', err);
  process.exit(1);
});
