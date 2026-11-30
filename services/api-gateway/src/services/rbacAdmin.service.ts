import { AppError } from '../middleware/errorHandler.js';
import { Principal, invalidatePrincipal } from '../rbac/principal.js';
import {
  ALL_PERMISSION_KEYS,
  RBAC_MODULES,
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  SUPER_ADMIN_ROLE,
  canDelegatePermission,
  defaultPermissionsForRole,
  getRole,
  isKnownPermission,
  isRoleKey,
  maskValue,
  sanitizeRolePermissions,
} from '../rbac/catalog.js';
import { AuditEntry, getRbacRepository, StaffAccount } from '../rbac/repository.js';

type Audit = (entry: AuditEntry) => Promise<void>;

const FOUNDER_AUTHORITY = 'users.assign_role';

const publicStaff = (s: StaffAccount, viewer: Principal) => ({
  id: s.id,
  accountType: s.accountType,
  name: s.name,
  email: s.email,
  phoneNumber: viewer.permissions.has('pii.contact.view') ? s.phoneNumber : s.phoneNumber ? maskValue(s.phoneNumber) : null,
  roleKey: s.staffRole ?? (s.accountType === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT'),
  roleName: getRole(s.staffRole ?? (s.accountType === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT'))?.name ?? 'Unknown role',
  isActive: s.isActive,
  isSelf: s.id === viewer.userId,
  createdAt: s.createdAt,
});

const effectiveRole = (s: StaffAccount) => s.staffRole ?? (s.accountType === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT');

export class RbacAdminService {
  static catalog() {
    return {
      modules: RBAC_MODULES,
      permissions: RBAC_PERMISSIONS,
      roles: RBAC_ROLES.map(({ defaultPermissions, ...r }) => ({
        ...r,
        defaultPermissions: defaultPermissionsForRole(r.key),
      })),
    };
  }

  /** Effective permissions per role (DB override or catalog default) + what the actor may change. */
  static async listRoles(actor: Principal) {
    const repo = await getRbacRepository();
    const [stored, staff] = await Promise.all([repo.listRoles(), repo.listStaff()]);
    const storedByKey = new Map(stored.map((r) => [r.key, r]));

    return RBAC_ROLES.map((role) => {
      const db = storedByKey.get(role.key);
      const permissions = db ? sanitizeRolePermissions(role.key, db.permissions) : defaultPermissionsForRole(role.key);
      const members = staff.filter((s) => effectiveRole(s) === role.key);
      const editable = ALL_PERMISSION_KEYS.filter((p) => canDelegatePermission(actor.permissions, role.key, p).allowed);
      return {
        key: role.key,
        name: role.name,
        description: role.description,
        accountType: role.accountType,
        immutable: Boolean(role.immutable),
        permissionSource: db ? 'database' : 'catalog-default',
        permissions,
        editablePermissions: editable,
        memberCount: members.length,
        activeMemberCount: members.filter((m) => m.isActive).length,
        members: actor.permissions.has('users.view') ? members.map((m) => publicStaff(m, actor)) : [],
      };
    });
  }

  static async listUsers(actor: Principal) {
    const repo = await getRbacRepository();
    return (await repo.listStaff()).map((s) => publicStaff(s, actor));
  }

  /**
   * Replaces a role's permission set. Every added AND removed permission is
   * checked against the delegation rules, so an actor can neither escalate nor
   * strip permissions they could not themselves grant.
   */
  static async setRolePermissions(actor: Principal, roleKey: string, requested: unknown, audit: Audit) {
    if (!isRoleKey(roleKey)) throw new AppError(`Unknown role '${roleKey}'`, 404);
    if (roleKey === SUPER_ADMIN_ROLE) throw new AppError('Founder / Super Admin permissions are immutable.', 403);
    if (!Array.isArray(requested) || requested.some((p) => typeof p !== 'string')) {
      throw new AppError('permissions must be an array of permission keys', 400);
    }
    const unknown = (requested as string[]).filter((p) => !isKnownPermission(p));
    if (unknown.length) throw new AppError(`Unknown permission(s): ${unknown.join(', ')}`, 400);

    const repo = await getRbacRepository();
    const current = (await repo.getRolePermissions(roleKey)) ?? defaultPermissionsForRole(roleKey);
    const before = new Set(sanitizeRolePermissions(roleKey, current));
    const after = new Set(requested as string[]);

    const added = [...after].filter((p) => !before.has(p));
    const removed = [...before].filter((p) => !after.has(p));

    const violations = [...added, ...removed]
      .map((p) => ({ p, check: canDelegatePermission(actor.permissions, roleKey, p) }))
      .filter((v) => !v.check.allowed);
    if (violations.length) {
      await audit({
        action: 'PERMISSION_CHANGE_DENIED',
        module: 'permissions',
        outcome: 'DENIED',
        resourceType: 'role',
        resourceId: roleKey,
        metadata: { violations: violations.map((v) => ({ permission: v.p, reason: v.check.reason })) },
      });
      throw new AppError(`Not allowed: ${violations.map((v) => v.check.reason).join('; ')}`, 403);
    }

    const final = sanitizeRolePermissions(roleKey, after);
    await repo.replaceRolePermissions(roleKey, final, actor.userId);
    invalidatePrincipal();

    await audit({
      action: 'ROLE_PERMISSIONS_CHANGED',
      module: 'permissions',
      resourceType: 'role',
      resourceId: roleKey,
      previousValue: [...before].sort(),
      newValue: final,
      metadata: { added, removed },
    });
    return { roleKey, permissions: final, added, removed };
  }

  static async resetRolePermissions(actor: Principal, roleKey: string, audit: Audit) {
    if (!isRoleKey(roleKey)) throw new AppError(`Unknown role '${roleKey}'`, 404);
    return this.setRolePermissions(actor, roleKey, defaultPermissionsForRole(roleKey), audit);
  }

  private static async loadTarget(id: string): Promise<StaffAccount> {
    const repo = await getRbacRepository();
    const target = await repo.findStaff(id);
    if (!target) throw new AppError('Staff account not found', 404);
    return target;
  }

  /** Guard shared by every mutation of another staff account. */
  private static assertCanManageAccount(actor: Principal, target: StaffAccount) {
    if (effectiveRole(target) === SUPER_ADMIN_ROLE && !actor.permissions.has(FOUNDER_AUTHORITY)) {
      throw new AppError('Only the Founder / Super Admin can modify a Founder / Super Admin account.', 403);
    }
  }

  private static async assertNotLastSuperAdmin(target: StaffAccount, action: string) {
    if (effectiveRole(target) !== SUPER_ADMIN_ROLE || !target.isActive) return;
    const repo = await getRbacRepository();
    const activeFounders = await repo.countActiveByRole(SUPER_ADMIN_ROLE);
    if (activeFounders <= 1) {
      throw new AppError(`Cannot ${action} the last active Founder / Super Admin account.`, 409);
    }
  }

  static async changeUserRole(actor: Principal, targetId: string, roleKey: unknown, audit: Audit) {
    if (!actor.permissions.has(FOUNDER_AUTHORITY)) throw new AppError('Only the Founder / Super Admin can assign roles.', 403);
    if (!isRoleKey(roleKey)) throw new AppError('A valid roleKey is required', 400);
    if (targetId === actor.userId) {
      await audit({ action: 'SELF_ROLE_CHANGE_BLOCKED', module: 'users', outcome: 'DENIED', resourceType: 'staff', resourceId: targetId, newValue: { roleKey } });
      throw new AppError('You cannot change your own role.', 403);
    }

    const target = await this.loadTarget(targetId);
    this.assertCanManageAccount(actor, target);
    const role = getRole(roleKey)!;
    if (role.accountType !== target.accountType) {
      throw new AppError(
        `${role.name} is a${role.accountType === 'EXPERT' ? 'n expert' : 'n administrative'} role and cannot be assigned to a${target.accountType === 'EXPERT' ? 'n expert' : 'n admin'} account.`,
        400
      );
    }
    const previous = effectiveRole(target);
    if (previous === roleKey) return publicStaff(target, actor);
    if (previous === SUPER_ADMIN_ROLE) await this.assertNotLastSuperAdmin(target, 'demote');

    const repo = await getRbacRepository();
    const updated = await repo.updateStaffRole(target.id, target.accountType, roleKey);
    invalidatePrincipal(target.id);
    await audit({
      action: 'USER_ROLE_CHANGED',
      module: 'users',
      resourceType: 'staff',
      resourceId: target.id,
      previousValue: { roleKey: previous },
      newValue: { roleKey },
      metadata: { targetEmail: target.email, accountType: target.accountType },
    });
    return publicStaff(updated, actor);
  }

  static async setUserActive(actor: Principal, targetId: string, isActive: unknown, audit: Audit) {
    if (typeof isActive !== 'boolean') throw new AppError('isActive must be a boolean', 400);
    if (targetId === actor.userId) throw new AppError('You cannot change the status of your own account.', 403);

    const target = await this.loadTarget(targetId);
    this.assertCanManageAccount(actor, target);
    if (!isActive) await this.assertNotLastSuperAdmin(target, 'deactivate');
    if (target.isActive === isActive) return publicStaff(target, actor);

    const repo = await getRbacRepository();
    const updated = await repo.setStaffActive(target.id, target.accountType, isActive);
    invalidatePrincipal(target.id);
    await audit({
      action: isActive ? 'USER_REACTIVATED' : 'USER_DEACTIVATED',
      module: 'users',
      resourceType: 'staff',
      resourceId: target.id,
      previousValue: { isActive: target.isActive },
      newValue: { isActive },
      metadata: { targetEmail: target.email },
    });
    return publicStaff(updated, actor);
  }

  static async listAudit(query: { limit?: number; module?: string; action?: string; actorUserId?: string; resourceId?: string }) {
    const repo = await getRbacRepository();
    return repo.listAudit(query);
  }

  /** Used by legacy /admin/users endpoints to apply the same account protections. */
  static async guardLegacyAdminMutation(actor: Principal, targetId: string, action: 'edit' | 'delete') {
    if (action === 'delete' && targetId === actor.userId) throw new AppError('You cannot delete your own account.', 403);
    const target = await this.loadTarget(targetId);
    this.assertCanManageAccount(actor, target);
    if (action === 'delete') await this.assertNotLastSuperAdmin(target, 'delete');
    return target;
  }
}
