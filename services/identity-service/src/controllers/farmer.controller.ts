import { Response, NextFunction } from 'express';
import { staffDataView } from '../middleware/dataView.js';
import { AuthenticatedRequest } from '../types/index.js';
import { FarmerService } from '../services/farmer.service.js';
import { OnboardingService, onboardingStatus } from '../services/onboarding.service.js';
import { LocationService } from '../services/location.service.js';
import { AccountDeletionService } from '../services/accountDeletion.service.js';
import { AppError } from '../middleware/errorHandler.js';

/** The signed-in farmer's own id; staff accounts have no onboarding. */
function ownFarmerId(req: AuthenticatedRequest): string {
  const user = req.user;
  if (!user || (user.role && user.role !== 'FARMER')) throw new AppError('Only a signed-in farmer can do this.', 403);
  const farmerId = user.farmerId || user.userId;
  if (!farmerId) throw new AppError('Farmer profile not found for this user', 404);
  return farmerId;
}

export class FarmerController {
  static async getMe(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = req.user?.farmerId || req.user?.userId;
      if (!farmerId) {
        throw new AppError('Farmer profile not found for this user', 404);
      }

      const profile = await FarmerService.getProfile(farmerId);
      res.status(200).json({
        success: true,
        data: { ...profile, onboarding: onboardingStatus(profile) },
      });
    } catch (error) {
      next(error);
    }
  }

  /** What the farmer still has to do after logging in (the app resumes there). */
  static async getOnboarding(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = ownFarmerId(req);
      res.status(200).json({ success: true, data: await OnboardingService.status(farmerId) });
    } catch (error) {
      next(error);
    }
  }

  /** Saves a finished onboarding step. Safe to send again (it replaces, never adds). */
  static async saveOnboarding(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = ownFarmerId(req);
      const result = req.body.location
        ? await OnboardingService.saveLocation(farmerId, req.body.location)
        : await OnboardingService.saveName(farmerId, req.body.name);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getMyLocation(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await LocationService.get(ownFarmerId(req)) });
    } catch (error) {
      next(error);
    }
  }

  static async saveMyLocation(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = ownFarmerId(req);
      const { location, inCoverage } = await LocationService.save(farmerId, req.body, { id: farmerId, role: 'FARMER' });
      res.status(200).json({ success: true, data: { location, inCoverage } });
    } catch (error) {
      next(error);
    }
  }

  static async saveLocationByStaff(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { reason, ...place } = req.body;
      const { districtScope } = staffDataView(req as any);
      const { location, inCoverage } = await LocationService.save(String(req.params.id), { ...place, source: 'STAFF' }, {
        id: String(req.user?.userId ?? 'staff'),
        role: 'STAFF',
        reason,
        districtScope: districtScope ?? [],
      });
      res.status(200).json({ success: true, data: { location, inCoverage } });
    } catch (error) {
      next(error);
    }
  }

  static async locationHistory(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { districtScope } = staffDataView(req as any);
      res.status(200).json({ success: true, data: await LocationService.history(String(req.params.id), districtScope ?? []) });
    } catch (error) {
      next(error);
    }
  }

  static async updateMe(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = req.user?.farmerId || req.user?.userId;
      if (!farmerId) {
        throw new AppError('Farmer profile not found for this user', 404);
      }

      const updated = await FarmerService.updateProfile(farmerId, req.body);
      res.status(200).json({
        success: true,
        message: 'Profile updated successfully',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listAll(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        page,
        limit,
        search,
        district,
        state,
        primaryCrop,
        sortBy,
        sortOrder,
        districtId,
        mandalId,
        villageId,
      } = req.query as any;

      const result = await FarmerService.listAll({
        ...staffDataView(req),
        districtId: districtId || undefined,
        mandalId: mandalId || undefined,
        villageId: villageId || undefined,
        page: page ? parseInt(page, 10) : 1,
        limit: limit ? parseInt(limit, 10) : 20,
        search,
        district,
        state,
        primaryCrop,
        sortBy,
        sortOrder,
      });

      res.status(200).json({
        success: true,
        count: result.farmers.length,
        data: result.farmers,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const dossier = await FarmerService.getFarmerDossier(id, staffDataView(req));

      res.status(200).json({
        success: true,
        data: dossier,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateByAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const updated = await FarmerService.updateFarmerByAdmin(
        id,
        req.body,
        req.user?.userId,
        req.user?.email,
        req.ip
      );

      res.status(200).json({
        success: true,
        message: 'Farmer profile updated by administrator',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  static async createByStaff(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmer = await FarmerService.createFarmerByStaff(req.body, {
        userId: req.user?.userId,
        email: req.user?.email,
        ip: req.ip,
      });
      res.status(201).json({ success: true, message: 'Farmer registered', data: farmer });
    } catch (error) {
      next(error);
    }
  }

  static async facets(_req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await FarmerService.facets() });
    } catch (error) {
      next(error);
    }
  }

  static async deleteMe(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const farmerId = ownFarmerId(req);
      const { otp, reason } = req.body;
      const ipAddress =
        (Array.isArray(req.headers['x-forwarded-for'])
          ? req.headers['x-forwarded-for'][0]
          : String(req.headers['x-forwarded-for'] || '')
              .split(',')[0]
              .trim()) || req.ip;
      const userAgent = String(req.headers['user-agent'] || '');
      const result = await AccountDeletionService.deleteByFarmerIdWithOtp(farmerId, otp, {
        reason,
        ipAddress,
        userAgent,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}
