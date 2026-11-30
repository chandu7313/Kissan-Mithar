import crypto from 'crypto';
import { NextFunction, Response } from 'express';
import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import { effectivePermissions } from '../../middleware/rbac.js';
import { FieldRequest } from '../../middleware/auth.js';
import {
  canAccessDistrict,
  DataEnvironment,
  DATA_ENVIRONMENT_HEADER,
  dataScopeFor,
  DistrictScope,
  isCompanyWideRole,
  parseDataEnvironment,
  parseDistrictScope,
} from '../../rbac/catalog.js';

/**
 * District-operations request context.
 *
 * Authorization chain for every endpoint in this module:
 *   AUTHENTICATION (requireAuth)  →  PERMISSION (gateway route policy + requirePermission)
 *   →  DISTRICT SCOPE (scopeOf / assertDistrict)  →  RESOURCE SCOPE (expert assignment)
 *   →  ACTION (state-machine validated transition)
 *
 * The district scope is only trusted from HMAC-verified gateway headers. A
 * direct (non-gateway) staff call gets company-wide scope only for a
 * company-wide role in its verified token, otherwise no districts (fail closed).
 */

export type Handler = (req: FieldRequest, res: Response) => Promise<unknown>;
export const h = (fn: Handler) => (req: FieldRequest, res: Response, next: NextFunction) => fn(req, res).catch(next);

export function scopeOf(req: FieldRequest): DistrictScope {
  if (req.callerService) return parseDistrictScope(req.headers['x-user-districts'] as string | undefined);
  return isCompanyWideRole(req.user?.staffRole) ? '*' : [];
}

export const envOf = (req: FieldRequest): DataEnvironment => parseDataEnvironment(req.headers[DATA_ENVIRONMENT_HEADER]);

export const permsOf = (req: FieldRequest) => new Set(effectivePermissions(req.user));
export const can = (req: FieldRequest, perm: string) => permsOf(req).has(perm);

/** Agriculture Experts (data scope 'assigned') only see / change their own or unassigned work. */
export function expertScopeId(req: FieldRequest, module: string): string | null {
  const role = req.user?.staffRole ?? (req.user?.role === 'EXPERT' ? 'AGRONOMY_EXPERT' : null);
  if (dataScopeFor(role, module) !== 'assigned') return null;
  return req.user?.expertId || req.user?.userId || null;
}

/** Prisma filter for tables whose districtId is NOT NULL (new district-owned tables). */
export function districtWhere(scope: DistrictScope, requested?: string | null): Record<string, unknown> {
  if (requested) {
    if (!canAccessDistrict(scope, requested)) throw new AppError('You do not have access to this district.', 403);
    return { districtId: requested };
  }
  return scope === '*' ? {} : { districtId: { in: scope } };
}

export function assertDistrict(scope: DistrictScope, districtId: string | null | undefined) {
  // New district-owned records always carry a district; deny when it is outside the caller's scope
  if (!districtId || !canAccessDistrict(scope, districtId)) {
    throw new AppError('Record not found.', 404); // do not reveal records from other districts
  }
}

/** Records of another data environment are invisible to the current view. */
export function assertEnvironment(req: FieldRequest, recordEnv: string) {
  if (recordEnv !== envOf(req)) throw new AppError('Record not found.', 404);
}

export function newId() {
  return crypto.randomUUID();
}

export function newCode(prefix: string) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function paging(q: Record<string, unknown>) {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 50));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export const str = (v: unknown) => (typeof v === 'string' && v.trim() && v !== 'ALL' ? v.trim() : undefined);

export function dateRange(q: Record<string, unknown>, field: string) {
  const from = str(q.from);
  const to = str(q.to);
  if (!from && !to) return {};
  const range: Record<string, Date> = {};
  if (from) range.gte = new Date(`${from}T00:00:00+05:30`);
  if (to) range.lte = new Date(`${to}T23:59:59+05:30`);
  return { [field]: range };
}

// ---------------------------------------------------------------------------
// Provenance: new records inherit the environment of the farmer they belong to
// ---------------------------------------------------------------------------

