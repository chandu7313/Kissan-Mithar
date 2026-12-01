import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { applyDataEnvironmentDefault } from './dataView.js';

declare global {
  // eslint-disable-next-line no-var
  var marketplacePrisma: PrismaClient | undefined;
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

/** List/count reads default to the request's data environment — see ./dataView.ts. */
function createClient(): PrismaClient {
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    datasources: { db: { url: getDatabaseUrl() } },
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          return query(applyDataEnvironmentDefault(ENV_MODELS, model, operation, args));
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma = global.marketplacePrisma || createClient();

global.marketplacePrisma = prisma;
