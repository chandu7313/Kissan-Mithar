import crypto from 'crypto';
import { prisma } from '../config/db.js';
import { OrchardRequestStatus, Prisma } from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';
import { NotificationClient, RealtimeClient } from '../config/clients.js';

export interface CreateOrchardRequestDto {
  farmerId: string;
  /** Client key for this submission attempt (see createRequest). */
  clientRequestId?: string;
  photos: {
    front?: string;
    left?: string;
    right?: string;
    center?: string;
    gallery?: string[];
  };
  gps: {
    latitude: number;
    longitude: number;
    accuracy?: number;
    village?: string;
    district?: string;
    state?: string;
  };
  landDetails: {
    size: string;
    soilType: string;
    waterSources: string[];
    electricity?: boolean;
    drip?: boolean;
    existingCrops: string[];
  };
  notes?: string;
  surveyMapUrl?: string;
  surveyMapType?: string;
  preferences?: {
    budget?: number;
    expectedGoal?: string;
    preferredOrchards?: string[];
    needExpertSuggestion?: boolean;
    notes?: string;
  };
  voiceNoteUrl?: string;
}

export interface CreateOrchardReportDto {
  summary: string;
  recommendedVarieties: Array<{
    crop: string;
    variety: string;
    yieldPerAcre: string;
    plantingSeason: string;
  }>;
  plantationLayout: {
    rowSpacingMeters: number;
    plantSpacingMeters: number;
    totalPlantsEstimate: number;
  };
  waterRequirement: string;
  soilTreatment: string;
  fertilizerSchedule?: string;
  pestControl: string;
  estimatedBudget: number;
  projectedRoi?: string;
  implementationTimeline?: string;
  governmentSchemes?: string;
  maintenanceCalendar?: string;
  pdfUrl?: string;
}

