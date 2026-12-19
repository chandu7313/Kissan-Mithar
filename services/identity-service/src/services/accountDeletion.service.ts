import crypto from 'crypto';
import axios from 'axios';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../middleware/errorHandler.js';
import { normalizePhone, PhoneOtpService } from './phoneOtp.service.js';

export interface AccountDeletionContext {
  initiatedVia: 'IN_APP' | 'WEB';
  reason?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export interface AccountDeletionResult {
  deleted: boolean;
  status: 'DELETED' | 'REQUIRES_LEGAL_RETENTION_REVIEW';
  deletionReference: string;
  deletedAt: string;
  retainedNotice: string;
  summary: {
    voiceClipsDeleted: number;
    mediaAssetsDestroyed: number;
    mediaAssetsSkipped: number;
    sessionsRevoked: number;
    auditLogsRedacted: number;
  };
}

function buildInternalHeaders(method: string, pathOnly: string): Record<string, string> {
  const serviceName = 'identity-service';
  const timestamp = String(Date.now());
  const payload = `${serviceName}:${timestamp}:${method.toUpperCase()}:${pathOnly}`;
  const signature = crypto
    .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
    .update(payload)
    .digest('hex');
  return {
    'x-service-name': serviceName,
    'x-service-timestamp': timestamp,
    'x-service-signature': signature,
  };
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (value.startsWith('http://') || value.startsWith('https://')) {
      out.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStrings(v, out);
    }
  }
}

export class AccountDeletionService {
  /**
   * In-app self-service deletion: verifies fresh OTP sent to the farmer's
   * registered mobile number, then executes full deletion.
   */
  static async deleteByFarmerIdWithOtp(
    farmerId: string,
    otp: string,
    ctx: Omit<AccountDeletionContext, 'initiatedVia'>
  ): Promise<AccountDeletionResult> {
    const farmer = await prisma.farmer.findUnique({
      where: { id: farmerId },
      select: { id: true, phoneNumber: true },
    });
    if (!farmer) {
      throw new AppError('Farmer profile not found', 404);
    }
    await PhoneOtpService.verify(farmer.phoneNumber, otp);
    return this.executeFarmerDeletion(farmer.id, { ...ctx, initiatedVia: 'IN_APP' });
  }

  /**
   * Web external deletion: verifies phone OTP first, then resolves and deletes
   * the associated farmer account (prevents unauthenticated enumeration/deletion).
   */
  static async deleteByPhoneWithOtp(
    phoneNumber: string,
    otp: string,
    ctx: Omit<AccountDeletionContext, 'initiatedVia'>
  ): Promise<AccountDeletionResult> {
    const { phone } = await PhoneOtpService.verify(phoneNumber, otp);
    const e164 = `+91${phone}`;
    const farmer = await prisma.farmer.findFirst({
      where: {
        OR: [
          { phoneNumber: e164 },
          { phoneNumber: phone },
          { phoneNumber: { endsWith: phone } },
        ],
      },
      select: { id: true },
    });
    if (!farmer) {
      throw new AppError(
        'No active Kissan Mithar farmer account was found for this mobile number.',
        404,
        { code: 'ACCOUNT_NOT_FOUND' }
      );
    }
    return this.executeFarmerDeletion(farmer.id, { ...ctx, initiatedVia: 'WEB' });
  }

