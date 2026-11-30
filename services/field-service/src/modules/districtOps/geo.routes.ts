import { Router } from 'express';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { canAccessDistrict } from '../../rbac/catalog.js';
import { h, scopeOf, str } from './context.js';

/**
 * /api/geo — official geography master data (read-only, non-sensitive).
 * Writes happen only through the audited geo import (scripts/import-geo-master.ts)
 * or the founder-only district administration endpoints.
 */
export const geoRouter = Router();
geoRouter.use(requireAuth);

export const normalizeGeoName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

geoRouter.get(
  '/districts',
  h(async (req, res) => {
    const scope = scopeOf(req);
    const rows = await prisma.geoDistrict.findMany({
      orderBy: { name: 'asc' },
      include: { state: true, _count: { select: { mandals: true, villages: true } } },
    });
    res.json({
      success: true,
      data: rows.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        stateName: d.state.name,
        countryName: d.state.countryName,
        headquarters: d.headquarters,
        operationalStatus: d.operationalStatus,
        isOperational: ['ACTIVE_PILOT', 'ACTIVE'].includes(d.operationalStatus),
        mandalCount: d._count.mandals,
        villageCount: d._count.villages,
        inScope: canAccessDistrict(scope, d.id),
      })),
    });
  })
);

geoRouter.get(
  '/mandals',
  h(async (req, res) => {
    const districtId = str(req.query.districtId);
    const rows = await prisma.geoMandal.findMany({
      where: { ...(districtId ? { districtId } : {}), isActive: true },
      orderBy: { name: 'asc' },
      include: { _count: { select: { villages: true } } },
    });
    const aliases = await prisma.geoAlias.findMany({ where: { entityType: 'MANDAL', entityId: { in: rows.map((m) => m.id) } } });
    res.json({
      success: true,
      data: rows.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        districtId: m.districtId,
        villageCount: m._count.villages,
        villageListStatus: m.villageListStatus,
        sourceReference: m.sourceReference,
        verifiedAt: m.verifiedAt,
        aliases: aliases.filter((a) => a.entityId === m.id && a.source !== 'canonical').map((a) => ({ alias: a.alias, source: a.source })),
      })),
    });
  })
);

geoRouter.get(
  '/villages',
  h(async (req, res) => {
    const mandalId = str(req.query.mandalId);
    const districtId = str(req.query.districtId);
    const search = str(req.query.search);
    if (!mandalId && !districtId) throw new AppError('Provide mandalId or districtId.', 400);
    const rows = await prisma.geoVillage.findMany({
      where: {
        isActive: true,
        ...(mandalId ? { mandalId } : {}),
        ...(districtId ? { districtId } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ mandalId: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, officialCode: true, codeScheme: true, mandalId: true, districtId: true, sourceReference: true, verifiedAt: true },
    });
    res.json({ success: true, data: rows });
  })
);

/** Resolve a free-text place name (any published spelling) to the canonical record. */
geoRouter.get(
  '/resolve',
  h(async (req, res) => {
    const q = str(req.query.q);
    const type = (str(req.query.type) || 'MANDAL').toUpperCase();
    if (!q) throw new AppError('Provide q.', 400);
    if (!['MANDAL', 'VILLAGE'].includes(type)) throw new AppError('type must be MANDAL or VILLAGE.', 400);
    const norm = normalizeGeoName(q);
    let matches: Array<{ id: string; name: string; parentId: string }> = [];
    if (type === 'MANDAL') {
      const viaAlias = await prisma.geoAlias.findMany({ where: { entityType: 'MANDAL', normalizedAlias: norm } });
      const ids = [...new Set(viaAlias.map((a) => a.entityId))];
      const rows = await prisma.geoMandal.findMany({ where: { id: { in: ids } } });
      matches = rows.map((m) => ({ id: m.id, name: m.name, parentId: m.districtId }));
    } else {
      const mandalId = str(req.query.mandalId);
      const rows = await prisma.geoVillage.findMany({ where: mandalId ? { mandalId } : {}, select: { id: true, name: true, mandalId: true } });
      matches = rows.filter((v) => normalizeGeoName(v.name) === norm).map((v) => ({ id: v.id, name: v.name, parentId: v.mandalId }));
    }
    res.json({
      success: true,
      data: { query: q, type, status: matches.length === 1 ? 'RESOLVED' : matches.length ? 'AMBIGUOUS' : 'NOT_FOUND', matches },
    });
  })
);

geoRouter.get(
  '/master-values',
  h(async (req, res) => {
    const listKey = str(req.query.listKey);
    const rows = await prisma.agriMasterValue.findMany({
      where: { isActive: true, ...(listKey ? { listKey } : {}) },
      orderBy: [{ listKey: 'asc' }, { sortOrder: 'asc' }],
      select: { listKey: true, value: true, label: true, labelTe: true },
    });
    const grouped: Record<string, Array<{ value: string; label: string; labelTe: string | null }>> = {};
    for (const r of rows) (grouped[r.listKey] ||= []).push({ value: r.value, label: r.label, labelTe: r.labelTe });
    res.json({ success: true, data: grouped });
  })
);

geoRouter.get(
  '/crops',
  h(async (_req, res) => {
    const rows = await prisma.crop.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' } });
    res.json({ success: true, data: rows });
  })
);