export interface Provenance {
  dataEnvironment: string;
  demoBatchId: string | null;
  sourceType: string;
}

export function provenanceFrom(parent: { dataEnvironment: string; demoBatchId: string | null }): Provenance {
  return {
    dataEnvironment: parent.dataEnvironment,
    demoBatchId: parent.demoBatchId,
    sourceType: parent.dataEnvironment === 'PRODUCTION' ? 'USER_SUBMITTED_DATA' : 'SYNTHETIC_DEMO_DATA',
  };
}

export function assertSameEnvironment(a: { dataEnvironment: string }, b: { dataEnvironment: string } | null | undefined, what: string) {
  if (b && a.dataEnvironment !== b.dataEnvironment) {
    throw new AppError(`Cannot link a ${a.dataEnvironment} record to a ${b.dataEnvironment} ${what}.`, 422);
  }
}

// ---------------------------------------------------------------------------
// Geography cache (small, read-mostly master data)
// ---------------------------------------------------------------------------

interface GeoCache {
  loadedAt: number;
  districts: Map<string, { id: string; name: string; operationalStatus: string }>;
  mandals: Map<string, { id: string; name: string; districtId: string }>;
  villages: Map<string, { id: string; name: string; mandalId: string; districtId: string; officialCode: string | null }>;
}
let geoCache: GeoCache | null = null;

export async function geo(): Promise<GeoCache> {
  if (geoCache && Date.now() - geoCache.loadedAt < 5 * 60_000) return geoCache;
  const [districts, mandals, villages] = await Promise.all([
    prisma.geoDistrict.findMany({ select: { id: true, name: true, operationalStatus: true } }),
    prisma.geoMandal.findMany({ select: { id: true, name: true, districtId: true } }),
    prisma.geoVillage.findMany({ select: { id: true, name: true, mandalId: true, districtId: true, officialCode: true } }),
  ]);
  geoCache = {
    loadedAt: Date.now(),
    districts: new Map(districts.map((d) => [d.id, d])),
    mandals: new Map(mandals.map((m) => [m.id, m])),
    villages: new Map(villages.map((v) => [v.id, v])),
  };
  return geoCache;
}

export const invalidateGeo = () => {
  geoCache = null;
};

/** Adds districtName / mandalName / villageName to rows that carry geo ids. */
export async function withGeo<T extends { districtId?: string | null; mandalId?: string | null; villageId?: string | null }>(rows: T[]) {
  const g = await geo();
  return rows.map((r) => ({
    ...r,
    districtName: r.districtId ? g.districts.get(r.districtId)?.name ?? null : null,
    mandalName: r.mandalId ? g.mandals.get(r.mandalId)?.name ?? null : null,
    villageName: r.villageId ? g.villages.get(r.villageId)?.name ?? null : null,
  }));
}

/** Validates that village ∈ mandal ∈ district and returns the resolved triple. */
export async function resolveVillage(villageId: string) {
  const g = await geo();
  const v = g.villages.get(villageId);
  if (!v) throw new AppError('Unknown village. Choose a village from the official master list.', 422);
  return { villageId: v.id, mandalId: v.mandalId, districtId: v.districtId };
}

// ---------------------------------------------------------------------------
// Workflow state machines (invalid transitions → 409)
// ---------------------------------------------------------------------------

