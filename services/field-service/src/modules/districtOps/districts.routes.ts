import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requirePermission } from '../../middleware/rbac.js';
import { canAccessDistrict } from '../../rbac/catalog.js';
import { envOf, h, invalidateGeo, logActivity, newId, scopeOf } from './context.js';

/**
 * /api/districts — Founder / Super Admin district administration.
 * Read: districts.view | districts.manage (district-scoped). Write: districts.manage (founder-only).
 */
export const districtsRouter = Router();
districtsRouter.use(requireAuth);

export const SERVICE_KEYS = [
  'FARMER_MANAGEMENT', 'LABOUR_MANAGEMENT', 'MACHINERY_MANAGEMENT', 'SOIL_MANAGEMENT', 'CROP_MANAGEMENT', 'FERTILIZER_GUIDANCE',
  'AGRICULTURE_ADVISORY', 'FIELD_VISITS', 'EXPERT_CONSULTATIONS', 'AGRI_BAZAAR', 'PROCUREMENT', 'KM360_AI',
] as const;
const STATUSES = ['PLANNED', 'ONBOARDING', 'ACTIVE_PILOT', 'ACTIVE', 'PAUSED', 'INACTIVE'] as const;
const STATUS_FLOW: Record<string, string[]> = {
  PLANNED: ['ONBOARDING', 'INACTIVE'],
  ONBOARDING: ['ACTIVE_PILOT', 'PLANNED', 'INACTIVE'],
  ACTIVE_PILOT: ['ACTIVE', 'PAUSED', 'INACTIVE'],
  ACTIVE: ['PAUSED', 'INACTIVE'],
  PAUSED: ['ACTIVE_PILOT', 'ACTIVE', 'INACTIVE'],
  INACTIVE: ['PLANNED', 'ONBOARDING'],
};

const readPerm = requirePermission('districts.view', 'districts.manage');
const managePerm = requirePermission('districts.manage');

function assertInScope(req: any, districtId: string) {
  if (!canAccessDistrict(scopeOf(req), districtId)) throw new AppError('District not found.', 404);
}

async function loadDistrict(id: string) {
  const d = await prisma.geoDistrict.findUnique({ where: { id }, include: { state: true } });
  if (!d) throw new AppError('District not found.', 404);
  return d;
}

