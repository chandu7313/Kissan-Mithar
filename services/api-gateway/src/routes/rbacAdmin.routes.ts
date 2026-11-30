import { NextFunction, Response, Router } from 'express';
import { authenticate, requireAnyPermission, requirePermission, requireStaff } from '../middleware/authorize.js';
import { AuthenticatedRequest } from '../types/index.js';
import { RbacAdminService } from '../services/rbacAdmin.service.js';
import { recordAudit } from '../rbac/audit.js';
import { AuditEntry } from '../rbac/repository.js';

/**
 * /api/admin/rbac — role & permission administration.
 * Every route authenticates against the database and checks granular
 * permissions; the service layer adds escalation / self-modification /
 * last-founder protections.
 */
const router = Router();
router.use(authenticate, requireStaff);

type Handler = (req: AuthenticatedRequest, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
  fn(req, res).catch(next);
const auditor = (req: AuthenticatedRequest) => (entry: AuditEntry) => recordAudit(req, entry);

router.get(
  '/catalog',
  requireAnyPermission('roles.view', 'users.view'),
  h(async (_req, res) => res.json({ success: true, data: RbacAdminService.catalog() }))
);

router.get(
  '/roles',
  requirePermission('roles.view'),
  h(async (req, res) => res.json({ success: true, data: await RbacAdminService.listRoles(req.principal!) }))
);

router.put(
  '/roles/:roleKey/permissions',
  requirePermission('permissions.manage'),
  h(async (req, res) => {
    const data = await RbacAdminService.setRolePermissions(req.principal!, req.params.roleKey, req.body?.permissions, auditor(req));
    res.json({ success: true, data });
  })
);

router.post(
  '/roles/:roleKey/reset',
  requirePermission('permissions.manage'),
  h(async (req, res) => {
    const data = await RbacAdminService.resetRolePermissions(req.principal!, req.params.roleKey, auditor(req));
    res.json({ success: true, data });
  })
);

router.get(
  '/users',
  requirePermission('users.view'),
  h(async (req, res) => res.json({ success: true, data: await RbacAdminService.listUsers(req.principal!) }))
);

router.patch(
  '/users/:id/role',
  requirePermission('users.assign_role'),
  h(async (req, res) => {
    const data = await RbacAdminService.changeUserRole(req.principal!, req.params.id, req.body?.roleKey, auditor(req));
    res.json({ success: true, data });
  })
);

router.patch(
  '/users/:id/status',
  requirePermission('users.disable'),
  h(async (req, res) => {
    const data = await RbacAdminService.setUserActive(req.principal!, req.params.id, req.body?.isActive, auditor(req));
    res.json({ success: true, data });
  })
);

router.get(
  '/audit',
  requirePermission('audit_logs.view'),
  h(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const data = await RbacAdminService.listAudit({
      limit: q.limit ? Number(q.limit) : 100,
      module: q.module,
      action: q.action,
      actorUserId: q.actorUserId,
      resourceId: q.resourceId,
    });
    res.json({ success: true, count: data.length, data });
  })
);

export default router;
