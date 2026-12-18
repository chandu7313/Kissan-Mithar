import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { h } from '../districtOps/context.js';
import { placeAt } from './geocoder.js';
import { MasterData, matchPlace } from './placeMatch.js';

/**
 * POST /api/geo/locate — the farmer's GPS point → state, district, mandal, village (as far as
 * the official lists allow), with nearby villages to choose from. Nothing about the farmer is stored
 * here; the app saves the confirmed place through /farmers/me/onboarding or /farmers/me/location.
 */
export const locateRouter = Router();

const body = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().nonnegative().optional(),
});

/** Per-caller limit (a farmer needs a handful; this stops a script running up the map bill). */
const WINDOW_MS = 60 * 60 * 1000;
const PER_WINDOW = 30;
const recent = new Map<string, number[]>();
function allow(who: string): boolean {
  const now = Date.now();
  const times = (recent.get(who) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= PER_WINDOW) return false;
  times.push(now);
  recent.set(who, times);
  if (recent.size > 5000) recent.clear();
  return true;
}
export const resetLocateLimitForTests = () => recent.clear();

async function masterData(): Promise<MasterData> {
  const [states, districts, mandals, villages, aliases] = await Promise.all([
    prisma.geoState.findMany(),
    prisma.geoDistrict.findMany(),
    prisma.geoMandal.findMany({ where: { isActive: true } }),
    prisma.geoVillage.findMany({
      where: { isActive: true },
      select: { id: true, name: true, mandalId: true, districtId: true, latitude: true, longitude: true },
    }),
    prisma.geoAlias.findMany({ where: { entityType: { in: ['DISTRICT', 'MANDAL', 'VILLAGE'] } } }),
  ]);
  const aliasesOf = (id: string) => aliases.filter((a: any) => a.entityId === id).map((a: any) => a.alias as string);
  const stateName = (stateId: string) => states.find((s: any) => s.id === stateId)?.name ?? '';
  return {
    stateName: (districtId) => stateName(districts.find((d: any) => d.id === districtId)?.stateId ?? ''),
    districts: districts.map((d: any) => ({
      id: d.id, name: d.name, aliases: aliasesOf(d.id), stateName: stateName(d.stateId),
      operational: ['ACTIVE', 'ACTIVE_PILOT'].includes(d.operationalStatus),
    })),
    mandals: (districtId) => mandals.filter((m: any) => m.districtId === districtId).map((m: any) => ({ id: m.id, name: m.name, districtId: m.districtId, aliases: aliasesOf(m.id) })),
    villages: (districtId) => villages.filter((v: any) => v.districtId === districtId).map((v: any) => ({ ...v, aliases: aliasesOf(v.id) })),
  };
}

locateRouter.post(
  '/locate',
  requireAuth,
  h(async (req, res) => {
    const parsed = body.safeParse(req.body);
    if (!parsed.success) throw new AppError('Send latitude and longitude.', 400, { code: 'LOCATION_INVALID' });
    const who = String(req.user?.farmerId || req.user?.userId || req.ip);
    if (!allow(who)) throw new AppError('Too many location lookups. Please choose your village from the list.', 429, { code: 'LOCATE_LIMIT' });

    const { latitude, longitude, accuracyM } = parsed.data;
    const { place, from } = await placeAt(latitude, longitude);
    const result = place ? matchPlace(place, await masterData(), { latitude, longitude }) : null;
    res.json({
      success: true,
      data: {
        ...(result ?? { status: 'UNKNOWN', state: null, district: null, mandal: null, village: null, pinCode: null, inCoverage: false, nearby: [] }),
        // Weak fix (indoors): the app says so and asks the farmer to check carefully.
        lowAccuracy: accuracyM !== undefined && accuracyM > 500,
        lookup: from,
      },
    });
  })
);
