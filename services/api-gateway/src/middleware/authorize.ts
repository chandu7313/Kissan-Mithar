import { NextFunction, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AuthenticatedRequest, AuthUserPayload } from '../types/index.js';
import { AppError } from './errorHandler.js';
import { resolvePrincipal, Principal } from '../rbac/principal.js';
import { recordAudit } from '../rbac/audit.js';
import { dataScopeFor } from '../rbac/catalog.js';
import { getRbacRepository, ScopedResourceType } from '../rbac/repository.js';

/**
 * Reusable authorization middleware for the API gateway.
 *
 *   authenticate          → 401 unless a valid token AND an existing, active account
 *   attachPrincipal       → best-effort: resolves the principal if a valid token is present
 *   requirePermission     → 403 unless the principal holds ALL listed permissions
 *   requireAnyPermission  → 403 unless the principal holds at least one
 *   requireRole           → 403 unless the principal's (DB) role is one of the given keys
 *   authorizeResource     → record-level check (ownership / assignment / SoD)
 *
 * Every decision uses req.principal, which is resolved from the database.
 * Client-supplied roles (body, headers, localStorage, token claims) are ignored.
 */

const readBearer = (req: AuthenticatedRequest): string | null => {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
};

const verifyToken = (token: string): AuthUserPayload => jwt.verify(token, env.JWT_SECRET) as AuthUserPayload;

export const authenticate = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  const token = readBearer(req);
  if (!token) return next(new AppError('Authentication required. Please provide a valid Bearer token.', 401));
  let decoded: AuthUserPayload;
  try {
    decoded = verifyToken(token);
  } catch {
    return next(new AppError('Invalid or expired authentication token', 401));
  }
  try {
    req.user = decoded;
    req.principal = await resolvePrincipal(decoded);
    next();
  } catch (err) {
    next(err);
  }
};

/** Sign-in endpoints must keep working even when the browser still holds a stale token. */
const SIGN_IN_PATHS = /\/auth\/(login|login-password|verify|send-email-otp|verify-email-otp|reset-password|logout|dev-accounts|send-phone-otp|verify-phone-otp)\/?$/;

/**
 * Resolves the principal when a valid token is present. Invalid / expired
 * tokens are treated as anonymous (public routes keep working), but a valid
 * token for a deactivated or deleted account is rejected outright.
 */
export const attachPrincipal = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  const token = readBearer(req);
  if (!token) return next();
  let decoded: AuthUserPayload;
  try {
    decoded = verifyToken(token);
  } catch {
    return next();
  }
  try {
    req.user = decoded;
    req.principal = await resolvePrincipal(decoded);
    next();
  } catch (err) {
    const status = (err as AppError)?.statusCode;
    if ((status === 401 || status === 403) && SIGN_IN_PATHS.test(req.originalUrl.split('?')[0])) {
      req.user = undefined;
      return next();
    }
    next(err);
  }
};

export const denyAccess = (req: AuthenticatedRequest, reason: string, details?: Record<string, unknown>) => {
  const p = req.principal;
  void recordAudit(req, {
    action: 'ACCESS_DENIED',
    module: (details?.module as string) || 'gateway',
    outcome: 'DENIED',
    resourceType: 'endpoint',
    resourceId: `${req.method} ${req.originalUrl.split('?')[0]}`,
    metadata: { reason, ...details },
  });
  return new AppError(
    p ? 'Forbidden: you do not have permission to perform this action.' : 'Authentication required.',
    p ? 403 : 401,
    process.env.NODE_ENV === 'production' ? undefined : reason
  );
};

const ensurePrincipal = (req: AuthenticatedRequest): Principal | AppError =>
  req.principal ?? new AppError('Authentication required.', 401);

export const requirePermission = (...permissions: string[]) =>
  (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const p = ensurePrincipal(req);
    if (p instanceof AppError) return next(p);
    const missing = permissions.filter((perm) => !p.permissions.has(perm));
    if (missing.length) return next(denyAccess(req, `Missing permission(s): ${missing.join(', ')}`, { missing }));
    next();
  };

export const requireAnyPermission = (...permissions: string[]) =>
  (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const p = ensurePrincipal(req);
    if (p instanceof AppError) return next(p);
    if (!permissions.some((perm) => p.permissions.has(perm))) {
      return next(denyAccess(req, `Requires one of: ${permissions.join(', ')}`, { anyOf: permissions }));
    }
    next();
  };

/** Business-role guard. Prefer requirePermission; use this only for role-defined rules. */
export const requireRole = (...roleKeys: string[]) =>
  (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const p = ensurePrincipal(req);
    if (p instanceof AppError) return next(p);
    if (!p.roleKey || !roleKeys.includes(p.roleKey)) {
      return next(denyAccess(req, `Role ${p.roleKey ?? 'none'} not in [${roleKeys.join(', ')}]`));
    }
    next();
  };

export const requireStaff = (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  const p = ensurePrincipal(req);
  if (p instanceof AppError) return next(p);
  if (p.kind !== 'staff') return next(denyAccess(req, 'Staff account required'));
  next();
};

/**
 * Generic record-level authorization. `check` returns true to allow, or a
 * string explaining the denial. Errors thrown inside `check` propagate.
 */
export const authorizeResource = (
  check: (req: AuthenticatedRequest, principal: Principal) => Promise<true | string> | true | string
) =>
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const p = ensurePrincipal(req);
    if (p instanceof AppError) return next(p);
    try {
      const verdict = await check(req, p);
      if (verdict === true) return next();
      next(denyAccess(req, verdict));
    } catch (err) {
      next(err);
    }
  };

/**
 * Data-scope check for assignment-scoped modules (e.g. Agriculture Experts may
 * only change records assigned to them, or unassigned records they pick up).
 * Returns true or a denial reason.
 */
export async function checkAssignedScope(
  principal: Principal,
  module: string,
  resourceType: ScopedResourceType,
  resourceId: string
): Promise<true | string> {
  if (principal.kind !== 'staff') return true;
  if (dataScopeFor(principal.roleKey, module) !== 'assigned') return true;
  const repo = await getRbacRepository();
  const { exists, expertId } = await repo.getAssignedExpertId(resourceType, resourceId);
  if (!exists) return true; // let the owning service return its own 404
  if (expertId === null || expertId === principal.userId) return true;
  return `${resourceType} ${resourceId} is assigned to another expert`;
}
