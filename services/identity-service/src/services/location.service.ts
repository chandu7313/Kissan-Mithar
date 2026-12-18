import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { canAccessDistrict, DistrictScope } from '../rbac/catalog.js';

/**
 * The farmer's own location (where they registered / live). Their farms keep their own places
 * (farms.districtId/mandalId/villageId); this is never copied onto them.
 *
 * Places inside Kissan Mithar's geography are stored by id and checked against the official
 * lists (a village must belong to its mandal, the mandal to its district). Places outside it
 * are kept as the names the map gave, never moved to a covered district.
 */

export type LocationSource = 'GPS' | 'MANUAL' | 'STAFF';
export type LocationStatus = 'VILLAGE' | 'MANDAL' | 'DISTRICT' | 'UNLISTED';

export interface LocationInput {
  source: LocationSource;
  latitude?: number | null;
  longitude?: number | null;
  accuracyM?: number | null;
  capturedAt?: string | null;
  districtId?: string | null;
  mandalId?: string | null;
  villageId?: string | null;
  /** Names: for places outside our lists, or a village "not in the list" inside a known mandal. */
  stateName?: string | null;
  districtName?: string | null;
  mandalName?: string | null;
  villageName?: string | null;
  pinCode?: string | null;
}

export interface ChangedBy {
  id: string;
  role: 'FARMER' | 'STAFF';
  reason?: string | null;
  districtScope?: DistrictScope;
}

