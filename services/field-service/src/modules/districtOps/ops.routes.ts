import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { FieldRequest, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requirePermission } from '../../middleware/rbac.js';
import { canAccessDistrict } from '../../rbac/catalog.js';
import {
  assertDistrict,
  assertEnvironment,
  assertSameEnvironment,
  assertTransition,
  can,
  dateRange,
  districtWhere,
  envOf,
  expertScopeId,
  geo,
  h,
  logActivity,
  newCode,
  newId,
  paging,
  provenanceFrom,
  resolveVillage,
  scopeOf,
  str,
  withGeo,
} from './context.js';

/**
 * /api/district-ops — district-scoped operational workflows.
 * Every list is filtered by: data environment (never mixed) → caller's district
 * scope → optional district / mandal / village / status / date / search filters
 * → expert assignment scope where the role's data scope is 'assigned'.
 */
export const opsRouter = Router();
opsRouter.use(requireAuth);

type Q = Record<string, unknown>;

/** Common environment + geography filter for district-owned tables. */
function baseWhere(req: FieldRequest) {
  const q = req.query as Q;
  return {
    dataEnvironment: envOf(req),
    ...districtWhere(scopeOf(req), str(q.districtId)),
    ...(str(q.mandalId) ? { mandalId: str(q.mandalId) } : {}),
    ...(str(q.villageId) ? { villageId: str(q.villageId) } : {}),
  } as Record<string, unknown>;
}

const statusFilter = (q: Q) => {
  const s = str(q.status);
  if (!s) return {};
  const list = s.split(',').map((x) => x.trim()).filter(Boolean);
  return { status: list.length > 1 ? { in: list } : list[0] };
};

async function listResult(req: FieldRequest, rows: any[], total: number) {
  const { page, pageSize } = paging(req.query as Q);
  return { success: true, data: await withGeo(rows), meta: { total, page, pageSize, dataEnvironment: envOf(req) } };
}

/** Loads a farmer the caller may act on (district + environment scoped). */
async function loadFarmer(req: FieldRequest, farmerId: string) {
  const f = await prisma.farmer.findUnique({ where: { id: farmerId } });
  if (!f || !canAccessDistrict(scopeOf(req), f.districtId)) throw new AppError('Farmer not found.', 404);
  assertEnvironment(req, f.dataEnvironment);
  return f;
}

async function loadFarm(req: FieldRequest, farmId: string) {
  const farm = await prisma.farm.findUnique({ where: { id: farmId } });
  if (!farm) throw new AppError('Farm not found.', 404);
  assertDistrict(scopeOf(req), farm.districtId);
  assertEnvironment(req, farm.dataEnvironment);
  return farm;
}

/** Expert must be active, in the same environment, and serve the record's district. */
async function validateExpert(expertId: string, record: { districtId: string; dataEnvironment: string }) {
  const e = await prisma.expert.findUnique({ where: { id: expertId }, include: { districtProfiles: true } });
  if (!e || !e.isActive) throw new AppError('Expert not found or inactive.', 422);
  // Real staff experts may work demo records (training / demos); a demo or test
  // expert profile can never be linked to a record of another environment.
  if (e.dataEnvironment !== 'PRODUCTION') assertSameEnvironment(record, e, 'expert');
  const servesDistrict =
    e.districtProfiles.some((p) => p.districtId === record.districtId) ||
    (await prisma.districtStaffAssignment.count({ where: { staffId: e.id, districtId: record.districtId } })) > 0;
  if (!servesDistrict) throw new AppError('This expert does not serve the record’s district.', 422);
  return e;
}

