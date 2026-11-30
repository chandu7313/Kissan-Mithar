import { NextFunction, Response } from 'express';
import { env } from '../config/env.js';
import { AuthenticatedRequest } from '../types/index.js';
import { AppError } from './errorHandler.js';
import { checkAssignedScope, denyAccess } from './authorize.js';
import { evaluatePolicy } from '../rbac/routePolicy.js';
import { recordAudit } from '../rbac/audit.js';

const apiPath = (req: AuthenticatedRequest) => {
  const raw = req.originalUrl.split('?')[0];
  const rel = raw.startsWith(env.API_PREFIX) ? raw.slice(env.API_PREFIX.length) : raw;
  return rel || '/';
};

/**
 * Enforces the central route policy (rbac/routePolicy.ts) for every proxied
 * request. Must run after attachPrincipal.
 */
export const enforceRoutePolicy = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  const path = apiPath(req);
  const decision = evaluatePolicy(req.method, path, req.principal, req.body);

  if (!decision.allowed) {
    if (decision.status === 401) return next(new AppError('Authentication required. Please sign in.', 401));
    return next(denyAccess(req, decision.reason || 'Denied by route policy', { module: decision.module, rule: decision.rule?.id }));
  }

  req.routeRule = decision.rule;

  const scope = decision.rule?.scope;
  if (scope && req.principal?.kind === 'staff' && decision.match) {
    const resourceId = decision.match[scope.idGroup];
    try {
      const verdict = await checkAssignedScope(req.principal, scope.module, scope.resourceType, resourceId);
      if (verdict !== true) return next(denyAccess(req, verdict, { module: scope.module, rule: decision.rule?.id }));
    } catch (err) {
      return next(err);
    }
  }

  next();
};

/** Called by the proxy after a successful upstream response for audited rules. */
export async function auditRouteSuccess(req: AuthenticatedRequest, status: number): Promise<void> {
  const rule = req.routeRule;
  if (!rule?.audit || !req.principal || status >= 400) return;
  const match = apiPath(req).match(rule.pattern);
  await recordAudit(req, {
    action: rule.audit.action,
    module: rule.audit.module,
    resourceType: rule.audit.resourceType,
    resourceId: rule.audit.idGroup && match ? match[rule.audit.idGroup] : null,
    newValue: req.body,
    metadata: { method: req.method, rule: rule.id, upstreamStatus: status },
  });
}