const ACTIVE = new Set(['ACTIVE', 'ACTIVE_PILOT']);
const PIN = /^[1-9]\d{5}$/;
const clean = (s?: string | null) => {
  const t = (s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  return t.length ? t.slice(0, 120) : null;
};

type FarmerRow = Record<string, any>;

/** What a farmer's location looks like in history and to the app. */
export function locationOf(f: FarmerRow) {
  return {
    status: (f.locationStatus ?? null) as LocationStatus | null,
    source: (f.locationSource ?? null) as LocationSource | null,
    state: f.state ?? null,
    district: f.district ?? null,
    mandal: f.mandal ?? null,
    village: f.village ?? null,
    districtId: f.districtId ?? null,
    mandalId: f.mandalId ?? null,
    villageId: f.villageId ?? null,
    pinCode: f.pinCode ?? null,
    latitude: f.latitude ?? null,
    longitude: f.longitude ?? null,
    accuracyM: f.locationAccuracyM ?? null,
    capturedAt: f.locationCapturedAt ?? null,
    confirmedAt: f.locationConfirmedAt ?? null,
  };
}

/** Checks the place against the official lists and works out every stored column. */
export async function validateLocation(input: LocationInput) {
  const lat = input.latitude ?? null;
  const lng = input.longitude ?? null;
  if ((lat === null) !== (lng === null)) throw new AppError('Send both latitude and longitude, or neither.', 400, { code: 'LOCATION_INVALID' });
  if (lat !== null && (lat < -90 || lat > 90 || lng! < -180 || lng! > 180)) throw new AppError('Coordinates out of range.', 400, { code: 'LOCATION_INVALID' });
  if (input.source === 'GPS' && lat === null) throw new AppError('A GPS location needs coordinates.', 400, { code: 'LOCATION_INVALID' });
  const pinCode = clean(input.pinCode);
  if (pinCode && !PIN.test(pinCode)) throw new AppError('PIN code must be 6 digits.', 400, { code: 'LOCATION_INVALID' });

  let villageId = input.villageId ?? null;
  let mandalId = input.mandalId ?? null;
  let districtId = input.districtId ?? null;
  let village: string | null = null;
  let mandal: string | null = null;

  if (villageId) {
    const v = await prisma.geoVillage.findUnique({ where: { id: villageId } });
    if (!v || v.isActive === false) throw new AppError('Unknown village.', 400, { code: 'LOCATION_UNKNOWN_PLACE' });
    if ((mandalId && mandalId !== v.mandalId) || (districtId && districtId !== v.districtId)) {
      throw new AppError('The village is not in that mandal.', 400, { code: 'LOCATION_MISMATCH' });
    }
    village = v.name;
    mandalId = v.mandalId;
    districtId = v.districtId;
  }
  if (mandalId) {
    const m = await prisma.geoMandal.findUnique({ where: { id: mandalId } });
    if (!m || m.isActive === false) throw new AppError('Unknown mandal.', 400, { code: 'LOCATION_UNKNOWN_PLACE' });
    if (districtId && districtId !== m.districtId) throw new AppError('The mandal is not in that district.', 400, { code: 'LOCATION_MISMATCH' });
    mandal = m.name;
    districtId = m.districtId;
  }

  if (districtId) {
    const d = await prisma.geoDistrict.findUnique({ where: { id: districtId } });
    if (!d) throw new AppError('Unknown district.', 400, { code: 'LOCATION_UNKNOWN_PLACE' });
    const s = await prisma.geoState.findUnique({ where: { id: d.stateId } });
    // A village the farmer named that is not (yet) in the official list of a known mandal.
    if (!village && mandalId) village = clean(input.villageName);
    const status: LocationStatus = villageId ? 'VILLAGE' : mandalId ? 'MANDAL' : 'DISTRICT';
    return {
      columns: {
        state: s?.name ?? clean(input.stateName),
        district: d.name,
        mandal,
        village,
        districtId,
        mandalId,
        villageId,
        locationStatus: status,
      },
      inCoverage: ACTIVE.has(d.operationalStatus),
      pinCode,
      lat,
      lng,
    };
  }

  // Outside our geography: keep the names exactly as found.
  const districtName = clean(input.districtName);
  if (!districtName) throw new AppError('Choose a district.', 400, { code: 'LOCATION_INCOMPLETE' });
  return {
    columns: {
      state: clean(input.stateName),
      district: districtName,
      mandal: clean(input.mandalName),
      village: clean(input.villageName),
      districtId: null,
      mandalId: null,
      villageId: null,
      locationStatus: 'UNLISTED' as LocationStatus,
    },
    inCoverage: false,
    pinCode,
    lat,
    lng,
  };
}

export class LocationService {
  static async get(farmerId: string) {
    const farmer = await prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!farmer) throw new AppError('Farmer profile not found', 404);
    return locationOf(farmer);
  }

  /** Saves the location and records the change. Saving the same place again records nothing new. */
  static async save(farmerId: string, input: LocationInput, by: ChangedBy) {
    const existing = await prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!existing) throw new AppError('Farmer not found', 404);

    const checked = await validateLocation(input);
    if (by.role === 'STAFF') {
      const scope = by.districtScope ?? [];
      const allowed = (id: string | null) => (id ? canAccessDistrict(scope, id) : scope === '*');
      if (!allowed(existing.districtId ?? null) || !allowed(checked.columns.districtId)) {
        throw new AppError('This farmer or district is outside your districts.', 403, { code: 'DISTRICT_SCOPE' });
      }
      if (!clean(by.reason)) throw new AppError('Give a reason for the change.', 400, { code: 'REASON_REQUIRED' });
    }

    const now = new Date();
    const captured = input.capturedAt ? new Date(input.capturedAt) : null;
    const updated = await prisma.farmer.update({
      where: { id: farmerId },
      data: {
        ...checked.columns,
        latitude: checked.lat,
        longitude: checked.lng,
        locationAccuracyM: checked.lat === null ? null : input.accuracyM ?? null,
        locationCapturedAt: checked.lat === null ? null : captured && !isNaN(captured.getTime()) ? captured : now,
        locationSource: by.role === 'STAFF' ? 'STAFF' : input.source,
        locationConfirmedAt: now,
        pinCode: checked.pinCode,
      },
    });

    const before = locationOf(existing);
    const after = locationOf(updated);
    const same = (['districtId', 'mandalId', 'villageId', 'district', 'mandal', 'village', 'latitude', 'longitude'] as const)
      .every((k) => before[k] === after[k]);
    if (!same || !existing.locationConfirmedAt) {
      await prisma.farmerLocationChange.create({
        data: {
          farmerId,
          changedById: by.id,
          changedByRole: by.role,
          reason: clean(by.reason),
          before: { ...before, confirmedAt: undefined },
          after: { ...after, confirmedAt: undefined },
        },
      });
    }
    return { location: after, inCoverage: checked.inCoverage, farmer: updated };
  }

  static async history(farmerId: string, scope: DistrictScope) {
    const farmer = await prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!farmer) throw new AppError('Farmer not found', 404);
    if (farmer.districtId ? !canAccessDistrict(scope, farmer.districtId) : scope !== '*') {
      throw new AppError('This farmer is outside your districts.', 403, { code: 'DISTRICT_SCOPE' });
    }
    const rows = await prisma.farmerLocationChange.findMany({ where: { farmerId }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows;
  }
}
