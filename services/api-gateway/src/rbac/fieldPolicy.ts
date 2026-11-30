import { FIELD_POLICIES, maskValue } from './catalog.js';

type Policy = (typeof FIELD_POLICIES)[keyof typeof FIELD_POLICIES];

const lower = (keys: string[]) => new Set(keys.map((k) => k.toLowerCase()));
const COMPILED = Object.values(FIELD_POLICIES).map((p: Policy) => ({ ...p, keySet: lower(p.keys) }));

export interface RedactionStats {
  masked: number;
  removed: number;
}

/**
 * Field-level data protection applied to JSON returned to staff principals.
 * Returns a deep copy; the input is not mutated. Policies the principal holds
 * the permission for are skipped entirely.
 */
export function applyFieldPolicies(
  data: unknown,
  permissions: Set<string>,
  stats: RedactionStats = { masked: 0, removed: 0 }
): unknown {
  const active = COMPILED.filter((p) => !permissions.has(p.permission));
  if (!active.length) return data;

  const walk = (value: unknown, depth: number): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (depth > 12) return value;
    if (Array.isArray(value)) return value.map((v) => walk(v, depth + 1));
    if (value instanceof Date) return value;

    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      const k = key.toLowerCase();
      const policy = active.find((p) => p.keySet.has(k));
      if (!policy) {
        out[key] = walk(v, depth + 1);
        continue;
      }
      if (policy.mode === 'remove') {
        stats.removed++;
        continue;
      }
      // mask: only scalar values; objects under a contact key are walked normally
      if (v !== null && typeof v === 'object') {
        out[key] = walk(v, depth + 1);
      } else {
        stats.masked++;
        out[key] = v === null || v === undefined ? v : maskValue(v);
      }
    }
    return out;
  };

  return walk(data, 0);
}
