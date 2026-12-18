/**
 * Matching map-service place names to Kissan Mithar's official geography.
 *
 * Rules:
 *  - The official lists decide. A map name only selects an official record when it matches one
 *    record clearly (same spelling, or the same spelling once vowels / aspirates / doubled letters
 *    are ignored, or one letter apart for longer names). Two equally good matches → no pick.
 *  - Each level is matched only inside the one above it (mandal inside the district, village
 *    inside the mandal), so neighbouring districts are never mixed up.
 *  - If only the district is clear, the mandal and village stay empty (never guessed).
 */

export interface MapPlace {
  /** Names the map gave for each kind of area (any order, may be empty). */
  states: string[];
  districts: string[];
  subDistricts: string[];
  localities: string[];
  postalCodes: string[];
}

export interface GeoRecord {
  id: string;
  name: string;
  aliases?: string[];
}

export interface VillageRecord extends GeoRecord {
  mandalId: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface MasterData {
  stateName: (districtId: string) => string | null;
  districts: Array<GeoRecord & { stateName: string; operational: boolean }>;
  mandals: (districtId: string) => Array<GeoRecord & { districtId: string }>;
  villages: (districtId: string) => VillageRecord[];
}

export type LocateStatus = 'VILLAGE' | 'MANDAL' | 'DISTRICT' | 'OUTSIDE' | 'UNKNOWN';

export interface LocateResult {
  status: LocateStatus;
  state: string | null;
  district: { id: string | null; name: string } | null;
  mandal: { id: string; name: string } | null;
  village: { id: string; name: string } | null;
  pinCode: string | null;
  inCoverage: boolean;
  /** Villages to choose from quickly (the matched mandal's, nearest first when known). */
  nearby: Array<{ id: string; name: string; mandalId: string; distanceKm: number | null }>;
}

const NOISE_WORDS = /\b(mandal|mandalam|district|dist|village|tehsil|taluk|division|gram panchayat|gp)\b/gi;

export const normalizePlace = (s: string) =>
  s.replace(NOISE_WORDS, ' ').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Spelling skeleton: aspirate h after a consonant, vowels (after the first letter) and doubled letters dropped. */
export function placeSkeleton(s: string): string {
  const n = normalizePlace(s);
  if (!n) return '';
  const noAspirate = n.replace(/([^aeiou])h/g, '$1');
  const first = noAspirate[0];
  const rest = noAspirate.slice(1).replace(/[aeiou]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** 3 = same spelling, 2 = same skeleton, 1 = one letter apart (names of 6+ letters), 0 = different. */
export function nameScore(mapName: string, official: string): number {
  const a = normalizePlace(mapName);
  const b = normalizePlace(official);
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (placeSkeleton(a) === placeSkeleton(b)) return 2;
  if (a.length >= 6 && b.length >= 6 && oneEditApart(a, b)) return 1;
  return 0;
}

/** The one record that best matches any of the names, or null when none or several tie. */
export function bestMatch<T extends GeoRecord>(names: string[], records: T[]): T | null {
  let best: T[] = [];
  let bestScore = 0;
  for (const record of records) {
    const spellings = [record.name, ...(record.aliases ?? [])];
    const score = Math.max(0, ...names.flatMap((n) => spellings.map((s) => nameScore(n, s))));
    if (score === 0) continue;
    if (score > bestScore) {
      bestScore = score;
      best = [record];
    } else if (score === bestScore && !best.includes(record)) best.push(record);
  }
  return best.length === 1 ? best[0] : null;
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export function matchPlace(place: MapPlace, master: MasterData, point?: { latitude: number; longitude: number }): LocateResult {
  const pins = uniq(place.postalCodes).filter((p) => /^[1-9]\d{5}$/.test(p));
  const pinCode = pins.length === 1 ? pins[0] : null; // only when the map agrees with itself
  const state = uniq(place.states)[0] ?? null;
  const empty: LocateResult = { status: 'UNKNOWN', state, district: null, mandal: null, village: null, pinCode, inCoverage: false, nearby: [] };

  // District: only among our districts of the same state.
  const sameState = master.districts.filter((d) => !state || nameScore(state, d.stateName) >= 2);
  const district = bestMatch(uniq([...place.districts, ...place.subDistricts]), sameState);
  if (!district) {
    const name = uniq(place.districts)[0] ?? null;
    if (!name) return empty;
    return { ...empty, status: 'OUTSIDE', district: { id: null, name } };
  }
  const base: LocateResult = { ...empty, status: 'DISTRICT', district: { id: district.id, name: district.name }, inCoverage: district.operational };

  // Mandal: from the sub-district name first; a town of the same name only if that gave nothing.
  const mandals = master.mandals(district.id);
  const mandal = bestMatch(uniq(place.subDistricts), mandals) ?? bestMatch(uniq(place.localities), mandals);
  const villages = master.villages(district.id);
  const within = mandal ? villages.filter((v) => v.mandalId === mandal.id) : [];

  // Village: by name inside the mandal (or, with no mandal, inside the district if unique).
  const village = mandal ? bestMatch(uniq(place.localities), within) : bestMatch(uniq(place.localities), villages);
  const mandalOfVillage = village && !mandal ? mandals.find((m) => m.id === village.mandalId) ?? null : mandal;

  const choices = (mandalOfVillage ? villages.filter((v) => v.mandalId === mandalOfVillage.id) : [])
    .map((v) => ({
      id: v.id,
      name: v.name,
      mandalId: v.mandalId,
      distanceKm: point && v.latitude != null && v.longitude != null ? Math.round(distanceKm(point.latitude, point.longitude, v.latitude, v.longitude) * 10) / 10 : null,
    }))
    .sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || a.name.localeCompare(b.name))
    .slice(0, 40);

  if (!mandalOfVillage) return base;
  return {
    ...base,
    status: village ? 'VILLAGE' : 'MANDAL',
    mandal: { id: mandalOfVillage.id, name: mandalOfVillage.name },
    village: village ? { id: village.id, name: village.name } : null,
    nearby: choices,
  };
}
