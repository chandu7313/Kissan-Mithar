import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { requestDataEnvironment } from '../middleware/dataView.js';

declare global {
  // eslint-disable-next-line no-var
  var analyticsPrisma: ReturnType<typeof createClient> | undefined;
}

function getDatabaseUrl(): string {
  let url = env.DATABASE_URL;
  if (url.includes('.pooler.supabase.com:5432')) {
    url = url.replace('.pooler.supabase.com:5432', '.pooler.supabase.com:6543');
  }
  if (url.includes(':6543') && !url.includes('pgbouncer=true')) {
    url = `${url}${url.includes('?') ? '&' : '?'}pgbouncer=true`;
  }
  if (!url.includes('pool_timeout=')) {
    url = `${url}${url.includes('?') ? '&' : '?'}pool_timeout=30`;
  }
  if (!url.includes('connect_timeout=')) {
    url = `${url}${url.includes('?') ? '&' : '?'}connect_timeout=15`;
  }
  return url;
}

/** Models that carry the data-provenance `dataEnvironment` column. */
const ENV_MODELS = new Set(
  Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'dataEnvironment')).map((m) => m.name)
);
/** Database table names of those models, for hand-written SQL (Prisma extensions do not see raw queries). */
export const ENV_TABLES = new Set(
  Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'dataEnvironment')).map((m) => m.dbName ?? m.name)
);
const READS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy']);

/** Reference data shared by every view (staff experts, crop catalogue): not narrowed in DEMO / TEST views. */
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

/**
 * KPIs never mix environments. Every read on a provenance-tracked model defaults
 * to the current request's environment (PRODUCTION unless a staff member chose
 * the DEMO / TEST view through the gateway), unless the query names an
 * environment itself (the district dashboards do).
 */
function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    datasources: { db: { url: getDatabaseUrl() } },
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (ENV_MODELS.has(model) && READS.has(operation)) {
            const a: any = args ?? {};
            if (namesEnvironment(a.where)) return query(a);
            const environment = requestDataEnvironment();
            if (environment !== 'PRODUCTION' && SHARED_MODELS.has(model)) return query(a);
            return query({ ...a, where: { ...(a.where ?? {}), dataEnvironment: environment } });
          }
          return query(args);
        },
      },
    },
  });
}

export const prisma = global.analyticsPrisma || createClient();

global.analyticsPrisma = prisma;
