import { prisma } from '../config/db.js';
import { logger } from '../config/logger.js';
import { SessionService } from './session.service.js';

/**
 * Periodic cleanup tasks for production hygiene
 */
export class CleanupService {
  private static intervalId: NodeJS.Timeout | null = null;

  /**
   * Starts periodic cleanup (every 6 hours)
   */
  static start(intervalMs = 6 * 60 * 60 * 1000) {
    // Run once immediately on startup
    this.runAll().catch((err) => logger.error({ err }, 'Initial cleanup failed'));

    this.intervalId = setInterval(() => {
      this.runAll().catch((err) => logger.error({ err }, 'Periodic cleanup failed'));
    }, intervalMs);

    logger.info({ intervalHours: intervalMs / 3600000 }, 'Cleanup service started');
  }

  static stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  static async runAll() {
    await this.cleanExpiredOtps();
    await this.cleanPhoneOtps();
    await this.cleanOldSessions();
    await this.cleanOldAuditLogs();
  }

  /** Delete SMS login codes that expired more than an hour ago (used or not). */
  static async cleanPhoneOtps() {
    try {
      const result = await prisma.phoneOtp.deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
      });
      if (result.count > 0) logger.info({ deletedCount: result.count }, 'Cleaned expired phone OTPs');
    } catch (err) {
      logger.warn({ err }, 'Failed to clean expired phone OTPs');
    }
  }

  /** Delete login sessions that were revoked or expired more than 30 days ago. */
  static async cleanOldSessions() {
    try {
      const count = await SessionService.purgeOld();
      if (count > 0) logger.info({ deletedCount: count }, 'Cleaned old login sessions');
    } catch (err) {
      logger.warn({ err }, 'Failed to clean old login sessions');
    }
  }

  /**
   * Delete expired and used OTPs older than 1 hour
   */
  static async cleanExpiredOtps() {
    try {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const result = await (prisma as any).emailOtp.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: new Date() } },
            { isUsed: true, createdAt: { lt: oneHourAgo } },
          ],
        },
      });
      if (result.count > 0) {
        logger.info({ deletedCount: result.count }, 'Cleaned expired OTPs');
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to clean expired OTPs');
    }
  }

  /**
   * Delete audit logs older than 90 days
   */
  static async cleanOldAuditLogs() {
    try {
      const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const result = await (prisma as any).authAuditLog.deleteMany({
        where: {
          timestamp: { lt: ninetyDaysAgo },
        },
      });
      if (result.count > 0) {
        logger.info({ deletedCount: result.count }, 'Cleaned old audit logs');
      }
    } catch (err) {
      logger.warn({ err }, 'Failed to clean old audit logs');
    }
  }
}