export const TRANSITIONS: Record<string, Record<string, string[]>> = {
  advisory: {
    NEW: ['PENDING', 'ASSIGNED', 'CLOSED'],
    PENDING: ['ASSIGNED', 'WAITING_FOR_INFORMATION', 'CLOSED'],
    ASSIGNED: ['UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'PENDING'],
    UNDER_REVIEW: ['WAITING_FOR_INFORMATION', 'RESOLVED', 'ASSIGNED'],
    WAITING_FOR_INFORMATION: ['UNDER_REVIEW', 'ASSIGNED', 'CLOSED'],
    RESOLVED: ['CLOSED', 'UNDER_REVIEW'],
    CLOSED: [],
  },
  visit: {
    SCHEDULED: ['ASSIGNED', 'RESCHEDULED', 'CANCELLED'],
    ASSIGNED: ['IN_PROGRESS', 'RESCHEDULED', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED', 'RESCHEDULED'],
    RESCHEDULED: ['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
  },
  ticket: {
    OPEN: ['ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED'],
    ASSIGNED: ['IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED'],
    IN_PROGRESS: ['WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED'],
    WAITING_FOR_FARMER: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
    ESCALATED: ['IN_PROGRESS', 'RESOLVED'],
    RESOLVED: ['CLOSED', 'IN_PROGRESS'],
    CLOSED: [],
  },
  booking: {
    REQUESTED: ['UNDER_REVIEW', 'ASSIGNED', 'REJECTED', 'CANCELLED'],
    UNDER_REVIEW: ['ASSIGNED', 'REJECTED', 'CANCELLED'],
    ASSIGNED: ['CONFIRMED', 'UNDER_REVIEW', 'CANCELLED'],
    CONFIRMED: ['IN_PROGRESS', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED'],
    COMPLETED: [],
    CANCELLED: [],
    REJECTED: [],
  },
  // Existing LabourRequestStatus enum (see OPERATIONAL_WORKFLOWS.md for the PENDING/ASSIGNED/CONFIRMED mapping)
  labour: {
    SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'CANCELLED'],
    UNDER_REVIEW: ['APPROVED', 'LABOURERS_ASSIGNED', 'CANCELLED'],
    APPROVED: ['LABOURERS_ASSIGNED', 'CANCELLED'],
    LABOURERS_ASSIGNED: ['IN_PROGRESS', 'APPROVED', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
  },
  recommendation: {
    DRAFT: ['PENDING_APPROVAL'],
    PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'DRAFT'],
    REJECTED: ['DRAFT'],
    APPROVED: [],
  },
  soil: {
    PENDING_REVIEW: ['UNDER_REVIEW', 'REVIEWED', 'REJECTED'],
    UNDER_REVIEW: ['REVIEWED', 'REJECTED'],
    REVIEWED: [],
    REJECTED: ['UNDER_REVIEW'],
  },
  procurement: {
    SUBMITTED: ['TEAM_REVIEW', 'CANCELLED'],
    TEAM_REVIEW: ['BUYER_MATCHING', 'CANCELLED'],
    BUYER_MATCHING: ['PRICE_DISCUSSION', 'CANCELLED'],
    PRICE_DISCUSSION: ['FARMER_APPROVAL', 'BUYER_MATCHING', 'CANCELLED'],
    FARMER_APPROVAL: ['CONFIRMED', 'PRICE_DISCUSSION', 'CANCELLED'],
    CONFIRMED: ['FULFILMENT', 'CANCELLED'],
    FULFILMENT: ['COMPLETED'],
    COMPLETED: [],
    CANCELLED: [],
  },
};

export function assertTransition(machine: keyof typeof TRANSITIONS, from: string, to: string) {
  if (from === to) throw new AppError(`Already ${to}.`, 409);
  const allowed = TRANSITIONS[machine][from];
  if (!allowed) throw new AppError(`Unknown current status ${from}.`, 409);
  if (!allowed.includes(to)) {
    throw new AppError(`Invalid status change ${from} → ${to}. Allowed: ${allowed.join(', ') || 'none (final state)'}.`, 409);
  }
}

// ---------------------------------------------------------------------------
// Activity log (status changes, notes, contact attempts)
// ---------------------------------------------------------------------------

export async function logActivity(
  tx: any,
  req: FieldRequest,
  entry: { entityType: string; entityId: string; districtId?: string | null; action: string; fromStatus?: string | null; toStatus?: string | null; note?: string | null; channel?: string | null }
) {
  await (tx ?? prisma).opsActivityLog.create({
    data: {
      id: newId(),
      ...entry,
      actorId: req.user?.userId ?? null,
      actorRole: req.user?.staffRole ?? req.user?.role ?? null,
    },
  });
}
