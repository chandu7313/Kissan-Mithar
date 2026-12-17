import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { FieldRequest, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requirePermission } from '../../middleware/rbac.js';
import { envOf, h, paging, scopeOf, str } from '../districtOps/context.js';

/**
 * Farm Records (owner: field-service)
 *
 * The farmer app keeps its record book on the phone and sends the whole book here after each change
 * (one latest snapshot per farmer), so it survives a phone change and staff can see it.
 *
 *   GET  /api/farm-records/me                  farmer: their own book
 *   PUT  /api/farm-records/me                  farmer: replace their book
 *   GET  /api/farm-records/summary             staff (farmers.view): totals by district and crop
 *   GET  /api/farm-records/farmers             staff (farmers.view): farmers who have a book
 *   GET  /api/farm-records/farmers/:farmerId   staff (farmers.view): one farmer's book (audited at the gateway)
 *
 * Staff see only farmers in their districts and in the current data view (production or demo).
 */

export const MAX_BODY_BYTES = 1_000_000;
const MAX_FIELDS = 50;
const MAX_RECORDS = 5000;

// --------------------------------------------------------------------------- book schema
// Mirrors kissan_mithar_app/lib/features/farm_records/domain/farm_record_models.dart (toJson).
// Category-like values are short plain words rather than a fixed list, so a newer app with a new
// category still syncs; the portal shows unknown ones as they are.

const id = z.string().trim().min(1).max(64);
const word = z.string().trim().min(1).max(40).regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const money = z.number().finite().min(0).max(1e10);
const count = (max: number) => z.number().int().min(0).max(max);
const text = (max: number) => z.string().trim().max(max);
const isoDate = z
  .string()
  .max(40)
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Not a date');

const seasonSchema = z.object({
  id,
  cropId: word,
  season: word,
  year: z.number().int().min(1990).max(2100),
  startedOn: isoDate,
  active: z.boolean(),
});

const fieldSchema = z.object({
  id,
  number: z.number().int().min(0).max(999),
  acres: z.number().finite().min(0).max(10_000),
  nickname: text(60).optional().nullable(),
  treeCount: count(1_000_000).optional().nullable(),
  plantingYear: z.number().int().min(1900).max(2100).optional().nullable(),
  seasons: z.array(seasonSchema).max(100).default([]),
});

const shareSchema = z.object({
  fieldId: id,
  seasonId: id.optional().nullable(),
  acres: z.number().finite().min(0).max(10_000),
});

/** Unknown keys (such as the phone-only photoPath) are dropped. */
const recordSchema = z.object({
  id,
  kind: z.enum(['expense', 'activity', 'harvest', 'sale', 'problem']),
  date: isoDate,
  fieldId: id.optional().nullable(),
  seasonId: id.optional().nullable(),
  expenseCategory: word.optional().nullable(),
  activityType: word.optional().nullable(),
  problemType: word.optional().nullable(),
  amount: money.optional().nullable(),
  quantity: z.number().finite().min(0).max(1e7).optional().nullable(),
  unit: word.optional().nullable(),
  pricePerUnit: money.optional().nullable(),
  workers: count(10_000).optional().nullable(),
  days: z.number().finite().min(0).max(3650).optional().nullable(),
  wagePerDay: money.optional().nullable(),
  buyerName: text(80).optional().nullable(),
  paymentStatus: word.optional().nullable(),
  receivedAmount: money.optional().nullable(),
  grade: word.optional().nullable(),
  shopName: text(80).optional().nullable(),
  paidAmount: money.optional().nullable(),
  lumpSum: z.boolean().optional(),
  shares: z.array(shareSchema).max(50).optional(),
  note: text(1000).optional().nullable(),
  voiceText: text(2000).optional().nullable(),
});

export const bookSchema = z.object({
  version: z.number().int().min(1).max(100).default(1),
  fields: z.array(fieldSchema).max(MAX_FIELDS).default([]),
  records: z.array(recordSchema).max(MAX_RECORDS).default([]),
});

/** The numbers on the app's Reports screen (FarmTotals), worked out on the phone. */
const summarySchema = z.object({
  investment: money,
  income: money,
  received: money,
  pendingFromBuyers: money,
  owedToShops: money,
  byCategory: z.record(word, money).default({}),
  crops: z
    .array(z.object({ crop: word, acres: z.number().finite().min(0).max(100_000), investment: money, income: money }))
    .max(200)
    .default([]),
});

const putSchema = z.object({
  book: bookSchema,
  summary: summarySchema,
  clientUpdatedAt: isoDate,
});

export type FarmBookBody = z.infer<typeof bookSchema>;

/** Counts kept next to the book for portal lists; worked out here from the book itself. */
export function bookCounts(book: FarmBookBody) {
  let lastRecordAt: Date | null = null;
  for (const r of book.records) {
    const d = new Date(r.date);
    if (!lastRecordAt || d > lastRecordAt) lastRecordAt = d;
  }
  return {
    fieldsCount: book.fields.length,
    recordsCount: book.records.length,
    acres: Math.round(book.fields.reduce((sum, f) => sum + f.acres, 0) * 100) / 100,
    lastRecordAt,
  };
}