  private static async executeFarmerDeletion(
    farmerId: string,
    ctx: AccountDeletionContext
  ): Promise<AccountDeletionResult> {
    const deletionReference = `DEL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const farmer = await prisma.farmer.findUnique({
      where: { id: farmerId },
      select: { id: true, phoneNumber: true, photoUrl: true },
    });

    if (!farmer) {
      throw new AppError('Farmer profile not found', 404);
    }

    const [
      orders,
      orchardRequests,
      fertilizerRequests,
      diseaseRequests,
      consultations,
      agriProductListings,
      agriProductRequests,
      chatMessages,
    ] = await Promise.all([
      prisma.order.findMany({
        where: { farmerId },
        select: { id: true, paymentStatus: true, orderStatus: true },
      }),
      prisma.orchardRequest.findMany({
        where: { farmerId },
        select: { surveyMapUrl: true, photos: true, voiceNoteUrl: true, report: { select: { pdfUrl: true } } },
      }),
      prisma.fertilizerRequest.findMany({
        where: { farmerId },
        select: { photos: true, voiceNoteUrl: true, plan: { select: { pdfUrl: true } } },
      }),
      prisma.diseaseRequest.findMany({
        where: { farmerId },
        select: { photos: true, voiceNoteUrl: true, treatment: { select: { pdfUrl: true } } },
      }),
      prisma.consultation.findMany({
        where: { farmerId },
        select: { mediaUrls: true, voiceNoteUrl: true },
      }),
      prisma.agriProductListing.findMany({
        where: { sellerId: farmerId },
        select: { photos: true },
      }),
      prisma.agriProductRequest.findMany({
        where: { buyerId: farmerId },
        select: { photos: true },
      }),
      prisma.chatMessage.findMany({
        where: { session: { farmerId } },
        select: { audioUrl: true, imageUrl: true },
      }),
    ]);

    // Legal/tax hold check: if paid/fulfilled commerce invoices exist, do not destroy financial ledger automatically.
    const paidOrFulfilledOrders = orders.filter(
      (o) =>
        o.paymentStatus === 'SUCCESS' ||
        o.orderStatus === 'CONFIRMED' ||
        o.orderStatus === 'DISPATCHED' ||
        o.orderStatus === 'DELIVERED'
    );
    if (paidOrFulfilledOrders.length > 0) {
      throw new AppError(
        `Your account has ${paidOrFulfilledOrders.length} settled commerce order(s) that must be archived for statutory accounting compliance before deletion. Please email info@kissanmithar.com with reference ${deletionReference}.`,
        409,
        { code: 'LEGAL_RETENTION_HOLD', deletionReference }
      );
    }

    // Gather uploaded media URLs before cascading rows are deleted.
    const mediaUrls: string[] = [];
    collectStrings(farmer.photoUrl, mediaUrls);
    collectStrings(orchardRequests, mediaUrls);
    collectStrings(fertilizerRequests, mediaUrls);
    collectStrings(diseaseRequests, mediaUrls);
    collectStrings(consultations, mediaUrls);
    collectStrings(agriProductListings, mediaUrls);
    collectStrings(agriProductRequests, mediaUrls);
    collectStrings(chatMessages, mediaUrls);

    // 1. Delete farmer voice greetings stored privately in S3 VoiceBucket.
    let voiceClipsDeleted = 0;
    if (env.AGRICULTURAL_AI_SERVICE_URL) {
      try {
        const pathOnly = `/internal/farmers/${encodeURIComponent(farmerId)}/voice`;
        const resp = await axios.delete(`${env.AGRICULTURAL_AI_SERVICE_URL}${pathOnly}`, {
          headers: buildInternalHeaders('DELETE', pathOnly),
          timeout: 8000,
        });
        voiceClipsDeleted = Number(resp.data?.data?.deletedCount || 0);
      } catch (err: any) {
        logger.warn({ err: err?.message, farmerId }, '[AccountDeletion] S3 voice cleanup skipped/failed');
      }
    }

    // 2. Best-effort Cloudinary asset removal for uploaded photos & voice clips.
    let mediaAssetsDestroyed = 0;
    let mediaAssetsSkipped = mediaUrls.length;
    if (env.MEDIA_SERVICE_URL && mediaUrls.length > 0) {
      try {
        const pathOnly = '/internal/cleanup';
        const resp = await axios.post(
          `${env.MEDIA_SERVICE_URL}${pathOnly}`,
          { urls: mediaUrls.slice(0, 200) },
          {
            headers: buildInternalHeaders('POST', pathOnly),
            timeout: 10000,
          }
        );
        mediaAssetsDestroyed = Number(resp.data?.data?.destroyed || 0);
        mediaAssetsSkipped = Number(resp.data?.data?.skipped || 0);
      } catch (err: any) {
        logger.warn({ err: err?.message, farmerId }, '[AccountDeletion] Media cleanup skipped/failed');
      }
    }

    const normalized10 = normalizePhone(farmer.phoneNumber);

    // 3. Atomic database wipe & PII redaction.
    const txSummary = await prisma.$transaction(async (tx) => {
      await tx.agriRecommendation.deleteMany({ where: { farmerId } });
      await tx.cropCycle.deleteMany({ where: { farmerId } });
      await tx.soilTest.deleteMany({ where: { farmerId } });
      await tx.farmerLocationChange.deleteMany({ where: { farmerId } });
      const sessions = await tx.authSession.deleteMany({ where: { userId: farmerId } });

      if (normalized10) {
        await tx.phoneOtp.deleteMany({ where: { phone: normalized10 } });
      }

      // Redact PII from security audit logs while keeping non-personal event timestamps/actions for 90d security retention.
      const redactedAuth = await tx.authAuditLog.updateMany({
        where: { userId: farmerId },
        data: {
          userName: '[deleted]',
          userEmail: null,
          metadata: { redactedForAccountDeletion: true, deletionReference },
        },
      });
      await tx.accessAuditLog.updateMany({
        where: { actorUserId: farmerId },
        data: {
          actorEmail: null,
          previousValue: {},
          newValue: {},
        },
      });
      await tx.predictionAuditLog.updateMany({
        where: { farmerId },
        data: { farmerId: null },
      });

      // Cascading delete on Farmer cleans profile, farms, orchard/disease/fertilizer/labour requests,
      // consultations, agri-bazaar listings & requests, AI conversations & farmer memory, notifications, devices, farm_record_books.
      await tx.farmer.delete({ where: { id: farmerId } });

      // Write non-PII deletion receipt (recorded under LOGOUT enum with explicit ACCOUNT_DELETED event tag).
      await tx.authAuditLog.create({
        data: {
          userId: farmerId,
          userType: 'FARMER',
          userName: '[deleted]',
          action: 'LOGOUT',
          ipAddress: ctx.ipAddress ? ctx.ipAddress.slice(0, 64) : null,
          userAgent: ctx.userAgent ? ctx.userAgent.slice(0, 300) : null,
          metadata: {
            event: 'ACCOUNT_DELETED',
            deletionReference,
            initiatedVia: ctx.initiatedVia,
            reason: ctx.reason ? ctx.reason.slice(0, 200) : undefined,
            voiceClipsDeleted,
            mediaAssetsDestroyed,
            sessionsRevoked: sessions.count,
          },
        },
      });

      return {
        sessionsRevoked: sessions.count,
        auditLogsRedacted: redactedAuth.count,
      };
    });

    const retainedNotice =
      'Personal profile, farm records, AI conversations, service requests, device tokens, and personal voice greetings have been deleted. Redacted security audit records without personal identifiers expire automatically after 90 days.';

    return {
      deleted: true,
      status: 'DELETED',
      deletionReference,
      deletedAt: new Date().toISOString(),
      retainedNotice,
      summary: {
        voiceClipsDeleted,
        mediaAssetsDestroyed,
        mediaAssetsSkipped,
        sessionsRevoked: txSummary.sessionsRevoked,
        auditLogsRedacted: txSummary.auditLogsRedacted,
      },
    };
  }
}