export class OrchardService {
  /** Ranks the stages so "has this request reached PLAN_READY yet?" is a comparison. */
  private static readonly STAGE_ORDER: OrchardRequestStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'EXPERT_ASSIGNED', 'PLAN_READY', 'COMPLETED'];

  private static readonly REQUEST_INCLUDE = {
    farmer: { select: { id: true, name: true, phoneNumber: true, village: true } },
  } as const;

  /**
   * Key used when an older app version sends none: identical content from the same farmer within the same
   * ten minutes is one submission. (New app versions always send their own clientRequestId.)
   */
  private static fallbackKey(dto: CreateOrchardRequestDto): string {
    const { farmerId: _farmerId, clientRequestId: _key, ...content } = dto;
    const hash = crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 32);
    return `auto-${hash}-${Math.floor(Date.now() / 600_000)}`;
  }

  /**
   * Creates a new Orchard / Crop Planning survey submission, exactly once per submission attempt.
   *
   * The (farmerId, clientRequestId) pair is unique in the database, so a retry after a lost response, a
   * double tap, or two simultaneous requests all resolve to the same stored request. Only the call that
   * actually creates the row sends notifications and staff broadcasts.
   */
  static async createRequest(dto: CreateOrchardRequestDto): Promise<{ request: any; created: boolean }> {
    const clientRequestId = dto.clientRequestId ?? this.fallbackKey(dto);
    const existingWhere = { farmerId: dto.farmerId, clientRequestId };

    const already = await prisma.orchardRequest.findFirst({ where: existingWhere, include: this.REQUEST_INCLUDE });
    if (already) return { request: already, created: false };

    let request;
    try {
      request = await prisma.orchardRequest.create({
        data: {
          farmerId: dto.farmerId,
          clientRequestId,
          surveyMapUrl: dto.surveyMapUrl,
          surveyMapType: dto.surveyMapType,
          photos: dto.photos as any,
          gps: dto.gps as any,
          landDetails: dto.landDetails as any,
          preferences: dto.preferences as any,
          notes: dto.notes,
          voiceNoteUrl: dto.voiceNoteUrl,
          status: 'SUBMITTED',
        },
        include: this.REQUEST_INCLUDE,
      });
    } catch (err) {
      // Lost the race against a simultaneous submission with the same key: return the winner's row.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await prisma.orchardRequest.findFirst({ where: existingWhere, include: this.REQUEST_INCLUDE });
        if (winner) return { request: winner, created: false };
      }
      throw err;
    }

    // The row is committed. Tell the farmer and the staff dashboards together (not one after the other);
    // a failure in either never fails the submission.
    await Promise.allSettled([
      NotificationClient.sendNotification({
        farmerId: dto.farmerId,
        title: 'Crop & Orchard Planning Survey Submitted',
        body: 'Your land survey has been received. Our horticultural experts are reviewing your soil & layout.',
        type: 'SUCCESS',
        deepLink: '/orchard/plan-tracker',
        data: { requestId: request.id },
      }),
      RealtimeClient.emit('new_orchard_request', request, 'room:staff'),
    ]);

    return { request, created: true };
  }

  /**
   * Retrieves one page of orchard requests (newest first) with their relations.
   */
  static async getRequests(filter: {
    farmerId?: string;
    expertId?: string;
    status?: OrchardRequestStatus;
    page?: number;
    limit?: number;
  }) {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 100;
    const where = {
      ...(filter.farmerId ? { farmerId: filter.farmerId } : {}),
      ...(filter.expertId ? { expertId: filter.expertId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.orchardRequest.findMany({
        where,
        include: {
          report: true,
          farmer: {
            select: {
              id: true,
              name: true,
              phoneNumber: true,
              village: true,
              district: true,
              state: true,
              landAcres: true,
              primaryCrop: true,
            },
          },
          expert: {
            select: {
              id: true,
              name: true,
              specialization: true,
              rating: true,
              phoneNumber: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.orchardRequest.count({ where }),
    ]);

    return { items, pagination: { page, limit, total, hasMore: page * limit < total } };
  }

  /**
   * Retrieves a single orchard request by ID with all related data
   */
  static async getRequestById(id: string) {
    const request = await prisma.orchardRequest.findUnique({
      where: { id },
      include: {
        report: true,
        expert: true,
        farmer: {
          select: {
            id: true,
            name: true,
            phoneNumber: true,
            village: true,
            district: true,
            state: true,
            landAcres: true,
            primaryCrop: true,
          },
        },
      },
    });

    if (!request) {
      throw new AppError('Orchard request not found', 404);
    }

    return request;
  }

  /**
   * Updates details of an orchard request
   */
  static async updateRequestDetails(id: string, details: any) {
    const request = await prisma.orchardRequest.findUnique({
      where: { id },
      include: { farmer: true }
    });

    if (!request) {
      throw new AppError('Orchard request not found', 404);
    }

    // Update Farmer
    if (details.farmerName || details.phoneNumber) {
      await prisma.farmer.update({
        where: { id: request.farmerId },
        data: {
          ...(details.farmerName ? { name: details.farmerName } : {}),
          ...(details.phoneNumber ? { phoneNumber: details.phoneNumber } : {})
        }
      });
    }

    // Prepare updated JSON fields
    const updatedGps = { ...(request.gps as any) };
    if (details.village !== undefined) updatedGps.village = details.village;
    if (details.district !== undefined) updatedGps.district = details.district;
    if (details.state !== undefined) updatedGps.state = details.state;

    const updatedLandDetails = { ...(request.landDetails as any) };
    if (details.landSize !== undefined) updatedLandDetails.size = details.landSize;
    if (details.soilType !== undefined) updatedLandDetails.soilType = details.soilType;
    if (details.waterSources !== undefined) updatedLandDetails.waterSources = details.waterSources;
    if (details.existingCrops !== undefined) updatedLandDetails.existingCrops = details.existingCrops;
    if (details.drip !== undefined) updatedLandDetails.drip = details.drip;
    if (details.electricity !== undefined) updatedLandDetails.electricity = details.electricity;

    const updatedRequest = await prisma.orchardRequest.update({
      where: { id },
      data: {
        gps: updatedGps,
        landDetails: updatedLandDetails,
      },
      include: {
        farmer: {
          select: {
            id: true,
            name: true,
            phoneNumber: true,
            village: true,
            district: true,
            state: true,
            landAcres: true,
            primaryCrop: true,
          }
        },
        expert: true,
        report: true,
      }
    });

    return updatedRequest;
  }

  /**
   * Updates status of an orchard request.
   * Setting the status it already has is a no-op: nothing is written, and no notification or broadcast is sent.
   */
  static async updateStatus(
    id: string,
    newStatus: OrchardRequestStatus,
    expertId?: string
  ) {
    const current = await prisma.orchardRequest.findUnique({ where: { id }, select: { id: true, status: true, expertId: true } });
    if (!current) {
      throw new AppError('Orchard request not found', 404);
    }

    let validExpertId: string | undefined = undefined;
    if (expertId) {
      try {
        const exp = await prisma.expert.findUnique({ where: { id: expertId }, select: { id: true } });
        if (exp) validExpertId = exp.id;
      } catch {
        // Ignore lookup error if offline/mock
      }
    }

    const sameExpert = !validExpertId || validExpertId === current.expertId;
    if (current.status === newStatus && sameExpert) {
      return await prisma.orchardRequest.findUnique({ where: { id }, include: { farmer: true, expert: true } });
    }

    const updated = await prisma.orchardRequest.update({
      where: { id },
      data: {
        status: newStatus,
        ...(validExpertId ? { expertId: validExpertId } : {}),
      },
      include: {
        farmer: true,
        expert: true,
      },
    });

    await this.publishStatusChange(updated, newStatus);
    return updated;
  }

  /** Notifies the farmer and the staff dashboards about a status change, together. Never throws. */
  private static async publishStatusChange(updated: any, newStatus: OrchardRequestStatus) {
    // Status change push notification
    const statusNotificationMap: Record<OrchardRequestStatus, { title: string; body: string }> = {
      SUBMITTED: {
        title: 'Crop & Orchard Plan Submitted',
        body: 'Your crop and orchard planning request is in queue.',
      },
      UNDER_REVIEW: {
        title: 'Survey Under Review',
        body: 'Our agronomist is analyzing your soil type, GPS boundary, and water sources.',
      },
      EXPERT_ASSIGNED: {
        title: 'Expert Assigned',
        body: `A horticulture specialist${updated.expert ? ` (${updated.expert.name})` : ''} has been assigned to craft your plantation plan.`,
      },
      PLAN_READY: {
        title: 'Your Crop & Orchard Plan is Ready!',
        body: 'Tap to view your complete tree layout, water schedule, and estimated yield report.',
      },
      COMPLETED: {
        title: 'Crop & Orchard Plan Finalized',
        body: 'Your plantation design has been finalized. Download your PDF report anytime.',
      },
    };

    const notif = statusNotificationMap[newStatus];
    await Promise.allSettled([
      notif && updated.farmerId
        ? NotificationClient.sendNotification({
            farmerId: updated.farmerId,
            title: notif.title,
            body: notif.body,
            type: newStatus === 'PLAN_READY' ? 'SUCCESS' : 'INFO',
            deepLink: newStatus === 'PLAN_READY' ? '/orchard/report' : '/orchard/plan-tracker',
            data: { requestId: updated.id, status: newStatus },
          })
        : Promise.resolve(),
      // Broadcast status update to admin/expert dashboards in real-time
      RealtimeClient.emit('updated_orchard_request', updated, 'room:staff'),
    ]);
  }

  /**
   * Creates or updates an expert-generated OrchardReport.
   * The report and the move to PLAN_READY are saved together. Re-sending a report updates it without
   * notifying the farmer again, and never moves a request backwards from PLAN_READY / COMPLETED.
   */
  static async createReport(orchardRequestId: string, dto: CreateOrchardReportDto) {
    const current = await prisma.orchardRequest.findUnique({ where: { id: orchardRequestId }, select: { id: true, status: true } });
    if (!current) {
      throw new AppError('Orchard request not found', 404);
    }

    const fields = {
      summary: dto.summary,
      recommendedVarieties: dto.recommendedVarieties as any,
      plantationLayout: dto.plantationLayout as any,
      waterRequirement: dto.waterRequirement,
      soilTreatment: dto.soilTreatment,
      fertilizerSchedule: dto.fertilizerSchedule,
      pestControl: dto.pestControl,
      estimatedBudget: dto.estimatedBudget,
      projectedRoi: dto.projectedRoi,
      implementationTimeline: dto.implementationTimeline,
      governmentSchemes: dto.governmentSchemes,
      maintenanceCalendar: dto.maintenanceCalendar,
      pdfUrl: dto.pdfUrl,
    };
    const advances = this.STAGE_ORDER.indexOf(current.status) < this.STAGE_ORDER.indexOf('PLAN_READY');

    const report = await prisma.$transaction(async (tx) => {
      const saved = await tx.orchardReport.upsert({
        where: { orchardRequestId },
        update: fields,
        create: { orchardRequestId, ...fields },
      });
      if (advances) {
        await tx.orchardRequest.update({ where: { id: orchardRequestId }, data: { status: 'PLAN_READY' } });
      }
      return saved;
    });

    if (advances) {
      const updated = await prisma.orchardRequest.findUnique({ where: { id: orchardRequestId }, include: { farmer: true, expert: true } });
      await this.publishStatusChange(updated, 'PLAN_READY');
    }

    return report;
  }
}
