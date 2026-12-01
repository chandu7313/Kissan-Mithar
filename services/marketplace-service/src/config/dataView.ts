import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DATA_ENVIRONMENT_HEADER, parseDataEnvironment } from '../rbac/catalog.js';

/*
 * Request-scoped data environment (PRODUCTION / DEMO / TEST).
 *
 * Demo and test rows live in the same tables as production rows. Older list and
 * KPI queries were written before that and do not filter by environment, so
 * without a default they would mix synthetic rows into production pages.
 *
 * Every list/count read on a provenance-tracked model therefore defaults to the
 * environment of the current request:
 *   - farmers, anonymous callers, internal service calls, scripts → PRODUCTION
 *   - staff via the HMAC-verified gateway → the view the portal selected
 * A query that names `dataEnvironment` itself (district operations does) or
 * looks records up by `id` is left untouched.
 *
 * Identical copies live in identity-, field-, marketplace- and agricultural-ai-service.
 */

const requestStore = new AsyncLocalStorage<{ req: any }>();

/** Register after the body parsers so every route runs inside the request context. */
export function dataViewContext(req: Request, _res: Response, next: NextFunction): void {
  requestStore.run({ req }, next);
}

export function requestDataEnvironment(): string {
  const req = requestStore.getStore()?.req;
  if (!req) return 'PRODUCTION';
  const isStaff = req.user?.role === 'ADMIN' || req.user?.role === 'EXPERT';
  if (!isStaff || !req.callerService) return 'PRODUCTION';
  return parseDataEnvironment(req.headers?.[DATA_ENVIRONMENT_HEADER]);
}

const READS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy']);

/**
 * Reference data shared by every view: production staff experts can work demo
 * records and the crop catalogue is common. In the PRODUCTION view these are
 * still filtered strictly; in DEMO / TEST views they are not narrowed.
 */
const SHARED_MODELS = new Set(['Crop', 'Expert']);

function namesEnvironment(where: any): boolean {
  if (!where || typeof where !== 'object') return false;
  if ('dataEnvironment' in where) return true;
  for (const key of ['AND', 'OR', 'NOT'] as const) {
    const v = where[key];
    if (Array.isArray(v) ? v.some(namesEnvironment) : namesEnvironment(v)) return true;
  }
  return false;
}

export function applyDataEnvironmentDefault(envModels: Set<string>, model: string | undefined, operation: string, args: any): any {
  if (!model || !envModels.has(model) || !READS.has(operation)) return args;
  const a = args ?? {};
  const where = a.where ?? {};
  if (namesEnvironment(where) || 'id' in where) return args;
  const env = requestDataEnvironment();
  if (env !== 'PRODUCTION' && SHARED_MODELS.has(model)) return args;
  return { ...a, where: { ...where, dataEnvironment: env } };
}
