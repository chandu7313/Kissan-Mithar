import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env.js';

declare global {
  // eslint-disable-next-line no-var
  var notificationPrisma: PrismaClient | undefined;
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
const READS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy']);

/**
 * Notification stats, audiences and broadcasts are production-only: demo / test
 * rows never count towards them unless a query names an environment itself.
 */
function createClient(): PrismaClient {
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    datasources: { db: { url: getDatabaseUrl() } },
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (model && ENV_MODELS.has(model) && READS.has(operation)) {
            const a: any = args ?? {};
            const where = a.where ?? {};
            if (!('dataEnvironment' in where) && !('id' in where)) return query({ ...a, where: { ...where, dataEnvironment: 'PRODUCTION' } });
          }
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma = global.notificationPrisma || createClient();

global.notificationPrisma = prisma;
