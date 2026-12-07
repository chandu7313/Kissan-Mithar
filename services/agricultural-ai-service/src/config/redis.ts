import { Redis } from 'ioredis';

/*
 * Optional shared Redis (Upstash in production, a local container in development).
 *
 * Lambda runs many short-lived copies of each service; anything kept in process
 * memory (response caches, rate-limit counters) is per copy and lost on a cold
 * start. Redis gives every copy the same view.
 *
 * Redis is never required: with REDIS_URL unset, or while Redis is unreachable,
 * callers fall back to in-process behaviour. Commands time out quickly so a slow
 * Redis cannot stall a request.
 *
 * Identical copies live in each service that uses Redis (src/config/redis.ts).
 */

let client: Redis | null | undefined;
let reportedDown = false;

export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    client = null;
    return client;
  }
  client = new Redis(url, {
    connectTimeout: 3000,
    commandTimeout: 800,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });
  client.on('error', (err) => {
    if (!reportedDown) {
      reportedDown = true;
      console.warn(`[redis] unavailable, using in-process fallback: ${err.message}`);
    }
  });
  client.on('ready', () => {
    reportedDown = false;
  });
  return client;
}

/** True when a Redis client is configured (it may still be temporarily unreachable). */
export const redisConfigured = (): boolean => getRedis() !== null;

/**
 * The client only when its connection is up. While Redis is connecting or down,
 * callers skip it immediately instead of waiting for a command timeout.
 */
export function readyRedis(): Redis | null {
  const redis = getRedis();
  return redis && redis.status === 'ready' ? redis : null;
}

const memory = new Map<string, { value: string; expiresAt: number }>();
const MAX_MEMORY_KEYS = 500;
const PREFIX = 'km:';

/** Read a cached string; Redis first, then this process's memory. Never throws. */
export async function cacheGet(key: string): Promise<string | null> {
  const redis = readyRedis();
  if (redis) {
    try {
      return await redis.get(PREFIX + key);
    } catch {
      /* fall back to memory */
    }
  }
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt > Date.now()) return hit.value;
  memory.delete(key);
  return null;
}

/** Store a string for ttlSeconds; Redis when reachable, otherwise this process's memory. Never throws. */
export async function cacheSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  const redis = readyRedis();
  if (redis) {
    try {
      await redis.set(PREFIX + key, value, 'EX', Math.max(1, Math.round(ttlSeconds)));
      return;
    } catch {
      /* fall back to memory */
    }
  }
  if (memory.size >= MAX_MEMORY_KEYS) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const raw = await cacheGet(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const cacheSetJson = (key: string, value: unknown, ttlSeconds: number) => cacheSet(key, JSON.stringify(value), ttlSeconds);

// ---------------------------------------------------------------------------
// Atomic counters (rate limits and daily budgets).
// Only this service's copy of redis.ts has these helpers.
// ---------------------------------------------------------------------------
const counters = new Map<string, { value: number; expiresAt: number }>();
const MAX_COUNTERS = 5000;

function pruneCounters(): void {
  const now = Date.now();
  for (const [k, v] of counters) if (v.expiresAt <= now) counters.delete(k);
  while (counters.size >= MAX_COUNTERS) {
    const oldest = counters.keys().next().value;
    if (oldest === undefined) break;
    counters.delete(oldest);
  }
}

/**
 * Atomically adds `amount` to a counter and (re)sets its expiry to `ttlSeconds`. Returns the new total.
 * Uses Redis when reachable (shared by every Lambda copy), otherwise this process's memory. Never throws.
 */
export async function counterAdd(key: string, amount: number, ttlSeconds: number): Promise<number> {
  const redis = readyRedis();
  if (redis) {
    try {
      const results = await redis
        .multi()
        .incrby(PREFIX + key, Math.round(amount))
        .expire(PREFIX + key, Math.max(1, Math.round(ttlSeconds)))
        .exec();
      const total = results?.[0]?.[1];
      if (typeof total === 'number') return total;
    } catch {
      /* fall back to memory */
    }
  }
  const now = Date.now();
  const hit = counters.get(key);
  const base = hit && hit.expiresAt > now ? hit.value : 0;
  if (!hit) pruneCounters();
  const value = base + Math.round(amount);
  counters.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
  return value;
}

/** Current value of a counter (0 when absent). Never throws. */
export async function counterGet(key: string): Promise<number> {
  const redis = readyRedis();
  if (redis) {
    try {
      const raw = await redis.get(PREFIX + key);
      if (raw !== null) return Number(raw) || 0;
    } catch {
      /* fall back to memory */
    }
  }
  const hit = counters.get(key);
  return hit && hit.expiresAt > Date.now() ? hit.value : 0;
}