// --------------------------------------------------------------------------- helpers

function farmerIdOf(req: FieldRequest): string {
  if (req.user?.role !== 'FARMER') throw new AppError('Farm records belong to a farmer account.', 403);
  const farmerId = req.user.farmerId || req.user.userId;
  if (!farmerId) throw new AppError('Unauthorized: Authentication required', 401);
  return farmerId;
}

/**
 * Whether a book sent by the phone replaces the saved one.
 * - conflict: an empty book (a fresh install) must restore the saved one, never wipe it;
 * - stale: another phone sent a newer book in the meantime, so that one is kept.
 */
export function saveDecision(
  existing: { clientUpdatedAt: Date; fieldsCount: number; recordsCount: number } | null,
  book: { fields: unknown[]; records: unknown[] },
  clientUpdatedAt: Date
): 'save' | 'conflict' | 'stale' {
  if (!existing) return 'save';
  const empty = book.fields.length === 0 && book.records.length === 0;
  if (empty && (existing.fieldsCount > 0 || existing.recordsCount > 0)) return 'conflict';
  if (clientUpdatedAt < existing.clientUpdatedAt) return 'stale';
  return 'save';
}

/** Farmers a staff member may see: the current data view and their districts (fail closed). */
export function staffFarmerWhere(req: FieldRequest): Record<string, unknown> {
  const scope = scopeOf(req);
  return {
    dataEnvironment: envOf(req),
    ...(scope === '*' ? {} : { districtId: { in: scope } }),
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

// --------------------------------------------------------------------------- routes

export const farmRecordsRouter = Router();
farmRecordsRouter.use(requireAuth);

farmRecordsRouter.get(
  '/me',
  h(async (req, res) => {
    const farmerId = farmerIdOf(req);
    const row = await prisma.farmRecordBook.findUnique({
      where: { farmerId },
      select: { book: true, clientUpdatedAt: true, updatedAt: true },
    });
    res.json({ success: true, data: row });
  })
);

farmRecordsRouter.put(
  '/me',
  h(async (req, res) => {
    const farmerId = farmerIdOf(req);
    if (Number(req.headers['content-length'] || 0) > MAX_BODY_BYTES) {
      throw new AppError('Farm record book is too large.', 413);
    }
    const parsed = putSchema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
      throw new AppError('Invalid farm record book.', 400, issues);
    }
    const { book, summary } = parsed.data;
    const clientUpdatedAt = new Date(parsed.data.clientUpdatedAt);

    const farmer = await prisma.farmer.findUnique({ where: { id: farmerId }, select: { id: true } });
    if (!farmer) throw new AppError('Farmer not found.', 404);

    const existing = await prisma.farmRecordBook.findUnique({
      where: { farmerId },
      select: { clientUpdatedAt: true, updatedAt: true, fieldsCount: true, recordsCount: true },
    });

    const decision = saveDecision(existing, book, clientUpdatedAt);
    if (decision === 'conflict') {
      return res.status(409).json({
        success: false,
        code: 'SERVER_HAS_RECORDS',
        message: 'The saved farm record book has records; restore it before saving an empty one.',
      });
    }

    if (decision === 'stale' && existing) {
      return res.json({
        success: true,
        data: { saved: false, stale: true, clientUpdatedAt: existing.clientUpdatedAt, updatedAt: existing.updatedAt },
      });
    }

    const values = {
      book: book as any,
      schemaVersion: book.version,
      clientUpdatedAt,
      ...bookCounts(book),
      investment: round(summary.investment),
      income: round(summary.income),
      received: round(summary.received),
      pendingFromBuyers: round(summary.pendingFromBuyers),
      owedToShops: round(summary.owedToShops),
      crops: summary.crops as any,
      byCategory: summary.byCategory as any,
    };
    const saved = await prisma.farmRecordBook.upsert({
      where: { farmerId },
      create: { farmerId, ...values },
      update: values,
      select: { clientUpdatedAt: true, updatedAt: true },
    });
    res.json({ success: true, data: { saved: true, stale: false, ...saved } });
  })
);

farmRecordsRouter.get(
  '/summary',
  requirePermission('farmers.view'),
  h(async (req, res) => {
    const rows = await prisma.farmRecordBook.findMany({
      where: { farmer: staffFarmerWhere(req) },
      select: {
        fieldsCount: true,
        acres: true,
        recordsCount: true,
        investment: true,
        income: true,
        received: true,
        pendingFromBuyers: true,
        owedToShops: true,
        crops: true,
        byCategory: true,
        updatedAt: true,
        farmer: { select: { district: true } },
      },
      take: 20_000,
    });
    res.json({ success: true, data: summarize(rows) });
  })
);

type SummaryRow = {
  fieldsCount: number;
  acres: number;
  recordsCount: number;
  investment: number;
  income: number;
  received: number;
  pendingFromBuyers: number;
  owedToShops: number;
  crops: unknown;
  byCategory: unknown;
  updatedAt: Date;
  farmer: { district: string | null };
};

/** Totals, and breakdowns by district and crop, for the portal's Farm Records tab. */
export function summarize(rows: SummaryRow[]) {
  const totals = { farmers: 0, fields: 0, acres: 0, records: 0, investment: 0, income: 0, received: 0, pendingFromBuyers: 0, owedToShops: 0 };
  const districts = new Map<string, { district: string; farmers: number; acres: number; records: number; investment: number; income: number }>();
  const crops = new Map<string, { crop: string; farmers: number; acres: number; investment: number; income: number }>();
  const byCategory: Record<string, number> = {};
  let lastSyncAt: Date | null = null;

  for (const r of rows) {
    totals.farmers += 1;
    totals.fields += r.fieldsCount;
    totals.acres += r.acres;
    totals.records += r.recordsCount;
    totals.investment += r.investment;
    totals.income += r.income;
    totals.received += r.received;
    totals.pendingFromBuyers += r.pendingFromBuyers;
    totals.owedToShops += r.owedToShops;
    if (!lastSyncAt || r.updatedAt > lastSyncAt) lastSyncAt = r.updatedAt;

    const name = r.farmer.district?.trim() || 'Not set';
    const d = districts.get(name) ?? { district: name, farmers: 0, acres: 0, records: 0, investment: 0, income: 0 };
    d.farmers += 1;
    d.acres += r.acres;
    d.records += r.recordsCount;
    d.investment += r.investment;
    d.income += r.income;
    districts.set(name, d);

    const seen = new Set<string>();
    for (const c of Array.isArray(r.crops) ? (r.crops as any[]) : []) {
      if (!c || typeof c.crop !== 'string') continue;
      const e = crops.get(c.crop) ?? { crop: c.crop, farmers: 0, acres: 0, investment: 0, income: 0 };
      if (!seen.has(c.crop)) e.farmers += 1;
      seen.add(c.crop);
      e.acres += Number(c.acres) || 0;
      e.investment += Number(c.investment) || 0;
      e.income += Number(c.income) || 0;
      crops.set(c.crop, e);
    }
    if (r.byCategory && typeof r.byCategory === 'object') {
      for (const [k, v] of Object.entries(r.byCategory as Record<string, unknown>)) {
        byCategory[k] = (byCategory[k] ?? 0) + (Number(v) || 0);
      }
    }
  }

  const roundAll = <T extends Record<string, any>>(o: T): T =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])) as T;
  return {
    totals: roundAll(totals),
    byDistrict: [...districts.values()].map(roundAll).sort((a, b) => b.farmers - a.farmers || a.district.localeCompare(b.district)),
    byCrop: [...crops.values()].map(roundAll).sort((a, b) => b.acres - a.acres || a.crop.localeCompare(b.crop)),
    byCategory: roundAll(byCategory),
    lastSyncAt,
  };
}

