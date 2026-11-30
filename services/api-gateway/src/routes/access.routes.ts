import { Router } from 'express';
import { authenticate } from '../middleware/authorize.js';
import { AuthenticatedRequest } from '../types/index.js';
import { dataScopeFor, defaultTabFor, FIELD_POLICIES, navigationFor, ROLE_DATA_SCOPES } from '../rbac/catalog.js';

const router = Router();

/**
 * GET /api/access/me
 * The authenticated principal's effective access profile, resolved from the
 * database on every call (cached ≤30s). The web portal uses this — never the
 * role stored in localStorage — to build navigation and guard routes/actions.
 */
router.get('/me', authenticate, (req: AuthenticatedRequest, res) => {
  const p = req.principal!;
  const permissions = [...p.permissions].sort();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      userId: p.userId,
      kind: p.kind,
      accountType: p.accountType,
      roleKey: p.roleKey,
      roleName: p.roleName,
      name: p.name,
      email: p.email ?? null,
      permissions,
      permissionSource: p.permissionSource,
      roleChangedSinceLogin: p.roleChangedSinceLogin,
      navigation: navigationFor(permissions).map((n) => n.id),
      defaultTab: defaultTabFor(p.roleKey, permissions),
      dataScopes: p.roleKey ? ROLE_DATA_SCOPES[p.roleKey as keyof typeof ROLE_DATA_SCOPES] ?? {} : {},
      fieldProtection: Object.fromEntries(
        Object.entries(FIELD_POLICIES).map(([name, policy]) => [
          name,
          p.permissions.has(policy.permission) ? 'visible' : policy.mode === 'mask' ? 'masked' : 'hidden',
        ])
      ),
      agricultureScope: dataScopeFor(p.roleKey, 'agriculture'),
      districtScope: p.districtScope,
      resolvedAt: new Date().toISOString(),
    },
  });
});

export default router;
