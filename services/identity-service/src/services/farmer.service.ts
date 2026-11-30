import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';

export interface UpdateFarmerDto {
  name?: string;
  photoUrl?: string;
  village?: string;
  district?: string;
  state?: string;
  landAcres?: number;
  primaryCrop?: string;
  languageCode?: string;
}

export interface CreateFarmerDto {
  name: string;
  phoneNumber: string;
  village?: string;
  district?: string;
  state?: string;
  landAcres?: number;
  primaryCrop?: string;
  languageCode?: string;
}

/** Normalises Indian mobile numbers to +91XXXXXXXXXX. */
export const normalizeIndianPhone = (raw: string): string | null => {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 10 ? digits : null;
  if (!ten || !/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91${ten}`;
};

export interface ListFarmersFilter {
  page?: number;
  limit?: number;
  search?: string;
  district?: string;
  state?: string;
  primaryCrop?: string;
  sortBy?: 'createdAt' | 'name' | 'landAcres';
  sortOrder?: 'asc' | 'desc';
  /** Data environment to show (never mixed). Defaults to PRODUCTION. */
  dataEnvironment?: string;
  /** Caller's district scope: '*' = all; list = assigned districts (+ unattributed legacy farmers). */
  districtScope?: '*' | string[];
  districtId?: string;
  mandalId?: string;
  villageId?: string;
}

export class FarmerService {
  /**
   * Retrieves profile for the authenticated farmer
   */
  static async getProfile(farmerId: string) {
    const farmer = await prisma.farmer.findUnique({
      where: { id: farmerId },
      include: {
        devices: true,
        _count: {
          select: {
            orchardRequests: true,
            consultations: true,
            notifications: { where: { isRead: false } },
            fertilizerRequests: true,
            diseaseRequests: true,
            labourRequests: true,
            agriProductListings: true,
            agriProductRequests: true,
          },
        },
      },
    });

    if (!farmer) {
      throw new AppError('Farmer profile not found', 404);
    }

    return farmer;
  }

  /**
   * Comprehensive paginated farmer directory with search & filters (Admin/Expert view)
   */
  static async listAll(filter?: ListFarmersFilter) {
    const page = Math.max(1, Number(filter?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filter?.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = { dataEnvironment: filter?.dataEnvironment ?? 'PRODUCTION' };
    const and: any[] = [];
    const scope = filter?.districtScope;
    if (scope && scope !== '*') and.push({ OR: [{ districtId: { in: scope } }, { districtId: null }] });
    if (filter?.districtId) {
      if (scope && scope !== '*' && !scope.includes(filter.districtId)) throw new AppError('You do not have access to this district.', 403);
      where.districtId = filter.districtId;
    }
    if (filter?.mandalId) where.mandalId = filter.mandalId;
    if (filter?.villageId) where.villageId = filter.villageId;
    if (and.length) where.AND = and;

    if (filter?.state) {
      where.state = { contains: filter.state, mode: 'insensitive' };
    }

    if (filter?.district) {
      where.district = { contains: filter.district, mode: 'insensitive' };
    }

    if (filter?.primaryCrop) {
      where.primaryCrop = { contains: filter.primaryCrop, mode: 'insensitive' };
    }

    if (filter?.search) {
      const q = filter.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { phoneNumber: { contains: q } },
        { village: { contains: q, mode: 'insensitive' } },
        { district: { contains: q, mode: 'insensitive' } },
        { primaryCrop: { contains: q, mode: 'insensitive' } },
      ];
    }

    const sortField = filter?.sortBy || 'createdAt';
    const sortDirection = filter?.sortOrder || 'desc';

    const [total, farmers] = await Promise.all([
      prisma.farmer.count({ where }),
      prisma.farmer.findMany({
        where,
        include: {
          devices: {
            select: { platform: true, lastActive: true },
            take: 1,
            orderBy: { lastActive: 'desc' },
          },
          _count: {
            select: {
              orchardRequests: true,
              consultations: true,
              fertilizerRequests: true,
              diseaseRequests: true,
              labourRequests: true,
              agriProductListings: true,
              agriProductRequests: true,
            },
          },
        },
        orderBy: { [sortField]: sortDirection },
        skip,
        take: limit,
      }),
    ]);

    return {
      farmers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Complete 360-degree Farmer Dossier for Admin view
   */
  static async getFarmerDossier(farmerId: string, view?: { dataEnvironment: string; districtScope?: '*' | string[] }) {
    if (view) {
      const f = await prisma.farmer.findUnique({ where: { id: farmerId }, select: { districtId: true, dataEnvironment: true } });
      const scope = view.districtScope;
      const inScope = !scope || scope === '*' || !f?.districtId || scope.includes(f.districtId);
      if (!f || !inScope || f.dataEnvironment !== view.dataEnvironment) throw new AppError('Farmer profile not found', 404);
    }
    const farmer = await prisma.farmer.findUnique({
      where: { id: farmerId },
      include: {
        devices: true,
        orchardRequests: {
          select: {
            id: true,
            status: true,
            submittedAt: true,
            landDetails: true,
            expert: { select: { name: true, specialization: true } },
          },
          orderBy: { submittedAt: 'desc' },
          take: 5,
        },
        fertilizerRequests: {
          select: {
            id: true,
            status: true,
            cropType: true,
            landAcres: true,
            soilType: true,
            submittedAt: true,
            expert: { select: { name: true } },
          },
          orderBy: { submittedAt: 'desc' },
          take: 5,
        },
        diseaseRequests: {
          select: {
            id: true,
            status: true,
            cropType: true,
            affectedPart: true,
            submittedAt: true,
            treatment: { select: { diseaseName: true, severity: true } },
          },
          orderBy: { submittedAt: 'desc' },
          take: 5,
        },
        labourRequests: {
          select: {
            id: true,
            status: true,
            taskType: true,
            labourersRequired: true,
            dailyWage: true,
            submittedAt: true,
          },
          orderBy: { submittedAt: 'desc' },
          take: 5,
        },
        agriProductListings: {
          select: {
            id: true,
            productName: true,
            variety: true,
            price: true,
            priceUnit: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        agriProductRequests: {
          select: {
            id: true,
            productName: true,
            requiredQuantity: true,
            quantityUnit: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        consultations: {
          select: {
            id: true,
            category: true,
            mode: true,
            status: true,
            scheduledAt: true,
            expert: { select: { name: true } },
          },
          orderBy: { scheduledAt: 'desc' },
          take: 5,
        },
        _count: {
          select: {
            orchardRequests: true,
            fertilizerRequests: true,
            diseaseRequests: true,
            labourRequests: true,
            agriProductListings: true,
            agriProductRequests: true,
            consultations: true,
          },
        },
      },
    });

    if (!farmer) {
      throw new AppError('Farmer profile not found', 404);
    }

    return farmer;
  }

  /**
   * Updates profile fields for the farmer
   */
  static async updateProfile(farmerId: string, data: UpdateFarmerDto) {
    return await prisma.farmer.update({
      where: { id: farmerId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.photoUrl !== undefined ? { photoUrl: data.photoUrl } : {}),
        ...(data.village !== undefined ? { village: data.village } : {}),
        ...(data.district !== undefined ? { district: data.district } : {}),
        ...(data.state !== undefined ? { state: data.state } : {}),
        ...(data.landAcres !== undefined ? { landAcres: data.landAcres } : {}),
        ...(data.primaryCrop !== undefined ? { primaryCrop: data.primaryCrop } : {}),
        ...(data.languageCode !== undefined ? { languageCode: data.languageCode } : {}),
      },
    });
  }

  /**
   * Administrative update of farmer profile with audit logging
   */
  static async updateFarmerByAdmin(
    farmerId: string,
    data: UpdateFarmerDto,
    adminId?: string,
    adminEmail?: string,
    ipAddress?: string
  ) {
    const existing = await prisma.farmer.findUnique({
      where: { id: farmerId },
    });

    if (!existing) {
      throw new AppError('Farmer not found', 404);
    }

    const updated = await prisma.farmer.update({
      where: { id: farmerId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.village !== undefined ? { village: data.village } : {}),
        ...(data.district !== undefined ? { district: data.district } : {}),
        ...(data.state !== undefined ? { state: data.state } : {}),
        ...(data.landAcres !== undefined ? { landAcres: data.landAcres } : {}),
        ...(data.primaryCrop !== undefined ? { primaryCrop: data.primaryCrop } : {}),
        ...(data.languageCode !== undefined ? { languageCode: data.languageCode } : {}),
      },
    });

    // Record administrative update in AuthAuditLog
    try {
      await prisma.authAuditLog.create({
        data: {
          userId: adminId || 'admin',
          userType: 'ADMIN',
          userName: 'Admin Staff',
          userEmail: adminEmail || 'admin@kissanmithar.in',
          action: 'LOGIN', // Reuse existing enum with metadata
          ipAddress: ipAddress || null,
          metadata: {
            actionType: 'FARMER_PROFILE_UPDATED',
            farmerId,
            farmerName: existing.name,
            farmerPhone: existing.phoneNumber,
            changes: data as any,
          },
        },
      });
    } catch {
      // Non-blocking audit failure
    }

    return updated;
  }

  /**
   * Staff-assisted farmer registration (field agents, support desk).
   * The farmer later signs in on the mobile app with the same phone number via OTP,
   * which links to this record (farmer upsert is keyed by phone number).
   */
  static async createFarmerByStaff(data: CreateFarmerDto, actor?: { userId?: string; email?: string; ip?: string }) {
    const phoneNumber = normalizeIndianPhone(data.phoneNumber);
    if (!phoneNumber) throw new AppError('Enter a valid 10-digit Indian mobile number', 400);

    const existing = await prisma.farmer.findUnique({ where: { phoneNumber } });
    if (existing) throw new AppError('A farmer with this phone number is already registered', 409);

    const farmer = await prisma.farmer.create({
      data: {
        firebaseUid: `staff_registered_${phoneNumber.replace(/\D/g, '')}`,
        phoneNumber,
        name: data.name.trim(),
        village: data.village?.trim() || null,
        district: data.district?.trim() || null,
        state: data.state?.trim() || null,
        landAcres: data.landAcres ?? 0,
        primaryCrop: data.primaryCrop?.trim() || null,
        languageCode: data.languageCode || 'en',
      },
    });

    try {
      await prisma.authAuditLog.create({
        data: {
          userId: actor?.userId || 'staff',
          userType: 'ADMIN',
          userEmail: actor?.email || null,
          action: 'LOGIN',
          ipAddress: actor?.ip || null,
          metadata: { actionType: 'FARMER_REGISTERED_BY_STAFF', farmerId: farmer.id },
        },
      });
    } catch {
      // Non-blocking audit failure (the gateway also records FARMER_CREATED)
    }
    return farmer;
  }

  /** Distinct, non-empty filter values for the staff farmer directory. */
  static async facets() {
    const distinct = async (field: 'district' | 'state' | 'primaryCrop') => {
      const rows = await prisma.farmer.findMany({
        where: { [field]: { not: null } },
        distinct: [field],
        select: { [field]: true },
        orderBy: { [field]: 'asc' },
      });
      return rows.map((r: any) => r[field]).filter((v: string | null) => v && v.trim());
    };
    const [districts, states, crops] = await Promise.all([distinct('district'), distinct('state'), distinct('primaryCrop')]);
    return { districts, states, crops };
  }
}
