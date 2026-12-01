import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../types/index.js';
import { DATA_ENVIRONMENT_HEADER, DistrictScope, parseDataEnvironment, parseDistrictScope } from '../rbac/catalog.js';

/**
 * Data view for list endpoints shared by farmers and staff.
 *  - Farmers / anonymous callers: PRODUCTION only, no district restriction (ownership applies).
 *  - Staff via the HMAC-verified gateway: the environment the portal selected and the
 *    DB-resolved district scope. A direct staff call (no gateway) gets PRODUCTION and no districts.
 */
export function staffDataView(req: AuthenticatedRequest & { callerService?: string }): { dataEnvironment: string; districtScope?: DistrictScope } {
  const isStaff = req.user?.role === 'ADMIN' || req.user?.role === 'EXPERT';
  if (!isStaff) return { dataEnvironment: 'PRODUCTION' };
  if (!req.callerService) return { dataEnvironment: 'PRODUCTION', districtScope: [] };
  return {
    dataEnvironment: parseDataEnvironment(req.headers[DATA_ENVIRONMENT_HEADER]),
    districtScope: parseDistrictScope(req.headers['x-user-districts'] as string | undefined),
  };
}

/*
 * Request-scoped data environment for the KPI queries (executive summary, trends,
 * operations stats). Those queries take no request argument, so the environment is
 * read from AsyncLocalStorage: farmers, anonymous and internal callers always get
 * PRODUCTION; staff via the HMAC-verified gateway get the view the portal selected.
 * The district dashboards pass their environment explicitly and are unaffected.
 */
const requestStore = new AsyncLocalStorage<{ req: any }>();

/** Register after the body parsers so every route runs inside the request context. */
export function dataViewContext(req: Request, _res: Response, next: NextFunction): void {
  requestStore.run({ req }, next);
}

/** PRODUCTION, DEMO or TEST for the current request (PRODUCTION outside a request). */
export function requestDataEnvironment(): string {
  const req = requestStore.getStore()?.req;
  return req ? staffDataView(req).dataEnvironment : 'PRODUCTION';
}