/** Operational counts for one district in one data environment (all from the database). */
export async function districtStats(districtId: string, env: string) {
  const e = { districtId, dataEnvironment: env };
  const today = new Date(new Date().toISOString().slice(0, 10));
  const [
    farmers, farms, cropCycles, activeCycles, labourTeams, machinery, soilTests, soilPending, advisoryOpen,
    visitsUpcoming, ticketsOpen, bookingsPending, labourPending, providersVerified, mandals, mandalsWithVillages, villages, staff, managers, services,
  ] = await Promise.all([
    prisma.farmer.count({ where: { ...e, profileType: 'FARMER' } }),
    prisma.farm.count({ where: e }),
    prisma.cropCycle.count({ where: e }),
    prisma.cropCycle.count({ where: { ...e, status: 'ACTIVE' } }),
    prisma.labourGroup.count({ where: e }),
    prisma.machineryAsset.count({ where: e }),
    prisma.soilTest.count({ where: e }),
    prisma.soilTest.count({ where: { ...e, reviewStatus: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } } }),
    prisma.advisoryCase.count({ where: { ...e, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
    prisma.fieldVisit.count({ where: { ...e, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, scheduledDate: { gte: today } } }),
    prisma.supportTicket.count({ where: { ...e, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
    prisma.machineryBooking.count({ where: { ...e, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
    prisma.labourRequest.count({ where: { ...e, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
    prisma.serviceProvider.count({ where: { districtId, dataEnvironment: 'PRODUCTION', verificationStatus: 'VERIFIED' } }),
    prisma.geoMandal.count({ where: { districtId } }),
    prisma.geoMandal.count({ where: { districtId, villages: { some: {} } } }),
    prisma.geoVillage.count({ where: { districtId } }),
    prisma.districtStaffAssignment.count({ where: { districtId } }),
    prisma.districtStaffAssignment.count({ where: { districtId, assignmentRole: 'DISTRICT_MANAGER' } }),
    prisma.districtServiceConfig.findMany({ where: { districtId } }),
  ]);
  const productionFarmers = env === 'PRODUCTION' ? farmers : await prisma.farmer.count({ where: { districtId, dataEnvironment: 'PRODUCTION', profileType: 'FARMER' } });
  // Rollout checklist — every item is derived from data; demo records never satisfy a step
  const rollout = [
    { key: 'MASTER_DATA', label: 'District master data created', done: true },
    { key: 'GEOGRAPHY', label: 'Verified mandals & villages imported', done: mandals > 0 && mandalsWithVillages > 0, detail: `${mandalsWithVillages}/${mandals} mandals with villages · ${villages} villages` },
    { key: 'STAFF', label: 'District staff assigned', done: staff > 0, detail: `${staff} staff · ${managers} district manager(s)` },
    { key: 'SERVICES', label: 'Services configured', done: services.some((s) => s.status !== 'DISABLED'), detail: `${services.filter((s) => s.status !== 'DISABLED').length}/${services.length} enabled or pilot` },
    { key: 'PROVIDERS', label: 'Local providers onboarded & verified', done: providersVerified > 0, detail: `${providersVerified} verified production providers` },
    { key: 'FARMERS', label: 'Farmers registered', done: productionFarmers > 0, detail: `${productionFarmers} production farmers` },
  ];
  return {
    dataEnvironment: env,
    counts: { farmers, farms, cropCycles, activeCycles, labourTeams, machinery, soilTests, soilPending, advisoryOpen, visitsUpcoming, ticketsOpen, bookingsPending, labourPending },
    geography: { mandals, mandalsWithVillages, villages },
    staff: { total: staff, managers },
    rollout,
  };
}

districtsRouter.get(
  '/',
  readPerm,
  h(async (req, res) => {
    const scope = scopeOf(req);
    const env = envOf(req);
    const rows = await prisma.geoDistrict.findMany({
      where: scope === '*' ? {} : { id: { in: scope } },
      orderBy: { name: 'asc' },
      include: { state: true, serviceConfigs: true },
    });
    const data = await Promise.all(
      rows.map(async (d) => ({
        ...d,
        stateName: d.state.name,
        stats: await districtStats(d.id, env),
      }))
    );
    res.json({ success: true, data, meta: { dataEnvironment: env, statuses: STATUSES, serviceKeys: SERVICE_KEYS } });
  })
);

districtsRouter.get(
  '/:id',
  readPerm,
  h(async (req, res) => {
    assertInScope(req, req.params.id);
    const d = await loadDistrict(req.params.id);
    const [mandals, services, divisions] = await Promise.all([
      prisma.geoMandal.findMany({ where: { districtId: d.id }, orderBy: { name: 'asc' }, include: { _count: { select: { villages: true } } } }),
      prisma.districtServiceConfig.findMany({ where: { districtId: d.id }, orderBy: { serviceKey: 'asc' } }),
      prisma.geoRevenueDivision.findMany({ where: { districtId: d.id } }),
    ]);
    const aliases = await prisma.geoAlias.findMany({ where: { entityType: 'MANDAL', entityId: { in: mandals.map((m) => m.id) } } });
    res.json({
      success: true,
      data: {
        ...d,
        stateName: d.state.name,
        revenueDivisions: divisions,
        mandals: mandals.map((m) => ({
          ...m,
          villageCount: m._count.villages,
          aliases: aliases.filter((a) => a.entityId === m.id && a.source !== 'canonical').map((a) => a.alias),
        })),
        services,
        stats: await districtStats(d.id, envOf(req)),
      },
    });
  })
);

districtsRouter.get(
  '/:id/stats',
  readPerm,
  h(async (req, res) => {
    assertInScope(req, req.params.id);
    await loadDistrict(req.params.id);
    res.json({ success: true, data: await districtStats(req.params.id, envOf(req)) });
  })
);

const districtBody = z.object({
  code: z.string().trim().regex(/^[A-Z]{2}-[A-Z0-9-]{2,20}$/, 'Code like TG-XYZ'),
  name: z.string().trim().min(2).max(120),
  stateId: z.string().trim().min(2).max(10),
  headquarters: z.string().trim().max(120).optional().nullable(),
  areaSqKm: z.number().positive().max(100000).optional().nullable(),
  publishedRevenueDivisions: z.number().int().nonnegative().optional().nullable(),
  publishedRevenueMandals: z.number().int().nonnegative().optional().nullable(),
  publishedGramPanchayats: z.number().int().nonnegative().optional().nullable(),
  sourceReference: z.string().trim().url('Source must be the official URL').max(500),
  notes: z.string().trim().max(2000).optional().nullable(),
});

districtsRouter.post(
  '/',
  managePerm,
  h(async (req, res) => {
    const body = districtBody.parse(req.body);
    const state = await prisma.geoState.findUnique({ where: { id: body.stateId } });
    if (!state) throw new AppError('Unknown state. Create the state master record first.', 422);
    const exists = await prisma.geoDistrict.findFirst({ where: { OR: [{ id: body.code }, { stateId: body.stateId, name: body.name }] } });
    if (exists) throw new AppError('A district with this code or name already exists.', 409);
    const created = await prisma.$transaction(async (tx) => {
      const d = await tx.geoDistrict.create({
        data: { id: body.code, ...body, operationalStatus: 'PLANNED', sourceType: 'OFFICIAL_MASTER_DATA', verifiedAt: new Date() },
      });
      // Every service starts DISABLED — future districts are never shown as operational until activated
      await tx.districtServiceConfig.createMany({
        data: SERVICE_KEYS.map((k) => ({ id: `DSC-${d.id}-${k}`, districtId: d.id, serviceKey: k, status: 'DISABLED', updatedById: req.user?.userId })),
      });
      await logActivity(tx, req, { entityType: 'district', entityId: d.id, districtId: d.id, action: 'CREATED', toStatus: 'PLANNED' });
      return d;
    });
    invalidateGeo();
    res.status(201).json({ success: true, data: created });
  })
);

districtsRouter.patch(
  '/:id',
  managePerm,
  h(async (req, res) => {
    await loadDistrict(req.params.id);
    const body = districtBody.omit({ code: true, stateId: true }).partial().parse(req.body);
    const d = await prisma.geoDistrict.update({ where: { id: req.params.id }, data: body });
    invalidateGeo();
    res.json({ success: true, data: d });
  })
);

districtsRouter.patch(
  '/:id/status',
  managePerm,
  h(async (req, res) => {
    const { operationalStatus, note } = z.object({ operationalStatus: z.enum(STATUSES), note: z.string().max(1000).optional() }).parse(req.body);
    const d = await loadDistrict(req.params.id);
    const allowed = STATUS_FLOW[d.operationalStatus] ?? [];
    if (!allowed.includes(operationalStatus)) {
      throw new AppError(`Cannot move district from ${d.operationalStatus} to ${operationalStatus}. Allowed: ${allowed.join(', ')}.`, 409);
    }
    if (['ACTIVE_PILOT', 'ACTIVE'].includes(operationalStatus)) {
      const [withVillages, staff] = await Promise.all([
        prisma.geoMandal.count({ where: { districtId: d.id, villages: { some: {} } } }),
        prisma.districtStaffAssignment.count({ where: { districtId: d.id } }),
      ]);
      const missing = [withVillages === 0 && 'verified mandal/village master data', staff === 0 && 'at least one assigned staff member'].filter(Boolean);
      if (missing.length) throw new AppError(`Cannot activate: missing ${missing.join(' and ')}.`, 422);
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.geoDistrict.update({
        where: { id: d.id },
        data: { operationalStatus, ...(operationalStatus === 'ACTIVE_PILOT' && !d.launchedAt ? { launchedAt: new Date() } : {}) },
      });
      await logActivity(tx, req, { entityType: 'district', entityId: d.id, districtId: d.id, action: 'STATUS_CHANGED', fromStatus: d.operationalStatus, toStatus: operationalStatus, note });
      return u;
    });
    invalidateGeo();
    res.json({ success: true, data: updated });
  })
);

districtsRouter.put(
  '/:id/services/:key',
  managePerm,
  h(async (req, res) => {
    const key = req.params.key as (typeof SERVICE_KEYS)[number];
    if (!SERVICE_KEYS.includes(key)) throw new AppError('Unknown service.', 404);
    await loadDistrict(req.params.id);
    const body = z
      .object({
        status: z.enum(['ENABLED', 'PILOT', 'DISABLED']),
        commercialStatus: z.enum(['NOT_LAUNCHED', 'PILOT', 'OPERATIONAL']).optional(),
        notes: z.string().max(1000).optional().nullable(),
      })
      .parse(req.body);
    if (body.commercialStatus === 'OPERATIONAL' && body.status !== 'ENABLED') {
      throw new AppError('A service can only be commercially operational when it is ENABLED.', 422);
    }
    if (body.status === 'DISABLED' && body.commercialStatus && body.commercialStatus !== 'NOT_LAUNCHED') {
      throw new AppError('A disabled service cannot be commercially launched.', 422);
    }
    const prev = await prisma.districtServiceConfig.findUnique({ where: { districtId_serviceKey: { districtId: req.params.id, serviceKey: key } } });
    const data = {
      status: body.status,
      commercialStatus: body.status === 'DISABLED' ? 'NOT_LAUNCHED' : body.commercialStatus ?? prev?.commercialStatus ?? 'NOT_LAUNCHED',
      notes: body.notes ?? prev?.notes ?? null,
      updatedById: req.user?.userId ?? null,
    };
    const row = await prisma.districtServiceConfig.upsert({
      where: { districtId_serviceKey: { districtId: req.params.id, serviceKey: key } },
      update: data,
      create: { id: `DSC-${req.params.id}-${key}`, districtId: req.params.id, serviceKey: key, ...data },
    });
    await logActivity(null, req, {
      entityType: 'district', entityId: req.params.id, districtId: req.params.id, action: `SERVICE_${key}`,
      fromStatus: prev ? `${prev.status}/${prev.commercialStatus}` : null, toStatus: `${row.status}/${row.commercialStatus}`,
    });
    res.json({ success: true, data: row });
  })
);

// ---------------------------------------------------------------- staff assignments
interface StaffRow { id: string; name: string; email: string | null; staffRole: string | null; isActive: boolean; accountType: 'ADMIN' | 'EXPERT' }

async function staffDirectory(): Promise<StaffRow[]> {
  const [admins, experts] = await Promise.all([
    prisma.$queryRaw<StaffRow[]>`SELECT "id", "name", "email", "staffRole", "isActive", 'ADMIN' AS "accountType" FROM "admins"`,
    prisma.expert.findMany({
      where: { dataEnvironment: 'PRODUCTION' },
      select: { id: true, name: true, email: true, staffRole: true, isActive: true },
    }),
  ]);
  return [...admins, ...experts.map((e) => ({ ...e, accountType: 'EXPERT' as const }))];
}

districtsRouter.get(
  '/:id/staff',
  readPerm,
  h(async (req, res) => {
    assertInScope(req, req.params.id);
    await loadDistrict(req.params.id);
    const [assignments, directory] = await Promise.all([
      prisma.districtStaffAssignment.findMany({ where: { districtId: req.params.id }, orderBy: { createdAt: 'asc' } }),
      staffDirectory(),
    ]);
    const byId = new Map(directory.map((s) => [s.id, s]));
    const assigned = new Set(assignments.map((a) => a.staffId));
    res.json({
      success: true,
      data: {
        assignments: assignments.map((a) => ({ ...a, staff: byId.get(a.staffId) ?? null })),
        // Founder-only UI uses candidates; Super Admins are company-wide and never need an assignment
        candidates: directory.filter((s) => s.isActive && s.staffRole !== 'SUPER_ADMIN' && !assigned.has(s.id)),
      },
    });
  })
);

districtsRouter.post(
  '/:id/staff',
  managePerm,
  h(async (req, res) => {
    await loadDistrict(req.params.id);
    const body = z.object({ staffId: z.string().min(1), assignmentRole: z.enum(['DISTRICT_MANAGER', 'STAFF']).default('STAFF') }).parse(req.body);
    const staff = (await staffDirectory()).find((s) => s.id === body.staffId);
    if (!staff || !staff.isActive) throw new AppError('Active staff account not found.', 404);
    if (staff.staffRole === 'SUPER_ADMIN') throw new AppError('Founder / Super Admin accounts are company-wide and are not assigned to districts.', 422);
    const row = await prisma.districtStaffAssignment.upsert({
      where: { districtId_staffId: { districtId: req.params.id, staffId: body.staffId } },
      update: { assignmentRole: body.assignmentRole, assignedById: req.user?.userId ?? null },
      create: {
        id: `DSA-${req.params.id}-${body.staffId}`, districtId: req.params.id, staffId: body.staffId,
        accountType: staff.accountType, assignmentRole: body.assignmentRole, assignedById: req.user?.userId ?? null,
      },
    });
    await logActivity(null, req, { entityType: 'district', entityId: req.params.id, districtId: req.params.id, action: 'STAFF_ASSIGNED', note: `${staff.name} (${staff.staffRole}) as ${body.assignmentRole}` });
    res.status(201).json({ success: true, data: row, meta: { note: 'Access changes take effect within 30 seconds (gateway principal cache).' } });
  })
);

districtsRouter.delete(
  '/:id/staff/:assignmentId',
  managePerm,
  h(async (req, res) => {
    const a = await prisma.districtStaffAssignment.findFirst({ where: { id: req.params.assignmentId, districtId: req.params.id } });
    if (!a) throw new AppError('Assignment not found.', 404);
    await prisma.districtStaffAssignment.delete({ where: { id: a.id } });
    await logActivity(null, req, { entityType: 'district', entityId: req.params.id, districtId: req.params.id, action: 'STAFF_REMOVED', note: a.staffId });
    res.json({ success: true });
  })
);
