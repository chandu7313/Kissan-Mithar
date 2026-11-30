import { AppError } from '../middleware/errorHandler.js';
import { AuthUserPayload } from '../types/index.js';
import { defaultPermissionsForRole, DistrictScope, getRole, isCompanyWideRole, isRoleKey, sanitizeRolePermissions } from './catalog.js';
import { getRbacRepository, StaffAccountType } from './repository.js';

/**
 * The authorization identity of a request, resolved from TRUSTED server-side
 * data (the database), never from client-supplied role values. The JWT only
 * identifies *who* the caller is; *what* they may do is looked up here.
 */
export interface Principal {
  kind: 'farmer' | 'staff';
  userId: string;
  accountType: StaffAccountType | 'FARMER';
  roleKey: string | null;
  roleName: string;
  permissions: Set<string>;
  name?: string;
  email?: string | null;
  farmerId?: string;
  expertId?: string;
  /** Where the effective permission set came from. */
  permissionSource: 'database' | 'catalog-default' | 'none';
  /** True when the token's role claim no longer matches the database. */
  roleChangedSinceLogin: boolean;
  /** Districts whose records this principal may access ('*' = company-wide). Farmers: [] (ownership applies instead). */
  districtScope: DistrictScope;
}

const CACHE_TTL_MS = Number(process.env.RBAC_PRINCIPAL_CACHE_MS || 30_000);
const principalCache = new Map<string, { principal: Principal; expiresAt: number }>();

export function invalidatePrincipal(userId?: string): void {
  if (userId) principalCache.delete(userId);
  else principalCache.clear();
}

/** Fallback role for legacy rows whose staffRole column is NULL (mirrors identity-service behaviour). */
const legacyDefaultRole = (accountType: StaffAccountType) =>
  accountType === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT';

export async function resolvePrincipal(token: AuthUserPayload): Promise<Principal> {
  if (!token?.userId) throw new AppError('Invalid authentication token', 401);

  if (token.role === 'FARMER') {
    return {
      kind: 'farmer',
      userId: token.userId,
      accountType: 'FARMER',
      roleKey: null,
      roleName: 'Farmer',
      permissions: new Set(),
      name: token.name,
      farmerId: token.farmerId || token.userId,
      permissionSource: 'none',
      roleChangedSinceLogin: false,
      districtScope: [],
    };
  }

  if (token.role !== 'ADMIN' && token.role !== 'EXPERT') {
    throw new AppError('Invalid authentication token', 401);
  }

  const cached = principalCache.get(token.userId);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.principal, roleChangedSinceLogin: cached.principal.roleKey !== (token.staffRole ?? cached.principal.roleKey) };
  }

  const repo = await getRbacRepository();
  const account = await repo.findStaff(token.userId, token.role);
  if (!account) {
    throw new AppError('Your staff account no longer exists. Please sign in again.', 401);
  }
  if (!account.isActive) {
    throw new AppError('This staff account has been deactivated. Contact the Founder / Super Admin.', 403);
  }

  const roleKey = account.staffRole ?? legacyDefaultRole(account.accountType);
  let permissions: string[] = [];
  let permissionSource: Principal['permissionSource'] = 'none';

  if (isRoleKey(roleKey)) {
    const fromDb = await repo.getRolePermissions(roleKey);
    if (fromDb) {
      permissions = sanitizeRolePermissions(roleKey, fromDb);
      permissionSource = 'database';
    } else {
      permissions = defaultPermissionsForRole(roleKey);
      permissionSource = 'catalog-default';
    }
  }
  // Unknown role key → no permissions at all (default deny)

  // District scope: company-wide roles see every district; everyone else only
  // the districts they are assigned to (resolved from the database, never the client).
  const districtScope: DistrictScope =
    isRoleKey(roleKey) && isCompanyWideRole(roleKey) ? '*' : await repo.getStaffDistrictIds(account.id);

  const principal: Principal = {
    kind: 'staff',
    userId: account.id,
    accountType: account.accountType,
    roleKey: isRoleKey(roleKey) ? roleKey : null,
    roleName: getRole(roleKey)?.name ?? 'Unassigned role',
    permissions: new Set(permissions),
    name: account.name,
    email: account.email,
    expertId: account.accountType === 'EXPERT' ? account.id : undefined,
    permissionSource,
    roleChangedSinceLogin: false,
    districtScope,
  };

  principalCache.set(token.userId, { principal, expiresAt: Date.now() + CACHE_TTL_MS });
  return { ...principal, roleChangedSinceLogin: Boolean(token.staffRole && token.staffRole !== principal.roleKey) };
}
