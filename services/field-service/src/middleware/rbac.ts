import { Response, NextFunction } from 'express';
import { AuthenticatedRequest, UserRole } from '../types/index.js';
import { AppError } from './errorHandler.js';
import { defaultPermissionsForRole } from '../rbac/catalog.js';

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Unauthorized: Authentication required', 401));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Forbidden: Role '${req.user.role}' is not authorized to access this resource. Allowed roles: [${allowedRoles.join(', ')}]`,
          403
        )
      );
    }

    next();
  };
};

export const requireStaffRole = (...allowedStaffRoles: string[]) => {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Unauthorized: Authentication required', 401));
    }

    // Super Admin and root Admin always have system-wide access
    if (req.user.staffRole === 'SUPER_ADMIN' || req.user.role === 'ADMIN') {
      return next();
    }

    if (req.user.staffRole && allowedStaffRoles.includes(req.user.staffRole)) {
      return next();
    }

    return next(
      new AppError(
        `Forbidden: Staff role '${req.user.staffRole || req.user.role}' is not authorized to access this resource. Allowed roles: [${allowedStaffRoles.join(', ')}]`,
        403
      )
    );
  };
};

/**
 * Effective permissions for the caller: the gateway-resolved (DB-backed) list
 * when the request came through the gateway, otherwise the catalog defaults
 * for the staff role in the verified token. Farmers have no staff permissions.
 */
export const effectivePermissions = (user: AuthenticatedRequest['user']): string[] => {
  if (!user || (user.role !== 'ADMIN' && user.role !== 'EXPERT')) return [];
  if (Array.isArray(user.permissions)) return user.permissions;
  const fallbackRole = user.staffRole || (user.role === 'ADMIN' ? 'SYSTEM_ADMIN' : 'AGRONOMY_EXPERT');
  return defaultPermissionsForRole(fallbackRole);
};

/** Defense-in-depth permission guard (any-of). The gateway is the primary enforcement point. */
export const requirePermission = (...anyOf: string[]) => {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new AppError('Unauthorized: Authentication required', 401));
    const granted = effectivePermissions(req.user);
    if (!anyOf.some((p) => granted.includes(p))) {
      return next(new AppError('Forbidden: you do not have permission to perform this action.', 403));
    }
    next();
  };
};
