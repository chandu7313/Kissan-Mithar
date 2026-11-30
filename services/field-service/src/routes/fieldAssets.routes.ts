import { NextFunction, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { AuthenticatedRequest } from '../types/index.js';

/**
 * Field operations asset registries (owner: field-service)
 *   /api/machinery      — rentable machinery fleet
 *   /api/labour-groups  — registered labour teams
 *
 * Permissions: field_services.view | create | edit | delete
 * (also enforced at the API gateway route policy).
 */

type Handler = (req: AuthenticatedRequest, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: AuthenticatedRequest, res: Response, next: NextFunction) => fn(req, res).catch(next);

const phone = z
  .string()
  .trim()
  .min(10, 'Phone number is required')
  .max(16)
  .refine((v) => /^(\+?91)?[6-9]\d{9}$/.test(v.replace(/[\s-]/g, '')), 'Enter a valid Indian mobile number');

const normalizePhone = (v: string) => {
  const d = v.replace(/\D/g, '');
  return `+91${d.slice(-10)}`;
};

const text = (max = 160) => z.string().trim().max(max);

const listQuery = (req: AuthenticatedRequest) => {
  const q = req.query as Record<string, string | undefined>;
  return {
    status: q.status && q.status !== 'ALL' ? q.status : undefined,
    district: q.district && q.district !== 'ALL' ? q.district : undefined,
    category: q.category && q.category !== 'ALL' ? q.category : undefined,
    search: q.search?.trim() || undefined,
  };
};

async function nextCode(prefix: 'MC' | 'LG', count: () => Promise<number>) {
  const year = new Date().getFullYear();
  const n = (await count()) + 1;
  return `${prefix}-${year}-${String(n).padStart(3, '0')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// Machinery
// ---------------------------------------------------------------------------

export const MACHINERY_STATUSES = ['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE'] as const;
export const MACHINERY_CATEGORIES = ['Tractor', 'Harvester', 'Rotavator', 'Sprayer', 'Drone Sprayer', 'Seed Drill', 'Power Tiller', 'Other'] as const;

const machineryBody = z.object({
  name: text(120).min(2, 'Name is required'),
  category: z.enum(MACHINERY_CATEGORIES),
  imageUrl: z.string().url().max(500).optional().nullable(),
  village: text(120).optional().nullable(),
  district: text(120).min(2, 'District is required'),
  state: text(80).optional(),
  rate: z.number().nonnegative().max(1_000_000),
  rateUnit: z.enum(['per Hour', 'per Day', 'per Acre']),
  horsepower: text(40).optional().nullable(),
  implementsAttached: text(300).optional().nullable(),
  yearModel: text(10).optional().nullable(),
  ownerName: text(120).min(2, 'Owner name is required'),
  ownerPhone: phone,
  operatorIncluded: z.boolean().optional(),
  status: z.enum(MACHINERY_STATUSES).optional(),
  rating: z.number().min(0).max(5).optional(),
  notes: text(1000).optional().nullable(),
});

export const machineryRouter = Router();
machineryRouter.use(requireAuth);

machineryRouter.get(
  '/',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const f = listQuery(req);
    const where: any = {
      ...(f.status ? { status: f.status } : {}),
      ...(f.district ? { district: f.district } : {}),
      ...(f.category ? { category: f.category } : {}),
      ...(f.search
        ? {
            OR: [
              { name: { contains: f.search, mode: 'insensitive' } },
              { ownerName: { contains: f.search, mode: 'insensitive' } },
              { code: { contains: f.search, mode: 'insensitive' } },
              { village: { contains: f.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, byStatus, byCategory, districts] = await Promise.all([
      prisma.machineryAsset.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 }),
      prisma.machineryAsset.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.machineryAsset.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.machineryAsset.findMany({ distinct: ['district'], select: { district: true }, orderBy: { district: 'asc' } }),
    ]);
    res.json({
      success: true,
      data: items,
      meta: {
        total: items.length,
        byStatus: Object.fromEntries(byStatus.map((g: any) => [g.status, g._count._all])),
        byCategory: Object.fromEntries(byCategory.map((g: any) => [g.category, g._count._all])),
        districts: districts.map((d: any) => d.district),
        categories: MACHINERY_CATEGORIES,
        statuses: MACHINERY_STATUSES,
      },
    });
  })
);

machineryRouter.post(
  '/',
  requirePermission('field_services.create'),
  validateRequest(z.object({ body: machineryBody })),
  h(async (req, res) => {
    const body = req.body as z.infer<typeof machineryBody>;
    const code = await nextCode('MC', () => prisma.machineryAsset.count());
    const created = await prisma.machineryAsset.create({
      data: { ...body, ownerPhone: normalizePhone(body.ownerPhone), code, createdById: req.user?.userId ?? null },
    });
    res.status(201).json({ success: true, data: created });
  })
);

machineryRouter.patch(
  '/:id',
  requirePermission('field_services.edit', 'field_services.update_status'),
  validateRequest(z.object({ body: machineryBody.partial() })),
  h(async (req, res) => {
    const body = req.body as Partial<z.infer<typeof machineryBody>>;
    const onlyStatus = Object.keys(body).every((k) => k === 'status');
    const perms = req.user?.permissions;
    if (!onlyStatus && Array.isArray(perms) && !perms.includes('field_services.edit')) {
      throw new AppError('Forbidden: editing machinery details requires field_services.edit', 403);
    }
    const existing = await prisma.machineryAsset.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError('Machinery not found', 404);
    const updated = await prisma.machineryAsset.update({
      where: { id: req.params.id },
      data: { ...body, ...(body.ownerPhone ? { ownerPhone: normalizePhone(body.ownerPhone) } : {}) },
    });
    res.json({ success: true, data: updated });
  })
);

machineryRouter.delete(
  '/:id',
  requirePermission('field_services.delete'),
  h(async (req, res) => {
    const existing = await prisma.machineryAsset.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError('Machinery not found', 404);
    await prisma.machineryAsset.delete({ where: { id: req.params.id } });
    res.json({ success: true, data: { id: req.params.id } });
  })
);

// ---------------------------------------------------------------------------
// Labour groups
// ---------------------------------------------------------------------------

export const LABOUR_GROUP_STATUSES = ['AVAILABLE', 'BUSY', 'INACTIVE'] as const;

const labourGroupBody = z.object({
  name: text(120).min(2, 'Group name is required'),
  imageUrl: z.string().url().max(500).optional().nullable(),
  village: text(120).optional().nullable(),
  district: text(120).min(2, 'District is required'),
  state: text(80).optional(),
  workersCount: z.number().int().min(1).max(500),
  wageType: z.enum(['Daily Wage', 'Piece Rate', 'Contract']),
  dailyWage: z.number().nonnegative().max(100_000).optional().nullable(),
  crops: text(300).optional().nullable(),
  specialization: text(300).optional().nullable(),
  experienceYears: z.number().int().min(0).max(60).optional(),
  leaderName: text(120).min(2, 'Leader name is required'),
  leaderPhone: phone,
  status: z.enum(LABOUR_GROUP_STATUSES).optional(),
  rating: z.number().min(0).max(5).optional(),
  notes: text(1000).optional().nullable(),
});

export const labourGroupRouter = Router();
labourGroupRouter.use(requireAuth);

labourGroupRouter.get(
  '/',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const f = listQuery(req);
    const where: any = {
      ...(f.status ? { status: f.status } : {}),
      ...(f.district ? { district: f.district } : {}),
      ...(f.search
        ? {
            OR: [
              { name: { contains: f.search, mode: 'insensitive' } },
              { leaderName: { contains: f.search, mode: 'insensitive' } },
              { specialization: { contains: f.search, mode: 'insensitive' } },
              { crops: { contains: f.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, byStatus, workers, districts] = await Promise.all([
      prisma.labourGroup.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 }),
      prisma.labourGroup.groupBy({ by: ['status'], _count: { _all: true }, _sum: { workersCount: true } }),
      prisma.labourGroup.aggregate({ _sum: { workersCount: true }, _avg: { dailyWage: true } }),
      prisma.labourGroup.findMany({ distinct: ['district'], select: { district: true }, orderBy: { district: 'asc' } }),
    ]);
    res.json({
      success: true,
      data: items,
      meta: {
        total: items.length,
        totalWorkers: workers._sum.workersCount ?? 0,
        averageDailyWage: workers._avg.dailyWage ? Math.round(workers._avg.dailyWage) : null,
        byStatus: Object.fromEntries(byStatus.map((g: any) => [g.status, { groups: g._count._all, workers: g._sum.workersCount ?? 0 }])),
        districts: districts.map((d: any) => d.district),
        statuses: LABOUR_GROUP_STATUSES,
      },
    });
  })
);

labourGroupRouter.post(
  '/',
  requirePermission('field_services.create'),
  validateRequest(z.object({ body: labourGroupBody })),
  h(async (req, res) => {
    const body = req.body as z.infer<typeof labourGroupBody>;
    const code = await nextCode('LG', () => prisma.labourGroup.count());
    const created = await prisma.labourGroup.create({
      data: { ...body, leaderPhone: normalizePhone(body.leaderPhone), code, createdById: req.user?.userId ?? null },
    });
    res.status(201).json({ success: true, data: created });
  })
);

labourGroupRouter.patch(
  '/:id',
  requirePermission('field_services.edit', 'field_services.update_status'),
  validateRequest(z.object({ body: labourGroupBody.partial() })),
  h(async (req, res) => {
    const body = req.body as Partial<z.infer<typeof labourGroupBody>>;
    const onlyStatus = Object.keys(body).every((k) => k === 'status');
    const perms = req.user?.permissions;
    if (!onlyStatus && Array.isArray(perms) && !perms.includes('field_services.edit')) {
      throw new AppError('Forbidden: editing labour group details requires field_services.edit', 403);
    }
    const existing = await prisma.labourGroup.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError('Labour group not found', 404);
    const updated = await prisma.labourGroup.update({
      where: { id: req.params.id },
      data: { ...body, ...(body.leaderPhone ? { leaderPhone: normalizePhone(body.leaderPhone) } : {}) },
    });
    res.json({ success: true, data: updated });
  })
);

labourGroupRouter.delete(
  '/:id',
  requirePermission('field_services.delete'),
  h(async (req, res) => {
    const existing = await prisma.labourGroup.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError('Labour group not found', 404);
    await prisma.labourGroup.delete({ where: { id: req.params.id } });
    res.json({ success: true, data: { id: req.params.id } });
  })
);
