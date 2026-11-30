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