/** Staff must be assigned to the record's district (Super Admins are company-wide). */
async function validateStaff(staffId: string, districtId: string) {
  const assigned = await prisma.districtStaffAssignment.count({ where: { staffId, districtId } });
  if (assigned) return;
  const founder = await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "admins" WHERE "id" = ${staffId} AND "staffRole" = 'SUPER_ADMIN' AND "isActive" = true`;
  if (!founder.length) throw new AppError('Staff member is not assigned to this district.', 422);
}

function assertExpertMayAct(req: FieldRequest, module: string, assignedExpertId: string | null) {
  const me = expertScopeId(req, module);
  if (me && assignedExpertId && assignedExpertId !== me) throw new AppError('This record is assigned to another expert.', 403);
}

// =============================================================================
// Farmers (district view) & farmer 360
// =============================================================================

opsRouter.get(
  '/farmers',
  requirePermission('farmers.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const search = str(q.search);
    const where: any = {
      ...baseWhere(req),
      profileType: 'FARMER',
      ...(str(q.verificationStatus) ? { verificationStatus: str(q.verificationStatus) } : {}),
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { farmerCode: { contains: search, mode: 'insensitive' } }] }
        : {}),
      ...dateRange(q, 'createdAt'),
    };
    const [total, rows] = await Promise.all([
      prisma.farmer.count({ where }),
      prisma.farmer.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, farmerCode: true, name: true, districtId: true, mandalId: true, villageId: true, landAcres: true, primaryCrop: true,
          languageCode: true, irrigationType: true, preferredChannel: true, registrationStatus: true, verificationStatus: true,
          assignedSupportStaffId: true, dataEnvironment: true, demoBatchId: true, createdAt: true,
          _count: { select: { farms: true, advisoryCases: true, fieldVisits: true, supportTickets: true } },
        },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

opsRouter.get(
  '/farmers/:id/overview',
  requirePermission('farmers.view'),
  h(async (req, res) => {
    const farmer = await loadFarmer(req, req.params.id);
    const fid = farmer.id;
    const [farms, advisory, visits, tickets, labour, bookings, recommendations, notifications, listings] = await Promise.all([
      prisma.farm.findMany({
        where: { farmerId: fid },
        orderBy: { code: 'asc' },
        include: { cropCycles: { include: { crop: true }, orderBy: { sowingDate: 'desc' } }, soilTests: { orderBy: { testedAt: 'desc' } } },
      }),
      can(req, 'agriculture.view') || can(req, 'service_requests.view')
        ? prisma.advisoryCase.findMany({ where: { farmerId: fid }, orderBy: { createdAt: 'desc' }, include: { assignedExpert: { select: { id: true, name: true } } } })
        : [],
      can(req, 'field_visits.view') ? prisma.fieldVisit.findMany({ where: { farmerId: fid }, orderBy: { scheduledDate: 'desc' } }) : [],
      can(req, 'support.view') ? prisma.supportTicket.findMany({ where: { farmerId: fid }, orderBy: { createdAt: 'desc' } }) : [],
      can(req, 'field_services.view')
        ? prisma.labourRequest.findMany({ where: { farmerId: fid }, orderBy: { submittedAt: 'desc' }, include: { assignedGroup: { select: { id: true, code: true, name: true } } } })
        : [],
      can(req, 'field_services.view')
        ? prisma.machineryBooking.findMany({ where: { farmerId: fid }, orderBy: { requestedDate: 'desc' }, include: { machinery: { select: { id: true, code: true, name: true, category: true } } } })
        : [],
      can(req, 'agriculture.view') ? prisma.agriRecommendation.findMany({ where: { farmerId: fid }, orderBy: { createdAt: 'desc' } }) : [],
      prisma.$queryRaw<any[]>`SELECT "id", "title", "body", "type", "relatedType", "relatedId", "isRead", "createdAt" FROM "notifications" WHERE "farmerId" = ${fid} ORDER BY "createdAt" DESC LIMIT 20`,
      can(req, 'procurement.view') || can(req, 'agri_bazaar.view')
        ? prisma.$queryRaw<any[]>`SELECT "id", "listingCode", "productName", "maxQuantity", "quantityUnit", "price", "priceUnit", "qualityGrade", "procurementStage", "status", "createdAt" FROM "agri_product_listings" WHERE "sellerId" = ${fid} ORDER BY "createdAt" DESC`
        : [],
    ]);
    const [farmerGeo] = await withGeo([farmer]);
    const farmsGeo = await withGeo(farms);
    res.json({
      success: true,
      data: {
        farmer: farmerGeo,
        farms: farmsGeo,
        advisoryCases: advisory,
        fieldVisits: visits,
        supportTickets: tickets,
        labourRequests: labour,
        machineryBookings: bookings,
        recommendations,
        notifications,
        procurementListings: listings,
        totals: {
          farms: farms.length,
          landAcres: Math.round(farms.reduce((s, f) => s + f.areaAcres, 0) * 10) / 10,
          cropCycles: farms.reduce((s, f) => s + f.cropCycles.length, 0),
          soilTests: farms.reduce((s, f) => s + f.soilTests.length, 0),
        },
      },
    });
  })
);

// =============================================================================
// Farms & crop cycles
// =============================================================================

opsRouter.get(
  '/farms',
  requirePermission('farmers.view', 'agriculture.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const where: any = {
      ...baseWhere(req),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...(str(q.irrigationType) ? { irrigationType: str(q.irrigationType) } : {}),
      ...(str(q.search) ? { OR: [{ code: { contains: str(q.search), mode: 'insensitive' } }, { name: { contains: str(q.search), mode: 'insensitive' } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.farm.count({ where }),
      prisma.farm.findMany({
        where, skip, take, orderBy: { code: 'asc' },
        include: { farmer: { select: { id: true, name: true, farmerCode: true } }, _count: { select: { cropCycles: true, soilTests: true } } },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

opsRouter.get(
  '/farms/:id',
  requirePermission('farmers.view', 'agriculture.view'),
  h(async (req, res) => {
    const farm = await loadFarm(req, req.params.id);
    const full = await prisma.farm.findUnique({
      where: { id: farm.id },
      include: { farmer: true, cropCycles: { include: { crop: true } }, soilTests: true },
    });
    const [withNames] = await withGeo([full!]);
    res.json({ success: true, data: withNames });
  })
);

const farmBody = z.object({
  farmerId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  villageId: z.string().min(1),
  areaAcres: z.number().positive().max(10000),
  irrigationType: z.string().max(40).optional().nullable(),
  soilType: z.string().max(40).optional().nullable(),
  landTenure: z.enum(['OWNED', 'LEASED', 'SHARED', 'UNKNOWN']).optional().nullable(),
  locationNote: z.string().max(500).optional().nullable(),
});

opsRouter.post(
  '/farms',
  requirePermission('farmers.edit', 'farmers.create'),
  h(async (req, res) => {
    const body = farmBody.parse(req.body);
    const farmer = await loadFarmer(req, body.farmerId);
    const loc = await resolveVillage(body.villageId);
    assertDistrict(scopeOf(req), loc.districtId);
    const farm = await prisma.farm.create({
      data: { id: newId(), code: newCode('FARM'), ...body, ...loc, ...provenanceFrom(farmer) },
    });
    if (!farmer.districtId) {
      await prisma.farmer.update({ where: { id: farmer.id }, data: { districtId: loc.districtId, mandalId: loc.mandalId, villageId: loc.villageId } });
    }
    await logActivity(null, req, { entityType: 'farm', entityId: farm.id, districtId: farm.districtId, action: 'CREATED' });
    res.status(201).json({ success: true, data: farm });
  })
);

opsRouter.patch(
  '/farms/:id',
  requirePermission('farmers.edit'),
  h(async (req, res) => {
    const farm = await loadFarm(req, req.params.id);
    const body = farmBody.omit({ farmerId: true }).partial().extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).parse(req.body);
    const loc = body.villageId ? await resolveVillage(body.villageId) : {};
    if ('districtId' in loc) assertDistrict(scopeOf(req), (loc as any).districtId);
    const updated = await prisma.farm.update({ where: { id: farm.id }, data: { ...body, ...loc } });
    res.json({ success: true, data: updated });
  })
);

opsRouter.get(
  '/crop-cycles',
  requirePermission('farmers.view', 'agriculture.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const where: any = {
      dataEnvironment: envOf(req),
      ...districtWhere(scopeOf(req), str(q.districtId)),
      ...statusFilter(q),
      ...(str(q.cropId) ? { cropId: str(q.cropId) } : {}),
      ...(str(q.season) ? { season: str(q.season) } : {}),
      ...(str(q.growthStage) ? { growthStage: str(q.growthStage) } : {}),
      ...(str(q.farmId) ? { farmId: str(q.farmId) } : {}),
      ...(str(q.mandalId) || str(q.villageId)
        ? { farm: { ...(str(q.mandalId) ? { mandalId: str(q.mandalId) } : {}), ...(str(q.villageId) ? { villageId: str(q.villageId) } : {}) } }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.cropCycle.count({ where }),
      prisma.cropCycle.findMany({
        where, skip, take, orderBy: [{ year: 'desc' }, { sowingDate: 'desc' }],
        include: { crop: { select: { id: true, name: true, nameTe: true } }, farm: { select: { id: true, code: true, name: true, farmerId: true, mandalId: true, villageId: true } } },
      }),
    ]);
    const shaped = rows.map((r) => ({ ...r, mandalId: r.farm.mandalId, villageId: r.farm.villageId }));
    res.json(await listResult(req, shaped, total));
  })
);

const STAGES = ['LAND_PREPARATION', 'SOWING', 'GERMINATION', 'VEGETATIVE', 'FLOWERING', 'FRUITING', 'MATURITY', 'HARVESTED', 'COMPLETED'] as const;
const cycleBody = z
  .object({
    farmId: z.string().min(1),
    cropId: z.string().min(1),
    season: z.enum(['KHARIF', 'RABI', 'ZAID']),
    year: z.number().int().min(2000).max(2100),
    sowingDate: z.string().date().optional().nullable(),
    expectedHarvestDate: z.string().date().optional().nullable(),
    areaAcres: z.number().positive(),
    irrigationMethod: z.string().max(40).optional().nullable(),
    growthStage: z.enum(STAGES).default('LAND_PREPARATION'),
    status: z.enum(['PLANNED', 'ACTIVE', 'HARVESTED', 'COMPLETED', 'FAILED', 'ABANDONED']).default('PLANNED'),
    notes: z.string().max(1000).optional().nullable(),
  })
  .refine((b) => !b.sowingDate || !b.expectedHarvestDate || b.expectedHarvestDate > b.sowingDate, {
    message: 'Expected harvest date must be after the sowing date',
    path: ['expectedHarvestDate'],
  });

opsRouter.post(
  '/crop-cycles',
  requirePermission('farmers.edit', 'agriculture.edit'),
  h(async (req, res) => {
    const body = cycleBody.parse(req.body);
    const farm = await loadFarm(req, body.farmId);
    if (body.areaAcres > farm.areaAcres) throw new AppError(`Crop area (${body.areaAcres} ac) exceeds the farm area (${farm.areaAcres} ac).`, 422);
    const crop = await prisma.crop.findUnique({ where: { id: body.cropId } });
    if (!crop || crop.status !== 'ACTIVE') throw new AppError('Unknown crop.', 422);
    const cycle = await prisma.cropCycle.create({
      data: {
        id: newId(), code: newCode('CYCLE'), ...body, farmerId: farm.farmerId, districtId: farm.districtId,
        sowingDate: body.sowingDate ? new Date(body.sowingDate) : null,
        expectedHarvestDate: body.expectedHarvestDate ? new Date(body.expectedHarvestDate) : null,
        ...provenanceFrom(farm),
      },
    });
    await logActivity(null, req, { entityType: 'crop_cycle', entityId: cycle.id, districtId: cycle.districtId, action: 'CREATED', toStatus: cycle.status });
    res.status(201).json({ success: true, data: cycle });
  })
);

opsRouter.patch(
  '/crop-cycles/:id',
  requirePermission('farmers.edit', 'agriculture.edit'),
  h(async (req, res) => {
    const c = await prisma.cropCycle.findUnique({ where: { id: req.params.id } });
    if (!c) throw new AppError('Crop cycle not found.', 404);
    assertDistrict(scopeOf(req), c.districtId);
    assertEnvironment(req, c.dataEnvironment);
    const body = z
      .object({
        growthStage: z.enum(STAGES).optional(),
        status: z.enum(['PLANNED', 'ACTIVE', 'HARVESTED', 'COMPLETED', 'FAILED', 'ABANDONED']).optional(),
        actualHarvestDate: z.string().date().optional().nullable(),
        expectedHarvestDate: z.string().date().optional().nullable(),
        notes: z.string().max(1000).optional().nullable(),
      })
      .parse(req.body);
    const sow = c.sowingDate?.toISOString().slice(0, 10);
    for (const k of ['actualHarvestDate', 'expectedHarvestDate'] as const) {
      if (body[k] && sow && body[k]! <= sow) throw new AppError(`${k} must be after the sowing date (${sow}).`, 422);
    }
    const updated = await prisma.cropCycle.update({
      where: { id: c.id },
      data: {
        ...body,
        ...(body.actualHarvestDate !== undefined ? { actualHarvestDate: body.actualHarvestDate ? new Date(body.actualHarvestDate) : null } : {}),
        ...(body.expectedHarvestDate !== undefined ? { expectedHarvestDate: body.expectedHarvestDate ? new Date(body.expectedHarvestDate) : null } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'crop_cycle', entityId: c.id, districtId: c.districtId, action: 'UPDATED', fromStatus: `${c.status}/${c.growthStage}`, toStatus: `${updated.status}/${updated.growthStage}` });
    res.json({ success: true, data: updated });
  })
);

// =============================================================================
// Soil tests
// =============================================================================

async function expertFarmerIds(expertId: string) {
  const [a, v] = await Promise.all([
    prisma.advisoryCase.findMany({ where: { assignedExpertId: expertId }, select: { farmerId: true } }),
    prisma.fieldVisit.findMany({ where: { assignedExpertId: expertId }, select: { farmerId: true } }),
  ]);
  return [...new Set([...a, ...v].map((x) => x.farmerId))];
}

opsRouter.get(
  '/soil-tests',
  requirePermission('agriculture.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const me = expertScopeId(req, 'agriculture');
    const where: any = {
      ...baseWhere(req),
      ...(str(q.reviewStatus) ? { reviewStatus: { in: str(q.reviewStatus)!.split(',') } } : {}),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...(str(q.search) ? { OR: [{ code: { contains: str(q.search), mode: 'insensitive' } }, { sampleId: { contains: str(q.search), mode: 'insensitive' } }] } : {}),
      ...dateRange(q, 'testedAt'),
    };
    if (me) {
      // Assigned farmers' tests, tests this expert reviewed, and the open review queue
      where.AND = [{ OR: [{ farmerId: { in: await expertFarmerIds(me) } }, { reviewedById: me }, { reviewStatus: 'PENDING_REVIEW' }] }];
    }
    const [total, rows] = await Promise.all([
      prisma.soilTest.count({ where }),
      prisma.soilTest.findMany({
        where, skip, take, orderBy: { testedAt: 'desc' },
        include: { farm: { select: { id: true, code: true, name: true, farmer: { select: { id: true, name: true, farmerCode: true } } } } },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

const num = (min: number, max: number) => z.number().min(min).max(max).optional().nullable();
const soilBody = z.object({
  farmId: z.string().min(1),
  sampleId: z.string().trim().min(3).max(60),
  sampledAt: z.string().date().optional().nullable(),
  testedAt: z.string().date().optional().nullable(),
  testingSource: z.string().max(160).optional().nullable(),
  testingSourceType: z.enum(['GOVT_SOIL_TESTING_LAB', 'PRIVATE_LAB', 'MOBILE_LAB', 'UNKNOWN']).default('UNKNOWN'),
  ph: num(0, 14), ecDsM: num(0, 50), organicCarbonPct: num(0, 20), nitrogenKgHa: num(0, 2000), phosphorusKgHa: num(0, 1000),
  potassiumKgHa: num(0, 3000), sulphurPpm: num(0, 500), zincPpm: num(0, 100), ironPpm: num(0, 500), boronPpm: num(0, 50),
  manganesePpm: num(0, 500), copperPpm: num(0, 100),
  soilType: z.string().max(40).optional().nullable(),
  reportUrl: z.string().url().max(500).optional().nullable(),
});

opsRouter.post(
  '/soil-tests',
  requirePermission('agriculture.create'),
  h(async (req, res) => {
    const body = soilBody.parse(req.body);
    const farm = await loadFarm(req, body.farmId);
    if (body.sampledAt && body.testedAt && body.testedAt < body.sampledAt) throw new AppError('Test date cannot be before the sample date.', 422);
    const dup = await prisma.soilTest.findUnique({ where: { sampleId: body.sampleId } });
    if (dup) throw new AppError('A soil test with this sample ID already exists.', 409);
    const previous = await prisma.soilTest.findFirst({ where: { farmId: farm.id }, orderBy: { testedAt: 'desc' } });
    const row = await prisma.soilTest.create({
      data: {
        id: newId(), code: newCode('SOIL'), ...body,
        sampledAt: body.sampledAt ? new Date(body.sampledAt) : null,
        testedAt: body.testedAt ? new Date(body.testedAt) : null,
        farmerId: farm.farmerId, districtId: farm.districtId, mandalId: farm.mandalId, villageId: farm.villageId,
        labVerified: false, // set only by expert review of a lab report
        previousTestId: previous?.id ?? null,
        ...provenanceFrom(farm),
      },
    });
    await logActivity(null, req, { entityType: 'soil_test', entityId: row.id, districtId: row.districtId, action: 'RECORDED', toStatus: row.reviewStatus });
    res.status(201).json({ success: true, data: row });
  })
);

opsRouter.patch(
  '/soil-tests/:id/review',
  requirePermission('agriculture.approve'),
  h(async (req, res) => {
    const t = await prisma.soilTest.findUnique({ where: { id: req.params.id } });
    if (!t) throw new AppError('Soil test not found.', 404);
    assertDistrict(scopeOf(req), t.districtId);
    assertEnvironment(req, t.dataEnvironment);
    const body = z
      .object({
        reviewStatus: z.enum(['UNDER_REVIEW', 'REVIEWED', 'REJECTED']),
        reviewNotes: z.string().max(2000).optional().nullable(),
        labVerified: z.boolean().optional(),
        followUpDueDate: z.string().date().optional().nullable(),
      })
      .parse(req.body);
    assertTransition('soil', t.reviewStatus, body.reviewStatus);
    if (body.labVerified && (t.testingSourceType === 'SYNTHETIC_DEMO' || t.dataEnvironment !== 'PRODUCTION')) {
      throw new AppError('Synthetic soil records can never be marked laboratory-verified.', 422);
    }
    if (body.labVerified && !t.reportUrl) throw new AppError('Attach the laboratory report before marking it verified.', 422);
    const updated = await prisma.soilTest.update({
      where: { id: t.id },
      data: {
        reviewStatus: body.reviewStatus, reviewNotes: body.reviewNotes ?? t.reviewNotes,
        reviewedById: req.user?.userId, reviewedAt: new Date(),
        ...(body.labVerified !== undefined ? { labVerified: body.labVerified } : {}),
        ...(body.followUpDueDate !== undefined ? { followUpDueDate: body.followUpDueDate ? new Date(body.followUpDueDate) : null } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'soil_test', entityId: t.id, districtId: t.districtId, action: 'REVIEWED', fromStatus: t.reviewStatus, toStatus: body.reviewStatus, note: body.reviewNotes });
    res.json({ success: true, data: updated });
  })
);

// =============================================================================
// Advisory cases
// =============================================================================

opsRouter.get(
  '/advisory-cases',
  requirePermission('agriculture.view', 'service_requests.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const me = expertScopeId(req, 'agriculture');
    const search = str(q.search);
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.priority) ? { priority: str(q.priority) } : {}),
      ...(str(q.category) ? { category: str(q.category) } : {}),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...(str(q.assignedExpertId) ? { assignedExpertId: str(q.assignedExpertId) === 'NONE' ? null : str(q.assignedExpertId) } : {}),
      ...(me ? { OR: [{ assignedExpertId: me }, { assignedExpertId: null }] } : {}),
      ...dateRange(q, 'createdAt'),
    };
    if (search) {
      where.AND = [{ OR: [{ code: { contains: search, mode: 'insensitive' } }, { subject: { contains: search, mode: 'insensitive' } }, { farmer: { name: { contains: search, mode: 'insensitive' } } }] }];
    }
    const [total, rows] = await Promise.all([
      prisma.advisoryCase.count({ where }),
      prisma.advisoryCase.findMany({
        where, skip, take, orderBy: [{ createdAt: 'desc' }],
        include: { farmer: { select: { id: true, name: true, farmerCode: true } }, assignedExpert: { select: { id: true, name: true } } },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

opsRouter.get(
  '/advisory-cases/:id',
  requirePermission('agriculture.view', 'service_requests.view'),
  h(async (req, res) => {
    const c = await prisma.advisoryCase.findUnique({
      where: { id: req.params.id },
      include: { farmer: { select: { id: true, name: true, farmerCode: true } }, assignedExpert: { select: { id: true, name: true, specialization: true } } },
    });
    if (!c) throw new AppError('Advisory case not found.', 404);
    assertDistrict(scopeOf(req), c.districtId);
    assertEnvironment(req, c.dataEnvironment);
    const me = expertScopeId(req, 'agriculture');
    if (me && c.assignedExpertId && c.assignedExpertId !== me) throw new AppError('Advisory case not found.', 404);
    const [cycle, visits, recommendations, activity] = await Promise.all([
      c.cropCycleId ? prisma.cropCycle.findUnique({ where: { id: c.cropCycleId }, include: { crop: true } }) : null,
      prisma.fieldVisit.findMany({ where: { advisoryCaseId: c.id }, orderBy: { scheduledDate: 'desc' } }),
      prisma.agriRecommendation.findMany({ where: { advisoryCaseId: c.id }, orderBy: { createdAt: 'desc' } }),
      prisma.opsActivityLog.findMany({ where: { entityType: 'advisory_case', entityId: c.id }, orderBy: { createdAt: 'desc' } }),
    ]);
    const [withNames] = await withGeo([c]);
    res.json({ success: true, data: { ...withNames, cropCycle: cycle, fieldVisits: visits, recommendations, activity } });
  })
);

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

opsRouter.post(
  '/advisory-cases',
  requirePermission('service_requests.create'),
  h(async (req, res) => {
    const body = z
      .object({
        farmerId: z.string().min(1),
        farmId: z.string().optional().nullable(),
        cropCycleId: z.string().optional().nullable(),
        category: z.string().min(2).max(40),
        subject: z.string().trim().min(4).max(160),
        description: z.string().max(4000).optional().nullable(),
        priority: z.enum(PRIORITIES).default('MEDIUM'),
        imageUrls: z.array(z.string().url()).max(10).default([]),
      })
      .parse(req.body);
    const farmer = await loadFarmer(req, body.farmerId);
    const category = await prisma.agriMasterValue.findUnique({ where: { listKey_value: { listKey: 'ADVISORY_CATEGORY', value: body.category } } });
    if (!category) throw new AppError('Unknown advisory category.', 422);
    let loc: { districtId: string; mandalId: string; villageId: string } | null = null;
    if (body.farmId) {
      const farm = await loadFarm(req, body.farmId);
      if (farm.farmerId !== farmer.id) throw new AppError('Farm does not belong to this farmer.', 422);
      loc = { districtId: farm.districtId, mandalId: farm.mandalId, villageId: farm.villageId };
    } else if (farmer.villageId) {
      loc = await resolveVillage(farmer.villageId);
    }
    if (!loc) throw new AppError('Farmer has no registered village. Add a farm first.', 422);
    if (body.cropCycleId) {
      const cycle = await prisma.cropCycle.findUnique({ where: { id: body.cropCycleId } });
      if (!cycle || cycle.farmerId !== farmer.id || (body.farmId && cycle.farmId !== body.farmId)) throw new AppError('Crop cycle does not belong to this farm.', 422);
    }
    // Duplicate-submission guard: same farmer + subject still open within 24h
    const dup = await prisma.advisoryCase.findFirst({
      where: { farmerId: farmer.id, subject: body.subject, status: { notIn: ['RESOLVED', 'CLOSED'] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    });
    if (dup) throw new AppError(`A matching open case already exists (${dup.code}).`, 409);
    const row = await prisma.advisoryCase.create({
      data: { id: newId(), code: newCode('ADV'), ...body, ...loc, status: 'NEW', createdById: req.user?.userId, ...provenanceFrom(farmer) },
    });
    await logActivity(null, req, { entityType: 'advisory_case', entityId: row.id, districtId: row.districtId, action: 'CREATED', toStatus: 'NEW' });
    res.status(201).json({ success: true, data: row });
  })
);

async function loadCase(req: FieldRequest, id: string) {
  const c = await prisma.advisoryCase.findUnique({ where: { id } });
  if (!c) throw new AppError('Advisory case not found.', 404);
  assertDistrict(scopeOf(req), c.districtId);
  assertEnvironment(req, c.dataEnvironment);
  return c;
}

opsRouter.patch(
  '/advisory-cases/:id/assign',
  requirePermission('service_requests.assign'),
  h(async (req, res) => {
    const c = await loadCase(req, req.params.id);
    const { expertId } = z.object({ expertId: z.string().min(1) }).parse(req.body);
    await validateExpert(expertId, c);
    if (['RESOLVED', 'CLOSED'].includes(c.status)) throw new AppError(`Cannot assign a ${c.status} case.`, 409);
    const toStatus = ['NEW', 'PENDING'].includes(c.status) ? 'ASSIGNED' : c.status;
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.advisoryCase.update({ where: { id: c.id }, data: { assignedExpertId: expertId, status: toStatus } });
      await logActivity(tx, req, { entityType: 'advisory_case', entityId: c.id, districtId: c.districtId, action: 'ASSIGNED', fromStatus: c.status, toStatus, note: expertId });
      return u;
    });
    res.json({ success: true, data: updated });
  })
);

opsRouter.patch(
  '/advisory-cases/:id/status',
  requirePermission('service_requests.update_status', 'agriculture.edit'),
  h(async (req, res) => {
    const c = await loadCase(req, req.params.id);
    assertExpertMayAct(req, 'agriculture', c.assignedExpertId);
    const body = z
      .object({
        status: z.enum(['NEW', 'PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'RESOLVED', 'CLOSED']),
        note: z.string().max(2000).optional(),
        followUpDate: z.string().date().optional().nullable(),
      })
      .parse(req.body);
    assertTransition('advisory', c.status, body.status);
    if (['ASSIGNED', 'UNDER_REVIEW'].includes(body.status) && !c.assignedExpertId) throw new AppError('Assign an expert first.', 422);
    if (body.status === 'RESOLVED' && !c.recommendedAction) throw new AppError('Record the expert review / recommended action before resolving.', 422);
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.advisoryCase.update({
        where: { id: c.id },
        data: {
          status: body.status,
          ...(body.status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
          ...(body.followUpDate !== undefined ? { followUpDate: body.followUpDate ? new Date(body.followUpDate) : null } : {}),
        },
      });
      await logActivity(tx, req, { entityType: 'advisory_case', entityId: c.id, districtId: c.districtId, action: 'STATUS_CHANGED', fromStatus: c.status, toStatus: body.status, note: body.note });
      return u;
    });
    res.json({ success: true, data: updated });
  })
);

opsRouter.patch(
  '/advisory-cases/:id/review',
  requirePermission('agriculture.create'),
  h(async (req, res) => {
    const c = await loadCase(req, req.params.id);
    assertExpertMayAct(req, 'agriculture', c.assignedExpertId);
    const body = z
      .object({
        expertReview: z.string().trim().min(10).max(4000),
        recommendedAction: z.string().trim().min(5).max(4000),
        supportingReference: z.string().trim().max(500).optional().nullable(),
        diagnosisStatus: z.enum(['UNCONFIRMED', 'EXPERT_CONFIRMED', 'NOT_APPLICABLE']).default('UNCONFIRMED'),
        followUpDate: z.string().date().optional().nullable(),
      })
      .parse(req.body);
    if (body.diagnosisStatus === 'EXPERT_CONFIRMED' && !body.supportingReference) {
      throw new AppError('A confirmed diagnosis requires a supporting reference.', 422);
    }
    if (body.diagnosisStatus === 'EXPERT_CONFIRMED' && c.dataEnvironment !== 'PRODUCTION') {
      throw new AppError('Synthetic demo cases cannot carry a confirmed diagnosis.', 422);
    }
    const toStatus = ['ASSIGNED', 'WAITING_FOR_INFORMATION'].includes(c.status) ? 'UNDER_REVIEW' : c.status;
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.advisoryCase.update({
        where: { id: c.id },
        data: {
          ...body,
          status: toStatus,
          assignedExpertId: c.assignedExpertId ?? expertScopeId(req, 'agriculture') ?? c.assignedExpertId,
          followUpDate: body.followUpDate ? new Date(body.followUpDate) : c.followUpDate,
        },
      });
      await logActivity(tx, req, { entityType: 'advisory_case', entityId: c.id, districtId: c.districtId, action: 'EXPERT_REVIEW', fromStatus: c.status, toStatus });
      return u;
    });
    res.json({ success: true, data: updated });
  })
);

// =============================================================================
// Recommendations (fertilizer guidance & others) — never auto-generated
// =============================================================================

opsRouter.get(
  '/recommendations',
  requirePermission('agriculture.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const where: any = {
      dataEnvironment: envOf(req),
      ...districtWhere(scopeOf(req), str(q.districtId)),
      ...(str(q.approvalStatus) ? { approvalStatus: { in: str(q.approvalStatus)!.split(',') } } : {}),
      ...(str(q.recommendationType) ? { recommendationType: str(q.recommendationType) } : {}),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.agriRecommendation.count({ where }),
      prisma.agriRecommendation.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
    ]);
    const farmerIds = [...new Set(rows.map((r) => r.farmerId))];
    const productIds = [...new Set(rows.map((r) => r.productId).filter(Boolean))] as string[];
    const [farmers, products] = await Promise.all([
      prisma.farmer.findMany({ where: { id: { in: farmerIds } }, select: { id: true, name: true, farmerCode: true } }),
      productIds.length ? prisma.$queryRaw<any[]>`SELECT "id", "sku", "name", "grade" FROM "product_catalog" WHERE "id" = ANY(${productIds})` : [],
    ]);
    const fm = new Map(farmers.map((f) => [f.id, f]));
    const pm = new Map(products.map((p: any) => [p.id, p]));
    res.json(await listResult(req, rows.map((r) => ({ ...r, farmer: fm.get(r.farmerId) ?? null, product: r.productId ? pm.get(r.productId) ?? null : null })), total));
  })
);

opsRouter.post(
  '/recommendations',
  requirePermission('agriculture.create'),
  h(async (req, res) => {
    const body = z
      .object({
        farmerId: z.string().min(1),
        farmId: z.string().optional().nullable(),
        cropCycleId: z.string().optional().nullable(),
        soilTestId: z.string().optional().nullable(),
        advisoryCaseId: z.string().optional().nullable(),
        productId: z.string().optional().nullable(),
        recommendationType: z.enum(['FERTILIZER', 'NUTRIENT', 'PEST', 'DISEASE', 'IRRIGATION', 'CROP_PLANNING', 'GENERAL']),
        growthStage: z.enum(STAGES).optional().nullable(),
        issue: z.string().max(500).optional().nullable(),
        recommendationText: z.string().trim().min(10).max(4000),
        doseText: z.string().trim().max(500).optional().nullable(),
        referenceSource: z.string().trim().max(500).optional().nullable(),
      })
      .parse(req.body);
    if (body.doseText && !body.referenceSource) throw new AppError('A dose may only be recorded together with its agronomic source / product label reference.', 422);
    const farmer = await loadFarmer(req, body.farmerId);
    const farm = body.farmId ? await loadFarm(req, body.farmId) : null;
    if (farm && farm.farmerId !== farmer.id) throw new AppError('Farm does not belong to this farmer.', 422);
    if (body.advisoryCaseId) {
      const c = await loadCase(req, body.advisoryCaseId);
      if (c.farmerId !== farmer.id) throw new AppError('Advisory case belongs to another farmer.', 422);
      assertExpertMayAct(req, 'agriculture', c.assignedExpertId);
    }
    if (body.soilTestId) {
      const t = await prisma.soilTest.findUnique({ where: { id: body.soilTestId } });
      if (!t || t.farmerId !== farmer.id) throw new AppError('Soil test belongs to another farmer.', 422);
    }
    const districtId = farm?.districtId ?? farmer.districtId;
    if (!districtId) throw new AppError('Farmer has no district.', 422);
    const row = await prisma.agriRecommendation.create({
      data: { id: newId(), code: newCode('RECO'), ...body, districtId, approvalStatus: 'DRAFT', createdById: req.user?.userId, ...provenanceFrom(farmer) },
    });
    await logActivity(null, req, { entityType: 'recommendation', entityId: row.id, districtId, action: 'DRAFTED', toStatus: 'DRAFT' });
    res.status(201).json({ success: true, data: row });
  })
);

opsRouter.patch(
  '/recommendations/:id/approval',
  requirePermission('agriculture.create', 'agriculture.approve'),
  h(async (req, res) => {
    const r = await prisma.agriRecommendation.findUnique({ where: { id: req.params.id } });
    if (!r) throw new AppError('Recommendation not found.', 404);
    assertDistrict(scopeOf(req), r.districtId);
    assertEnvironment(req, r.dataEnvironment);
    const body = z
      .object({ approvalStatus: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED']), rejectionReason: z.string().max(1000).optional() })
      .parse(req.body);
    assertTransition('recommendation', r.approvalStatus, body.approvalStatus);
    if (['APPROVED', 'REJECTED'].includes(body.approvalStatus) && !can(req, 'agriculture.approve')) throw new AppError('Approval requires agriculture.approve.', 403);
    if (body.approvalStatus === 'APPROVED') {
      if (!r.referenceSource) throw new AppError('Add the validated agronomic source / label reference before approval.', 422);
      if (r.createdById && r.createdById === req.user?.userId && req.user?.staffRole !== 'SUPER_ADMIN') {
        throw new AppError('Separation of duties: a recommendation must be approved by someone other than its author.', 403);
      }
    }
    if (body.approvalStatus === 'REJECTED' && !body.rejectionReason) throw new AppError('Give a reason for rejection.', 422);
    const updated = await prisma.agriRecommendation.update({
      where: { id: r.id },
      data: {
        approvalStatus: body.approvalStatus,
        ...(body.approvalStatus === 'APPROVED' ? { approvedById: req.user?.userId, approvedAt: new Date() } : {}),
        ...(body.approvalStatus === 'REJECTED' ? { rejectionReason: body.rejectionReason } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'recommendation', entityId: r.id, districtId: r.districtId, action: 'APPROVAL', fromStatus: r.approvalStatus, toStatus: body.approvalStatus, note: body.rejectionReason });
    res.json({ success: true, data: updated });
  })
);

// =============================================================================
// Field visits
// =============================================================================

opsRouter.get(
  '/field-visits',
  requirePermission('field_visits.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const me = expertScopeId(req, 'field_visits');
    const when = str(q.when);
    const today = new Date(new Date().toISOString().slice(0, 10));
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...(str(q.assignedExpertId) ? { assignedExpertId: str(q.assignedExpertId) } : {}),
      ...(str(q.assignedStaffId) ? { assignedStaffId: str(q.assignedStaffId) } : {}),
      ...(q.awaitingExpertFollowUp === 'true' ? { awaitingExpertFollowUp: true } : {}),
      ...(when === 'upcoming' ? { scheduledDate: { gte: today }, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] } } : {}),
      ...(when === 'past' ? { scheduledDate: { lt: today } } : {}),
      ...(me ? { OR: [{ assignedExpertId: me }, { assignedExpertId: null }] } : {}),
      ...dateRange(q, 'scheduledDate'),
    };
    const [total, rows] = await Promise.all([
      prisma.fieldVisit.count({ where }),
      prisma.fieldVisit.findMany({
        where, skip, take, orderBy: { scheduledDate: when === 'upcoming' ? 'asc' : 'desc' },
        include: { farmer: { select: { id: true, name: true, farmerCode: true } } },
      }),
    ]);
    const expertIds = [...new Set(rows.map((r) => r.assignedExpertId).filter(Boolean))] as string[];
    const experts = await prisma.expert.findMany({ where: { id: { in: expertIds } }, select: { id: true, name: true } });
    const em = new Map(experts.map((e) => [e.id, e]));
    res.json(await listResult(req, rows.map((r) => ({ ...r, assignedExpert: r.assignedExpertId ? em.get(r.assignedExpertId) ?? null : null })), total));
  })
);

opsRouter.post(
  '/field-visits',
  requirePermission('field_visits.create'),
  h(async (req, res) => {
    const body = z
      .object({
        farmerId: z.string().min(1),
        farmId: z.string().optional().nullable(),
        advisoryCaseId: z.string().optional().nullable(),
        purpose: z.string().trim().min(4).max(300),
        scheduledDate: z.string().date(),
        assignedExpertId: z.string().optional().nullable(),
        assignedStaffId: z.string().optional().nullable(),
      })
      .parse(req.body);
    const farmer = await loadFarmer(req, body.farmerId);
    const farm = body.farmId ? await loadFarm(req, body.farmId) : await prisma.farm.findFirst({ where: { farmerId: farmer.id } });
    if (!farm) throw new AppError('Farmer has no registered farm to visit.', 422);
    if (farm.farmerId !== farmer.id) throw new AppError('Farm does not belong to this farmer.', 422);
    assertDistrict(scopeOf(req), farm.districtId);
    if (body.advisoryCaseId) {
      const c = await loadCase(req, body.advisoryCaseId);
      if (c.farmerId !== farmer.id) throw new AppError('Advisory case belongs to another farmer.', 422);
    }
    if (body.scheduledDate < new Date().toISOString().slice(0, 10)) throw new AppError('Scheduled date cannot be in the past.', 422);
    const assigning = Boolean(body.assignedExpertId || body.assignedStaffId);
    if ((body.assignedExpertId || body.assignedStaffId) && !can(req, 'field_visits.assign')) {
      // Experts may schedule a visit for themselves
      const me = expertScopeId(req, 'field_visits');
      if (!(me && body.assignedExpertId === me && !body.assignedStaffId)) throw new AppError('Assigning visits requires field_visits.assign.', 403);
    }
    const loc = { districtId: farm.districtId, mandalId: farm.mandalId, villageId: farm.villageId, dataEnvironment: farm.dataEnvironment };
    if (body.assignedExpertId) await validateExpert(body.assignedExpertId, loc);
    if (body.assignedStaffId) await validateStaff(body.assignedStaffId, farm.districtId);
    const row = await prisma.fieldVisit.create({
      data: {
        id: newId(), code: newCode('VISIT'), ...body, farmId: farm.id, districtId: farm.districtId, mandalId: farm.mandalId, villageId: farm.villageId,
        scheduledDate: new Date(body.scheduledDate), status: assigning ? 'ASSIGNED' : 'SCHEDULED', ...provenanceFrom(farm),
      },
    });
    await logActivity(null, req, { entityType: 'field_visit', entityId: row.id, districtId: row.districtId, action: 'SCHEDULED', toStatus: row.status });
    res.status(201).json({ success: true, data: row });
  })
);

async function loadVisit(req: FieldRequest, id: string) {
  const v = await prisma.fieldVisit.findUnique({ where: { id } });
  if (!v) throw new AppError('Field visit not found.', 404);
  assertDistrict(scopeOf(req), v.districtId);
  assertEnvironment(req, v.dataEnvironment);
  return v;
}

opsRouter.get(
  '/field-visits/:id',
  requirePermission('field_visits.view'),
  h(async (req, res) => {
    const v = await loadVisit(req, req.params.id);
    const me = expertScopeId(req, 'field_visits');
    if (me && v.assignedExpertId && v.assignedExpertId !== me) throw new AppError('Field visit not found.', 404);
    const [farmer, activity] = await Promise.all([
      prisma.farmer.findUnique({ where: { id: v.farmerId }, select: { id: true, name: true, farmerCode: true } }),
      prisma.opsActivityLog.findMany({ where: { entityType: 'field_visit', entityId: v.id }, orderBy: { createdAt: 'desc' } }),
    ]);
    const [withNames] = await withGeo([v]);
    res.json({ success: true, data: { ...withNames, farmer, activity } });
  })
);

opsRouter.patch(
  '/field-visits/:id/assign',
  requirePermission('field_visits.assign'),
  h(async (req, res) => {
    const v = await loadVisit(req, req.params.id);
    const body = z.object({ assignedExpertId: z.string().optional().nullable(), assignedStaffId: z.string().optional().nullable() }).parse(req.body);
    if (!body.assignedExpertId && !body.assignedStaffId) throw new AppError('Choose a staff member or expert.', 400);
    if (['COMPLETED', 'CANCELLED'].includes(v.status)) throw new AppError(`Cannot reassign a ${v.status} visit.`, 409);
    if (body.assignedExpertId) await validateExpert(body.assignedExpertId, v);
    if (body.assignedStaffId) await validateStaff(body.assignedStaffId, v.districtId);
    const toStatus = ['SCHEDULED', 'RESCHEDULED'].includes(v.status) ? 'ASSIGNED' : v.status;
    const updated = await prisma.fieldVisit.update({
      where: { id: v.id },
      data: {
        status: toStatus,
        ...(body.assignedExpertId !== undefined ? { assignedExpertId: body.assignedExpertId } : {}),
        ...(body.assignedStaffId !== undefined ? { assignedStaffId: body.assignedStaffId } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'field_visit', entityId: v.id, districtId: v.districtId, action: 'ASSIGNED', fromStatus: v.status, toStatus });
    res.json({ success: true, data: updated });
  })
);

const visitReport = z.object({
  status: z.enum(['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED', 'CANCELLED']).optional(),
  scheduledDate: z.string().date().optional(),
  actualVisitDate: z.string().date().optional().nullable(),
  observations: z.string().max(4000).optional().nullable(),
  cropCondition: z.string().max(1000).optional().nullable(),
  soilObservations: z.string().max(1000).optional().nullable(),
  farmerRequirements: z.string().max(1000).optional().nullable(),
  recommendations: z.string().max(2000).optional().nullable(),
  followUpDate: z.string().date().optional().nullable(),
  nextAction: z.string().max(500).optional().nullable(),
  awaitingExpertFollowUp: z.boolean().optional(),
  note: z.string().max(1000).optional(),
});

const updateVisit = h(async (req, res) => {
  const v = await loadVisit(req, req.params.id);
  const me = expertScopeId(req, 'field_visits');
  if (me && v.assignedExpertId && v.assignedExpertId !== me) throw new AppError('This visit is assigned to another expert.', 403);
  const { note, ...body } = visitReport.parse(req.body);
  if (body.status && body.status !== v.status) assertTransition('visit', v.status, body.status);
  const target = body.status ?? v.status;
  if (target === 'RESCHEDULED' && !body.scheduledDate) throw new AppError('Provide the new scheduled date.', 422);
  if (target === 'COMPLETED') {
    if (!(body.actualVisitDate ?? v.actualVisitDate)) throw new AppError('Record the actual visit date to complete the visit.', 422);
    if (!(body.observations ?? v.observations)) throw new AppError('Record observations to complete the visit.', 422);
  }
  if (body.actualVisitDate && body.actualVisitDate > new Date().toISOString().slice(0, 10)) throw new AppError('Actual visit date cannot be in the future.', 422);
  const dates = Object.fromEntries(
    (['scheduledDate', 'actualVisitDate', 'followUpDate'] as const)
      .filter((k) => body[k] !== undefined)
      .map((k) => [k, body[k] ? new Date(body[k] as string) : null])
  );
  const updated = await prisma.fieldVisit.update({ where: { id: v.id }, data: { ...body, ...dates } });
  await logActivity(null, req, {
    entityType: 'field_visit', entityId: v.id, districtId: v.districtId,
    action: body.status && body.status !== v.status ? 'STATUS_CHANGED' : 'REPORT_UPDATED', fromStatus: v.status, toStatus: target, note,
  });
  res.json({ success: true, data: updated });
});
opsRouter.patch('/field-visits/:id', requirePermission('field_visits.edit'), updateVisit);
opsRouter.patch('/field-visits/:id/status', requirePermission('field_visits.edit'), updateVisit);

// =============================================================================
// Support tickets & communication history
// =============================================================================

opsRouter.get(
  '/support-tickets',
  requirePermission('support.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const search = str(q.search);
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.priority) ? { priority: str(q.priority) } : {}),
      ...(str(q.category) ? { category: str(q.category) } : {}),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...(str(q.assignedStaffId) ? { assignedStaffId: str(q.assignedStaffId) } : {}),
      ...(search ? { OR: [{ code: { contains: search, mode: 'insensitive' } }, { subject: { contains: search, mode: 'insensitive' } }] } : {}),
      ...dateRange(q, 'createdAt'),
    };
    const [total, rows] = await Promise.all([
      prisma.supportTicket.count({ where }),
      prisma.supportTicket.findMany({ where, skip, take, orderBy: { updatedAt: 'desc' }, include: { farmer: { select: { id: true, name: true, farmerCode: true } } } }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

opsRouter.get(
  '/support-tickets/:id',
  requirePermission('support.view'),
  h(async (req, res) => {
    const t = await prisma.supportTicket.findUnique({ where: { id: req.params.id }, include: { farmer: { select: { id: true, name: true, farmerCode: true, languageCode: true, preferredChannel: true } } } });
    if (!t) throw new AppError('Ticket not found.', 404);
    assertDistrict(scopeOf(req), t.districtId);
    assertEnvironment(req, t.dataEnvironment);
    const activity = await prisma.opsActivityLog.findMany({ where: { entityType: 'support_ticket', entityId: t.id }, orderBy: { createdAt: 'asc' } });
    const [withNames] = await withGeo([t]);
    res.json({ success: true, data: { ...withNames, activity, contactActionsEnabled: t.dataEnvironment === 'PRODUCTION' } });
  })
);

opsRouter.post(
  '/support-tickets',
  requirePermission('support.create'),
  h(async (req, res) => {
    const body = z
      .object({
        farmerId: z.string().min(1),
        category: z.string().min(2).max(40),
        subject: z.string().trim().min(4).max(160),
        description: z.string().max(4000).optional().nullable(),
        priority: z.enum(PRIORITIES).default('MEDIUM'),
        channel: z.string().max(20).optional().nullable(),
        relatedType: z.string().max(40).optional().nullable(),
        relatedId: z.string().max(80).optional().nullable(),
      })
      .parse(req.body);
    const farmer = await loadFarmer(req, body.farmerId);
    if (!farmer.districtId) throw new AppError('Farmer has no district.', 422);
    const cat = await prisma.agriMasterValue.findUnique({ where: { listKey_value: { listKey: 'SUPPORT_CATEGORY', value: body.category } } });
    if (!cat) throw new AppError('Unknown support category.', 422);
    const row = await prisma.supportTicket.create({
      data: {
        id: newId(), code: newCode('TKT'), ...body, districtId: farmer.districtId, mandalId: farmer.mandalId, villageId: farmer.villageId,
        status: 'OPEN', ...provenanceFrom(farmer),
      },
    });
    await logActivity(null, req, { entityType: 'support_ticket', entityId: row.id, districtId: row.districtId, action: 'CREATED', toStatus: 'OPEN', channel: body.channel });
    res.status(201).json({ success: true, data: row });
  })
);

async function loadTicket(req: FieldRequest, id: string) {
  const t = await prisma.supportTicket.findUnique({ where: { id } });
  if (!t) throw new AppError('Ticket not found.', 404);
  assertDistrict(scopeOf(req), t.districtId);
  assertEnvironment(req, t.dataEnvironment);
  return t;
}

opsRouter.patch(
  '/support-tickets/:id/assign',
  requirePermission('support.assign'),
  h(async (req, res) => {
    const t = await loadTicket(req, req.params.id);
    const { staffId } = z.object({ staffId: z.string().min(1) }).parse(req.body);
    await validateStaff(staffId, t.districtId);
    if (['RESOLVED', 'CLOSED'].includes(t.status)) throw new AppError(`Cannot assign a ${t.status} ticket.`, 409);
    const toStatus = t.status === 'OPEN' ? 'ASSIGNED' : t.status;
    const updated = await prisma.supportTicket.update({ where: { id: t.id }, data: { assignedStaffId: staffId, status: toStatus } });
    await logActivity(null, req, { entityType: 'support_ticket', entityId: t.id, districtId: t.districtId, action: 'ASSIGNED', fromStatus: t.status, toStatus, note: staffId });
    res.json({ success: true, data: updated });
  })
);

opsRouter.patch(
  '/support-tickets/:id/status',
  requirePermission('support.edit'),
  h(async (req, res) => {
    const t = await loadTicket(req, req.params.id);
    const body = z
      .object({
        status: z.enum(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED', 'CLOSED']),
        resolutionNotes: z.string().max(4000).optional().nullable(),
        note: z.string().max(2000).optional(),
      })
      .parse(req.body);
    assertTransition('ticket', t.status, body.status);
    if (body.status === 'RESOLVED' && !(body.resolutionNotes ?? t.resolutionNotes)) throw new AppError('Add resolution notes before resolving.', 422);
    const updated = await prisma.supportTicket.update({
      where: { id: t.id },
      data: {
        status: body.status,
        ...(body.resolutionNotes !== undefined ? { resolutionNotes: body.resolutionNotes } : {}),
        ...(body.status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'support_ticket', entityId: t.id, districtId: t.districtId, action: 'STATUS_CHANGED', fromStatus: t.status, toStatus: body.status, note: body.note ?? body.resolutionNotes });
    res.json({ success: true, data: updated });
  })
);

opsRouter.post(
  '/support-tickets/:id/notes',
  requirePermission('support.edit'),
  h(async (req, res) => {
    const t = await loadTicket(req, req.params.id);
    const body = z
      .object({ note: z.string().trim().min(2).max(2000), channel: z.enum(['VOICE_CALL', 'WHATSAPP', 'SMS', 'APP', 'IN_PERSON', 'INTERNAL']).default('INTERNAL') })
      .parse(req.body);
    // Communication is only ever *logged* here; nothing is sent. Demo records never log a contact attempt.
    if (t.dataEnvironment !== 'PRODUCTION' && body.channel !== 'INTERNAL') {
      throw new AppError('Contact actions are disabled for synthetic demo records. Use an internal note.', 422);
    }
    await logActivity(null, req, { entityType: 'support_ticket', entityId: t.id, districtId: t.districtId, action: body.channel === 'INTERNAL' ? 'NOTE' : 'CONTACT_LOGGED', note: body.note, channel: body.channel });
    await prisma.supportTicket.update({ where: { id: t.id }, data: { updatedAt: new Date() } });
    res.status(201).json({ success: true });
  })
);

// =============================================================================
// Labour (district view, team assignment, status) & machinery bookings
// =============================================================================

opsRouter.get(
  '/labour-teams',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const where: any = {
      ...baseWhere(req),
      ...(str(q.availability) ? { availability: str(q.availability) } : {}),
      ...(str(q.skill) ? { skills: { has: str(q.skill) } } : {}),
      ...(str(q.search) ? { OR: [{ code: { contains: str(q.search), mode: 'insensitive' } }, { name: { contains: str(q.search), mode: 'insensitive' } }] } : {}),
    };
    const rows = await prisma.labourGroup.findMany({
      where, orderBy: { code: 'asc' },
      include: { capacityRecords: { orderBy: { periodStart: 'asc' } }, provider: { select: { verificationStatus: true, contactStatus: true } }, _count: { select: { assignedRequests: true } } },
    });
    res.json(await listResult(req, rows, rows.length));
  })
);

opsRouter.get(
  '/labour-requests',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.taskType) ? { taskType: str(q.taskType) } : {}),
      ...dateRange(q, 'preferredStartDate'),
    };
    const [total, rows] = await Promise.all([
      prisma.labourRequest.count({ where }),
      prisma.labourRequest.findMany({
        where, skip, take, orderBy: { submittedAt: 'desc' },
        include: { farmer: { select: { id: true, name: true, farmerCode: true } }, assignedGroup: { select: { id: true, code: true, name: true, workersCount: true } } },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

async function loadLabourRequest(req: FieldRequest, id: string) {
  const r = await prisma.labourRequest.findUnique({ where: { id } });
  if (!r) throw new AppError('Labour request not found.', 404);
  if (!canAccessDistrict(scopeOf(req), r.districtId)) throw new AppError('Labour request not found.', 404);
  assertEnvironment(req, r.dataEnvironment);
  return r;
}

opsRouter.patch(
  '/labour-requests/:id/assign-team',
  requirePermission('field_services.assign'),
  h(async (req, res) => {
    const r = await loadLabourRequest(req, req.params.id);
    const { labourGroupId } = z.object({ labourGroupId: z.string().min(1) }).parse(req.body);
    const g = await prisma.labourGroup.findUnique({ where: { id: labourGroupId } });
    if (!g) throw new AppError('Labour team not found.', 404);
    assertSameEnvironment(r, g, 'labour team');
    if (r.districtId && g.districtId && g.districtId !== r.districtId) throw new AppError('Team does not serve this district.', 422);
    if (g.status === 'INACTIVE' || ['UNAVAILABLE', 'TEMPORARILY_INACTIVE'].includes(g.availability ?? '')) throw new AppError('This team is not available.', 422);
    if (g.workersCount < r.labourersRequired) throw new AppError(`Team has ${g.workersCount} workers; request needs ${r.labourersRequired}.`, 422);
    assertTransition('labour', r.status, 'LABOURERS_ASSIGNED');
    const updated = await prisma.labourRequest.update({ where: { id: r.id }, data: { assignedGroupId: g.id, status: 'LABOURERS_ASSIGNED' } });
    await logActivity(null, req, { entityType: 'labour_request', entityId: r.id, districtId: r.districtId, action: 'TEAM_ASSIGNED', fromStatus: r.status, toStatus: 'LABOURERS_ASSIGNED', note: g.code });
    res.json({ success: true, data: updated });
  })
);

opsRouter.patch(
  '/labour-requests/:id/status',
  requirePermission('field_services.update_status'),
  h(async (req, res) => {
    const r = await loadLabourRequest(req, req.params.id);
    const body = z
      .object({ status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']), note: z.string().max(1000).optional() })
      .parse(req.body);
    assertTransition('labour', r.status, body.status);
    if (['IN_PROGRESS', 'COMPLETED'].includes(body.status) && !r.assignedGroupId) throw new AppError('Assign a labour team first.', 422);
    const updated = await prisma.labourRequest.update({ where: { id: r.id }, data: { status: body.status as any } });
    await logActivity(null, req, { entityType: 'labour_request', entityId: r.id, districtId: r.districtId, action: 'STATUS_CHANGED', fromStatus: r.status, toStatus: body.status, note: body.note });
    res.json({ success: true, data: updated });
  })
);

opsRouter.get(
  '/machinery',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.category) ? { category: str(q.category) } : {}),
      ...(str(q.search) ? { OR: [{ code: { contains: str(q.search), mode: 'insensitive' } }, { name: { contains: str(q.search), mode: 'insensitive' } }] } : {}),
    };
    const rows = await prisma.machineryAsset.findMany({
      where, orderBy: { code: 'asc' },
      include: { provider: { select: { id: true, code: true, displayName: true, verificationStatus: true, contactStatus: true } }, _count: { select: { bookings: true } } },
    });
    res.json(await listResult(req, rows, rows.length));
  })
);

opsRouter.get(
  '/machinery-bookings',
  requirePermission('field_services.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const { skip, take } = paging(q);
    const where: any = {
      ...baseWhere(req),
      ...statusFilter(q),
      ...(str(q.machineCategory) ? { machineCategory: str(q.machineCategory) } : {}),
      ...(str(q.farmerId) ? { farmerId: str(q.farmerId) } : {}),
      ...dateRange(q, 'requestedDate'),
    };
    const [total, rows] = await Promise.all([
      prisma.machineryBooking.count({ where }),
      prisma.machineryBooking.findMany({
        where, skip, take, orderBy: { requestedDate: 'desc' },
        include: {
          farmer: { select: { id: true, name: true, farmerCode: true } },
          machinery: { select: { id: true, code: true, name: true, category: true, rate: true, rateUnit: true } },
          provider: { select: { id: true, code: true, displayName: true } },
        },
      }),
    ]);
    res.json(await listResult(req, rows, total));
  })
);

opsRouter.post(
  '/machinery-bookings',
  requirePermission('field_services.create'),
  h(async (req, res) => {
    const body = z
      .object({
        farmerId: z.string().min(1),
        farmId: z.string().optional().nullable(),
        machineCategory: z.string().min(2).max(40),
        serviceRequired: z.string().trim().min(3).max(200),
        requestedDate: z.string().date(),
        durationValue: z.number().positive().max(1000).optional().nullable(),
        durationUnit: z.enum(['HOURS', 'DAYS', 'ACRES']).optional().nullable(),
        farmAreaAcres: z.number().positive().max(10000).optional().nullable(),
        notes: z.string().max(1000).optional().nullable(),
      })
      .parse(req.body);
    const farmer = await loadFarmer(req, body.farmerId);
    const farm = body.farmId ? await loadFarm(req, body.farmId) : await prisma.farm.findFirst({ where: { farmerId: farmer.id } });
    if (!farm || farm.farmerId !== farmer.id) throw new AppError('Choose one of the farmer’s farms.', 422);
    const cat = await prisma.agriMasterValue.findUnique({ where: { listKey_value: { listKey: 'MACHINERY_CATEGORY', value: body.machineCategory } } });
    if (!cat) throw new AppError('Unknown machinery category.', 422);
    if (body.requestedDate < new Date().toISOString().slice(0, 10)) throw new AppError('Requested date cannot be in the past.', 422);
    const dup = await prisma.machineryBooking.findFirst({
      where: { farmerId: farmer.id, farmId: farm.id, machineCategory: body.machineCategory, requestedDate: new Date(body.requestedDate), status: { notIn: ['CANCELLED', 'REJECTED', 'COMPLETED'] } },
    });
    if (dup) throw new AppError(`A matching booking already exists (${dup.code}).`, 409);
    const row = await prisma.machineryBooking.create({
      data: {
        id: newId(), code: newCode('MBK'), ...body, requestedDate: new Date(body.requestedDate), farmId: farm.id,
        districtId: farm.districtId, mandalId: farm.mandalId, villageId: farm.villageId, status: 'REQUESTED', ...provenanceFrom(farm),
      },
    });
    await logActivity(null, req, { entityType: 'machinery_booking', entityId: row.id, districtId: row.districtId, action: 'CREATED', toStatus: 'REQUESTED' });
    res.status(201).json({ success: true, data: row });
  })
);

async function loadBooking(req: FieldRequest, id: string) {
  const b = await prisma.machineryBooking.findUnique({ where: { id } });
  if (!b) throw new AppError('Booking not found.', 404);
  assertDistrict(scopeOf(req), b.districtId);
  assertEnvironment(req, b.dataEnvironment);
  return b;
}

opsRouter.patch(
  '/machinery-bookings/:id/assign',
  requirePermission('field_services.assign'),
  h(async (req, res) => {
    const b = await loadBooking(req, req.params.id);
    const { machineryId } = z.object({ machineryId: z.string().min(1) }).parse(req.body);
    const m = await prisma.machineryAsset.findUnique({ where: { id: machineryId } });
    if (!m) throw new AppError('Machine not found.', 404);
    assertSameEnvironment(b, m, 'machine');
    if (m.districtId && m.districtId !== b.districtId) throw new AppError('Machine does not serve this district.', 422);
    if (m.category !== b.machineCategory) throw new AppError(`Booking needs a ${b.machineCategory}; this machine is a ${m.category}.`, 422);
    if (m.status !== 'AVAILABLE' || m.listingStatus !== 'PUBLISHED') throw new AppError('This machine is not available for booking.', 422);
    assertTransition('booking', b.status, 'ASSIGNED');
    const qty = b.durationValue ?? (b.durationUnit === 'ACRES' ? b.farmAreaAcres : null);
    const unitMatches =
      (m.rateUnit === 'per Hour' && b.durationUnit === 'HOURS') || (m.rateUnit === 'per Day' && b.durationUnit === 'DAYS') || (m.rateUnit === 'per Acre' && b.durationUnit === 'ACRES');
    const expectedCost = qty && unitMatches ? Math.round(qty * m.rate) : b.expectedCost;
    const updated = await prisma.machineryBooking.update({
      where: { id: b.id },
      data: { machineryId: m.id, providerId: m.providerId, status: 'ASSIGNED', assignedById: req.user?.userId, expectedCost },
    });
    await logActivity(null, req, { entityType: 'machinery_booking', entityId: b.id, districtId: b.districtId, action: 'MACHINE_ASSIGNED', fromStatus: b.status, toStatus: 'ASSIGNED', note: m.code });
    res.json({ success: true, data: updated });
  })
);

opsRouter.patch(
  '/machinery-bookings/:id/status',
  requirePermission('field_services.update_status'),
  h(async (req, res) => {
    const b = await loadBooking(req, req.params.id);
    const body = z
      .object({
        status: z.enum(['REQUESTED', 'UNDER_REVIEW', 'ASSIGNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED']),
        cancelReason: z.string().max(500).optional(),
        note: z.string().max(1000).optional(),
      })
      .parse(req.body);
    assertTransition('booking', b.status, body.status);
    if (['ASSIGNED', 'CONFIRMED'].includes(body.status) && !b.machineryId) throw new AppError('Assign a machine first.', 422);
    if (['CANCELLED', 'REJECTED'].includes(body.status) && !body.cancelReason) throw new AppError('Give a reason.', 422);
    const updated = await prisma.machineryBooking.update({
      where: { id: b.id },
      data: {
        status: body.status,
        ...(body.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
        ...(body.cancelReason ? { cancelReason: body.cancelReason } : {}),
      },
    });
    await logActivity(null, req, { entityType: 'machinery_booking', entityId: b.id, districtId: b.districtId, action: 'STATUS_CHANGED', fromStatus: b.status, toStatus: body.status, note: body.note ?? body.cancelReason });
    res.json({ success: true, data: updated });
  })
);

// =============================================================================
// Directory: providers, experts, products; activity
// =============================================================================

opsRouter.get(
  '/providers',
  requirePermission('field_services.view', 'procurement.view', 'experts.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const where: any = {
      ...baseWhere(req),
      ...(str(q.providerType) ? { providerType: str(q.providerType) } : {}),
      ...(str(q.verificationStatus) ? { verificationStatus: str(q.verificationStatus) } : {}),
    };
    const rows = await prisma.serviceProvider.findMany({ where, orderBy: [{ providerType: 'asc' }, { code: 'asc' }], include: { _count: { select: { machinery: true, labourGroups: true } } } });
    res.json(await listResult(req, rows, rows.length));
  })
);

opsRouter.get(
  '/experts',
  requirePermission('experts.view', 'service_requests.assign', 'field_visits.assign'),
  h(async (req, res) => {
    const q = req.query as Q;
    const scope = scopeOf(req);
    const districtId = str(q.districtId);
    const env = envOf(req);
    const profiles = await prisma.expertProfile.findMany({
      where: { dataEnvironment: env, ...districtWhere(scope, districtId) },
      include: { expert: { select: { id: true, name: true, specialization: true, isActive: true, isAvailable: true, dataEnvironment: true } } },
      orderBy: { code: 'asc' },
    });
    // Production staff experts assigned to the district (no expert_profiles row yet)
    const staffExperts =
      env === 'PRODUCTION'
        ? await prisma.expert.findMany({
            where: {
              dataEnvironment: 'PRODUCTION', isActive: true, districtProfiles: { none: {} },
              id: {
                in: (await prisma.districtStaffAssignment.findMany({ where: { accountType: 'EXPERT', ...districtWhere(scope, districtId) }, select: { staffId: true } })).map((a) => a.staffId),
              },
            },
            select: { id: true, name: true, specialization: true, isActive: true, isAvailable: true, dataEnvironment: true },
          })
        : [];
    const g = await geo();
    const [openCases, upcoming] = await Promise.all([
      prisma.advisoryCase.groupBy({ by: ['assignedExpertId'], where: { dataEnvironment: env, status: { notIn: ['RESOLVED', 'CLOSED'] }, assignedExpertId: { not: null } }, _count: { _all: true } }),
      prisma.fieldVisit.groupBy({ by: ['assignedExpertId'], where: { dataEnvironment: env, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, assignedExpertId: { not: null } }, _count: { _all: true } }),
    ]);
    const load = (rows: any[], id: string) => rows.find((r) => r.assignedExpertId === id)?._count._all ?? 0;
    res.json({
      success: true,
      data: [
        ...profiles.map((p) => ({
          ...p.expert, profileCode: p.code, districtId: p.districtId, experienceCategory: p.experienceCategory, supportedCrops: p.supportedCrops,
          supportedMandals: p.supportedMandalIds.map((m) => g.mandals.get(m)?.name ?? m), languages: p.languages, consultationTypes: p.consultationTypes,
          availability: p.availability, verificationStatus: p.verificationStatus, openCases: load(openCases, p.expertId), upcomingVisits: load(upcoming, p.expertId),
        })),
        ...staffExperts.map((e) => ({ ...e, profileCode: null, verificationStatus: 'STAFF_ACCOUNT', openCases: load(openCases, e.id), upcomingVisits: load(upcoming, e.id) })),
      ],
      meta: { dataEnvironment: env },
    });
  })
);

opsRouter.get(
  '/products',
  requirePermission('products.view', 'agriculture.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const env = envOf(req);
    const search = str(q.search);
    const category = str(q.category);
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "id", "sku", "name", "brand", "category", "productType", "nutrientComposition", "grade", "packagingSize", "unit", "mrp", "price",
              "stockQuantity", "stockUnit", "availableDistrictIds", "productStatus", "labelReference", "supplierProviderId", "dataEnvironment", "sourceType", "sourceReference"
         FROM "product_catalog"
        WHERE "dataEnvironment" = $1
          AND ($2::text IS NULL OR "category"::text = $2)
          AND ($3::text IS NULL OR "name" ILIKE '%' || $3 || '%' OR "sku" ILIKE '%' || $3 || '%')
        ORDER BY "category", "name" LIMIT 500`,
      env, category ?? null, search ?? null
    );
    res.json({ success: true, data: rows, meta: { total: rows.length, dataEnvironment: env } });
  })
);

opsRouter.get(
  '/activity',
  requirePermission('farmers.view', 'agriculture.view', 'field_visits.view', 'support.view', 'field_services.view', 'procurement.view'),
  h(async (req, res) => {
    const q = req.query as Q;
    const entityType = str(q.entityType);
    const entityId = str(q.entityId);
    if (!entityType || !entityId) throw new AppError('Provide entityType and entityId.', 400);
    const rows = await prisma.opsActivityLog.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'desc' }, take: 100 });
    if (rows.some((r) => r.districtId && !canAccessDistrict(scopeOf(req), r.districtId))) throw new AppError('Not found.', 404);
    res.json({ success: true, data: rows });
  })
);
