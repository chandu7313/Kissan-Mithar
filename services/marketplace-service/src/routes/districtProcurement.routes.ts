import { NextFunction, Response, Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePermission, effectivePermissions } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { AuthenticatedRequest } from '../types/index.js';
import { canAccessDistrict, DATA_ENVIRONMENT_HEADER, parseDataEnvironment, parseDistrictScope } from '../rbac/catalog.js';

/**
 * /api/district-ops/procurement — district-scoped procurement desk (owner: marketplace-service).
 *
 * Farmer / seller requests are Agri Bazaar seller listings; the procurement
 * workflow position is `procurementStage`:
 *   SUBMITTED → TEAM_REVIEW → BUYER_MATCHING → PRICE_DISCUSSION → FARMER_APPROVAL
 *   → CONFIRMED → FULFILMENT → COMPLETED   (CANCELLED from any open stage)
 * Buyer requests are Agri Bazaar buyer requests. Nothing here creates a real
 * commitment; demo quantities and prices are illustrative.
 */
export const districtProcurementRouter = Router();
districtProcurementRouter.use(requireAuth);

type Req = AuthenticatedRequest & { callerService?: string };
const h = (fn: (req: Req, res: Response) => Promise<unknown>) => (req: Req, res: Response, next: NextFunction) => fn(req, res).catch(next);
const str = (v: unknown) => (typeof v === 'string' && v.trim() && v !== 'ALL' ? v.trim() : undefined);
const scopeOf = (req: Req) => (req.callerService ? parseDistrictScope(req.headers['x-user-districts'] as string) : []);
const envOf = (req: Req) => parseDataEnvironment(req.headers[DATA_ENVIRONMENT_HEADER]);

export const PROCUREMENT_STAGES = ['SUBMITTED', 'TEAM_REVIEW', 'BUYER_MATCHING', 'PRICE_DISCUSSION', 'FARMER_APPROVAL', 'CONFIRMED', 'FULFILMENT', 'COMPLETED', 'CANCELLED'] as const;
const FLOW: Record<string, string[]> = {
  SUBMITTED: ['TEAM_REVIEW', 'CANCELLED'],
  TEAM_REVIEW: ['BUYER_MATCHING', 'CANCELLED'],
  BUYER_MATCHING: ['PRICE_DISCUSSION', 'CANCELLED'],
  PRICE_DISCUSSION: ['FARMER_APPROVAL', 'BUYER_MATCHING', 'CANCELLED'],
  FARMER_APPROVAL: ['CONFIRMED', 'PRICE_DISCUSSION', 'CANCELLED'],
  CONFIRMED: ['FULFILMENT', 'CANCELLED'],
  FULFILMENT: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};
/** Keeps the public listing status consistent with the procurement stage. */
const LISTING_STATUS_FOR_STAGE: Record<string, 'ACTIVE' | 'IN_NEGOTIATION' | 'PROCURED' | 'INACTIVE'> = {
  SUBMITTED: 'ACTIVE', TEAM_REVIEW: 'ACTIVE', BUYER_MATCHING: 'ACTIVE', PRICE_DISCUSSION: 'IN_NEGOTIATION', FARMER_APPROVAL: 'IN_NEGOTIATION',
  CONFIRMED: 'IN_NEGOTIATION', FULFILMENT: 'IN_NEGOTIATION', COMPLETED: 'PROCURED', CANCELLED: 'INACTIVE',
};

function districtFilter(req: Req) {
  const scope = scopeOf(req);
  const requested = str(req.query.districtId);
  if (requested) {
    if (!canAccessDistrict(scope, requested)) throw new AppError('You do not have access to this district.', 403);
    return { districtId: requested };
  }
  return scope === '*' ? { districtId: { not: null } } : { districtId: { in: scope } };
}