farmRecordsRouter.get(
  '/farmers',
  requirePermission('farmers.view'),
  h(async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const { page, pageSize, skip, take } = paging(q);
    const search = str(q.q);
    const district = str(q.district);
    const farmer: Record<string, unknown> = {
      ...staffFarmerWhere(req),
      ...(district ? { district: { equals: district, mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { village: { contains: search, mode: 'insensitive' } },
              { phoneNumber: { contains: search } },
            ],
          }
        : {}),
    };
    const where = { farmer };
    const [total, rows] = await Promise.all([
      prisma.farmRecordBook.count({ where }),
      prisma.farmRecordBook.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
        select: {
          farmerId: true,
          fieldsCount: true,
          acres: true,
          recordsCount: true,
          investment: true,
          income: true,
          received: true,
          pendingFromBuyers: true,
          owedToShops: true,
          lastRecordAt: true,
          updatedAt: true,
          farmer: { select: { name: true, phoneNumber: true, village: true, district: true } },
        },
      }),
    ]);
    res.json({ success: true, data: { items: rows, total, page, pageSize } });
  })
);

farmRecordsRouter.get(
  '/farmers/:farmerId',
  requirePermission('farmers.view'),
  h(async (req, res) => {
    const farmer = await prisma.farmer.findFirst({
      where: { id: req.params.farmerId, ...staffFarmerWhere(req) },
      select: { id: true, name: true, village: true, district: true },
    });
    // Farmers outside the caller's districts or data view are reported as not found.
    if (!farmer) throw new AppError('Farmer not found.', 404);
    const book = await prisma.farmRecordBook.findUnique({ where: { farmerId: farmer.id } });
    res.json({ success: true, data: { farmer, book } });
  })
);
