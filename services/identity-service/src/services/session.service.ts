import crypto from 'crypto';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthSession as AuthSessionRow } from '@prisma/client';

/**
 * Keeps a farmer logged in on their phone until they log out.
 *
 * The app holds a refresh token (random, stored here only as a SHA-256 hash) next to a short
 * access token. Each refresh replaces the token with a new one in the same "family" and moves
 * the idle expiry forward, so a farmer who opens the app at least once a year stays logged in.
 *
 * Rural networks drop replies: if a replaced token comes back while the token that replaced it
 * was never used, the app most likely never received it, so a new one is issued instead (the
 * unused one is retired as SUPERSEDED).
 *
 * If a replaced token comes back after its replacement was used, or a SUPERSEDED token is used,
 * two holders exist and someone may have copied it: the whole family is revoked. Within
 * REFRESH_GRACE_MS that is treated as two refreshes racing and only answered with REFRESH_STALE.
 *
 * Errors are 401 with `details.code`: SESSION_INVALID, SESSION_EXPIRED, SESSION_REVOKED, REFRESH_STALE.
 */

export const REFRESH_PREFIX = 'kmr1.';
export const REFRESH_GRACE_MS = 60 * 1000;

const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const newRefreshToken = () => REFRESH_PREFIX + crypto.randomBytes(32).toString('base64url');
const idleExpiry = () => new Date(Date.now() + env.FARMER_SESSION_IDLE_DAYS * 24 * 3600 * 1000);
const clip = (value: string | undefined | null, max: number) => (value ? String(value).slice(0, max) : null);

export const hashRefreshToken = sha256;

const sessionError = (code: string) => new AppError('Please log in again.', 401, { code });

export interface SessionContext {
  deviceLabel?: string;
  userAgent?: string;
  ip?: string;
}

export class SessionService {
  /** A new session for a user who just proved who they are. */
  static async start(userId: string, role: string, ctx: SessionContext = {}) {
    const refreshToken = newRefreshToken();
    const session = await prisma.authSession.create({
      data: {
        userId,
        role,
        familyId: crypto.randomUUID(),
        refreshTokenHash: sha256(refreshToken),
        deviceLabel: clip(ctx.deviceLabel, 120),
        userAgent: clip(ctx.userAgent, 300),
        ipAddress: clip(ctx.ip, 64),
        expiresAt: idleExpiry(),
      },
    });
    return { session, refreshToken };
  }

  /** Exchanges a refresh token for a new one. */
  static async rotate(refreshToken: string, ctx: SessionContext = {}) {
    if (typeof refreshToken !== 'string' || !refreshToken.startsWith(REFRESH_PREFIX) || refreshToken.length > 200) {
      throw sessionError('SESSION_INVALID');
    }
    const current = await prisma.authSession.findUnique({ where: { refreshTokenHash: sha256(refreshToken) } });
    if (!current) throw sessionError('SESSION_INVALID');

    if (current.revokedAt) {
      if (current.revokeReason === 'ROTATED') {
        const reissued = await this.reissueIfReplacementUnused(current, ctx);
        if (reissued) return reissued;
        if (Date.now() - current.revokedAt.getTime() < REFRESH_GRACE_MS) throw sessionError('REFRESH_STALE');
      }
      if (current.revokeReason === 'ROTATED' || current.revokeReason === 'SUPERSEDED') {
        await this.revokeFamily(current.familyId, 'REUSE_DETECTED');
        logger.warn({ userId: current.userId, familyId: current.familyId }, 'Replaced refresh token used again — session revoked');
      }
      throw sessionError('SESSION_REVOKED');
    }
    if (current.expiresAt.getTime() <= Date.now()) throw sessionError('SESSION_EXPIRED');

    // Create the replacement first, then retire the current row only if nobody else did.
    // Without a transaction, a failure in between leaves the old token working (safe to retry).
    const { next, nextToken } = await this.createSuccessor(current, ctx);
    const retired = await prisma.authSession.updateMany({
      where: { id: current.id, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'ROTATED', replacedById: next.id, lastUsedAt: new Date() },
    });
    if (retired.count !== 1) {
      await prisma.authSession.delete({ where: { id: next.id } }).catch(() => undefined);
      throw sessionError('REFRESH_STALE');
    }
    return { session: next, refreshToken: nextToken };
  }

  /**
   * `current` was already replaced. If its replacement was never used, the app most likely
   * never got it (the reply was lost): issue a new replacement and retire the unused one.
   */
  private static async reissueIfReplacementUnused(current: AuthSessionRow, ctx: SessionContext) {
    if (!current.replacedById) return null;
    const replacement = await prisma.authSession.findUnique({ where: { id: current.replacedById } });
    if (!replacement || replacement.revokedAt || replacement.expiresAt.getTime() <= Date.now()) return null;

    const { next, nextToken } = await this.createSuccessor(current, ctx);
    const superseded = await prisma.authSession.updateMany({
      where: { id: replacement.id, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'SUPERSEDED', replacedById: next.id },
    });
    if (superseded.count !== 1) {
      await prisma.authSession.delete({ where: { id: next.id } }).catch(() => undefined);
      throw sessionError('REFRESH_STALE');
    }
    await prisma.authSession.update({ where: { id: current.id }, data: { replacedById: next.id, lastUsedAt: new Date() } });
    logger.info({ userId: current.userId, familyId: current.familyId }, 'Refresh reply was lost — token re-issued');
    return { session: next, refreshToken: nextToken };
  }

  private static async createSuccessor(current: AuthSessionRow, ctx: SessionContext) {
    const nextToken = newRefreshToken();
    const next = await prisma.authSession.create({
      data: {
        userId: current.userId,
        role: current.role,
        familyId: current.familyId,
        refreshTokenHash: sha256(nextToken),
        deviceLabel: clip(ctx.deviceLabel, 120) ?? current.deviceLabel,
        userAgent: clip(ctx.userAgent, 300) ?? current.userAgent,
        ipAddress: clip(ctx.ip, 64) ?? current.ipAddress,
        expiresAt: idleExpiry(),
      },
    });
    return { next, nextToken };
  }

  /** Ends the session the refresh token belongs to (all its replacements included). */
  static async revokeByToken(refreshToken: string, reason = 'LOGOUT'): Promise<boolean> {
    if (typeof refreshToken !== 'string' || !refreshToken.startsWith(REFRESH_PREFIX)) return false;
    const row = await prisma.authSession.findUnique({ where: { refreshTokenHash: sha256(refreshToken) } });
    if (!row) return false;
    await this.revokeFamily(row.familyId, reason);
    return true;
  }

  static async revokeFamily(familyId: string, reason: string): Promise<number> {
    const result = await prisma.authSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return result.count;
  }

  /** Housekeeping: sessions that ended or expired more than 30 days ago. */
  static async purgeOld(): Promise<number> {
    const cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const result = await prisma.authSession.deleteMany({
      where: { OR: [{ revokedAt: { lt: cutoff } }, { expiresAt: { lt: cutoff } }] },
    });
    return result.count;
  }
}
