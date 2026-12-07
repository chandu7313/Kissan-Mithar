import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/index.js';
import { OrchardService } from '../services/orchard.service.js';
import { AppError } from '../middleware/errorHandler.js';
import { callerFarmerId } from '../middleware/auth.js';

const isStaff = (req: AuthenticatedRequest): boolean => req.user?.role === 'ADMIN' || req.user?.role === 'EXPERT';

/** `page` (>= 1) and `limit` (1..200, default 100) from the query string. */
const pageParams = (req: AuthenticatedRequest) => {
  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit)) || 100));
  return { page, limit };
};

export class OrchardController {
  static async create(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      // Surveys belong to farmers; a staff account has no farmer profile to file one under.
      const farmerId = callerFarmerId(req);
      if (!farmerId) {
        throw new AppError('Only signed-in farmers can submit a survey', 403);
      }

      const { request, created } = await OrchardService.createRequest({
        ...req.body,
        farmerId,
      });

      // 201 for a new request, 200 when this exact submission was already received (retry / double tap).
      if (!created) res.setHeader('Idempotent-Replay', 'true');
      res.status(created ? 201 : 200).json({
        success: true,
        message: created ? 'Orchard survey submitted successfully' : 'Orchard survey was already received',
        ...(created ? {} : { idempotentReplay: true }),
        data: request,
      });
    } catch (error) {
      next(error);
    }
  }

  /** Staff worklist, or a farmer's own requests. A farmer can never see anyone else's. */
  static async list(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = req.query.status as any;
      const { page, limit } = pageParams(req);

      let farmerId: string | undefined;
      let expertId: string | undefined;
      if (isStaff(req)) {
        expertId = req.user?.role === 'EXPERT' && req.query.viewAsExpert !== 'true' ? req.user?.expertId : undefined;
      } else {
        farmerId = callerFarmerId(req) ?? undefined;
        if (!farmerId) throw new AppError('Forbidden', 403);
      }

      const result = await OrchardService.getRequests({ farmerId, expertId, status, page, limit });
      res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  }

  /** The caller's own requests only (staff have none). */
  static async listMine(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { page, limit } = pageParams(req);
      const farmerId = callerFarmerId(req);
      if (!farmerId) {
        res.status(200).json({ success: true, data: [], pagination: { page, limit, total: 0, hasMore: false } });
        return;
      }
      const result = await OrchardService.getRequests({ farmerId, status: req.query.status as any, page, limit });
      res.status(200).json({ success: true, data: result.items, pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const request = await OrchardService.getRequestById(id);

      // A farmer may only read their own request. 404, not 403, so ids cannot be probed.
      if (!isStaff(req) && request.farmerId !== callerFarmerId(req)) {
        throw new AppError('Orchard request not found', 404);
      }

      res.status(200).json({
        success: true,
        data: request,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { status } = req.body;
      const expertId = req.user?.expertId;

      const updated = await OrchardService.updateStatus(id, status, expertId);

      res.status(200).json({
        success: true,
        message: `Status updated to ${status}`,
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  static async createReport(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const report = await OrchardService.createReport(id, req.body);

      res.status(201).json({
        success: true,
        message: 'Orchard plantation report created and delivered to farmer',
        data: report,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateDetails(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const updated = await OrchardService.updateRequestDetails(id, req.body);

      res.status(200).json({
        success: true,
        message: 'Details updated successfully',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
}