districtProcurementRouter.get(
  '/',
  requirePermission('procurement.view', 'agri_bazaar.view'),
  h(async (req, res) => {
    const env = envOf(req);
    const d = districtFilter(req);
    const commodity = str(req.query.commodity);
    const stage = str(req.query.stage);
    const listingWhere: any = {
      dataEnvironment: env,
      ...d,
      ...(str(req.query.mandalId) ? { mandalId: str(req.query.mandalId) } : {}),
      ...(str(req.query.villageId) ? { villageId: str(req.query.villageId) } : {}),
      ...(commodity ? { productName: { equals: commodity, mode: 'insensitive' } } : {}),
      ...(stage ? { procurementStage: { in: stage.split(',') } } : { procurementStage: { not: null } }),
    };
    const requestWhere: any = { dataEnvironment: env, ...d, ...(commodity ? { productName: { equals: commodity, mode: 'insensitive' } } : {}) };
    const [listings, requests] = await Promise.all([
      prisma.agriProductListing.findMany({
        where: listingWhere,
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: { seller: { select: { id: true, name: true, farmerCode: true } } },
      }),
      prisma.agriProductRequest.findMany({
        where: requestWhere,
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { buyer: { select: { id: true, name: true, farmerCode: true } }, _count: { select: { matches: true } } },
      }),
    ]);
    // Commodity-wise open supply / demand (quantities are summed per unit to avoid mixing units)
    const byCommodity: Record<string, { commodity: string; unit: string; openSupply: number; openDemand: number; completed: number }> = {};
    const key = (c: string, u: string) => `${c.toLowerCase()}|${u}`;
    for (const l of listings) {
      const k = key(l.productName ?? 'Unknown', l.quantityUnit ?? '');
      const row = (byCommodity[k] ||= { commodity: l.productName ?? 'Unknown', unit: l.quantityUnit ?? '', openSupply: 0, openDemand: 0, completed: 0 });
      const qty = l.maxQuantity ?? l.minQuantity ?? 0;
      if (l.procurementStage === 'COMPLETED') row.completed += qty;
      else if (l.procurementStage !== 'CANCELLED') row.openSupply += qty;
    }
    for (const r of requests) {
      if (['DELIVERED', 'CANCELLED'].includes(r.status)) continue;
      const k = key(r.productName, r.quantityUnit);
      (byCommodity[k] ||= { commodity: r.productName, unit: r.quantityUnit, openSupply: 0, openDemand: 0, completed: 0 }).openDemand += r.requiredQuantity;
    }
    const byStage = Object.fromEntries(PROCUREMENT_STAGES.map((s) => [s, listings.filter((l) => l.procurementStage === s).length]));
    res.json({
      success: true,
      data: { sellerRequests: listings, buyerRequests: requests, byCommodity: Object.values(byCommodity), byStage },
      meta: { dataEnvironment: env, stages: PROCUREMENT_STAGES, illustrativeValues: env !== 'PRODUCTION' },
    });
  })
);

districtProcurementRouter.patch(
  '/listings/:id/stage',
  requirePermission('procurement.edit'),
  h(async (req, res) => {
    const body = z.object({ stage: z.enum(PROCUREMENT_STAGES), note: z.string().max(1000).optional() }).parse(req.body);
    const l = await prisma.agriProductListing.findUnique({ where: { id: req.params.id } });
    if (!l || !l.districtId || !canAccessDistrict(scopeOf(req), l.districtId) || l.dataEnvironment !== envOf(req)) {
      throw new AppError('Procurement request not found.', 404);
    }
    const from = l.procurementStage ?? 'SUBMITTED';
    if (from === body.stage) throw new AppError(`Already ${body.stage}.`, 409);
    if (!(FLOW[from] ?? []).includes(body.stage)) {
      throw new AppError(`Invalid stage change ${from} → ${body.stage}. Allowed: ${(FLOW[from] ?? []).join(', ') || 'none (final)'}.`, 409);
    }
    if (['CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(body.stage) && !effectivePermissions(req.user).includes('procurement.approve')) {
      throw new AppError('Confirming, completing or cancelling procurement requires procurement.approve.', 403);
    }
    const updated = await prisma.agriProductListing.update({
      where: { id: l.id },
      data: {
        procurementStage: body.stage,
        status: LISTING_STATUS_FOR_STAGE[body.stage],
        adminNotes: body.note ? `${l.adminNotes ? `${l.adminNotes}\n` : ''}[${new Date().toISOString().slice(0, 10)} ${body.stage}] ${body.note}` : l.adminNotes,
      },
    });
    await prisma.$executeRaw`INSERT INTO "ops_activity_logs" ("id", "entityType", "entityId", "districtId", "action", "fromStatus", "toStatus", "note", "actorId", "actorRole")
      VALUES (${crypto.randomUUID()}, 'procurement_listing', ${l.id}, ${l.districtId}, 'STAGE_CHANGED', ${from}, ${body.stage}, ${body.note ?? null}, ${req.user?.userId ?? null}, ${req.user?.staffRole ?? null})`;
    res.json({ success: true, data: updated });
  })
);
