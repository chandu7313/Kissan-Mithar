import { env } from '../../config/env.js';
import { prisma } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import type { MapPlace } from './placeMatch.js';

/** Turns a GPS point into the place names a map service knows. Null when it cannot answer now. */
export interface ReverseGeocoder {
  readonly name: string;
  reverse(latitude: number, longitude: number): Promise<MapPlace | null>;
}

const EMPTY: MapPlace = { states: [], districts: [], subDistricts: [], localities: [], postalCodes: [] };

/** Google Geocoding API (reverse). Only place names are kept; the point is not stored with anyone's id. */
export class GoogleGeocoder implements ReverseGeocoder {
  readonly name = 'google';
  constructor(private readonly apiKey: string, private readonly fetchImpl: typeof fetch = fetch) {}

  async reverse(latitude: number, longitude: number): Promise<MapPlace | null> {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&language=en&key=${encodeURIComponent(this.apiKey)}`;
    try {
      const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      const body: any = await res.json();
      if (body.status === 'ZERO_RESULTS') return EMPTY;
      if (body.status !== 'OK') {
        logger.warn({ status: body.status }, '[Location] Google geocoding refused'); // never log the key or the point
        return null;
      }
      return googleToPlace(body.results ?? []);
    } catch (err: any) {
      logger.warn({ err: err?.message }, '[Location] Google geocoding failed');
      return null;
    }
  }
}

/** Collects the area names from Google's results (all results: the first is often a road). */
export function googleToPlace(results: Array<{ address_components?: Array<{ long_name: string; short_name: string; types: string[] }> }>): MapPlace {
  const place: MapPlace = { states: [], districts: [], subDistricts: [], localities: [], postalCodes: [] };
  for (const result of results.slice(0, 6)) {
    for (const c of result.address_components ?? []) {
      const t = new Set(c.types);
      if (t.has('administrative_area_level_1')) place.states.push(c.long_name);
      else if (t.has('administrative_area_level_2')) place.districts.push(c.long_name);
      else if (t.has('administrative_area_level_3')) place.subDistricts.push(c.long_name);
      else if (t.has('postal_code')) place.postalCodes.push(c.long_name);
      else if (t.has('locality') || t.has('sublocality') || t.has('neighborhood') || t.has('administrative_area_level_4') || [...t].some((x) => x.startsWith('sublocality_level'))) {
        place.localities.push(c.long_name);
      }
    }
  }
  // Google lists some Indian districts as level 3 under a level-2 division: try both as districts.
  place.districts.push(...place.subDistricts);
  return place;
}

let override: ReverseGeocoder | null | undefined;
export function setGeocoderForTests(g: ReverseGeocoder | null | undefined) {
  override = g;
}
export function geocoder(): ReverseGeocoder | null {
  if (override !== undefined) return override;
  return env.GOOGLE_GEOCODING_API_KEY ? new GoogleGeocoder(env.GOOGLE_GEOCODING_API_KEY) : null;
}

/** ~110 m cells: nearby farmers share one lookup. */
export const cellKey = (lat: number, lng: number) => `${lat.toFixed(3)},${lng.toFixed(3)}`;
const CACHE_DAYS = 180;

/** The map's names for a point: from the cache when known, else asked once and kept. */
export async function placeAt(latitude: number, longitude: number): Promise<{ place: MapPlace | null; from: 'cache' | 'map' | 'none' }> {
  const key = cellKey(latitude, longitude);
  try {
    const cached = await prisma.geoResolveCache.findUnique({ where: { cellKey: key } });
    if (cached && Date.now() - new Date(cached.createdAt).getTime() < CACHE_DAYS * 86400_000) {
      return { place: cached.payload as unknown as MapPlace, from: 'cache' };
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, '[Location] cache read failed');
  }
  const g = geocoder();
  if (!g) return { place: null, from: 'none' };
  const place = await g.reverse(latitude, longitude);
  if (!place) return { place: null, from: 'none' };
  try {
    await prisma.geoResolveCache.upsert({
      where: { cellKey: key },
      update: { provider: g.name, payload: place as any, createdAt: new Date() },
      create: { cellKey: key, provider: g.name, payload: place as any },
    });
  } catch (err: any) {
    logger.warn({ err: err?.message }, '[Location] cache write failed');
  }
  return { place, from: 'map' };
}
