import { Request } from 'express';
import { AuthenticatedRequest } from '../types/index.js';
import { AuditEntry, getRbacRepository } from './repository.js';

const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

/** Keys that must never be written to the audit trail. */
const SECRET_KEYS = /^(password|newPassword|currentPassword|passwordHash|token|idToken|accessToken|refreshToken|otp|secret|apiKey|authorization)$/i;

export function sanitizeForAudit(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeForAudit(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.test(k) ? '[redacted]' : sanitizeForAudit(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

export function requestMeta(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null,
    userAgent: (req.headers['user-agent'] as string) || null,
    requestId: (req as any).requestId || null,
  };
}

/**
 * Records an access/administrative audit event. Awaited on Lambda (so the
 * write is not frozen with the execution context), fire-and-forget elsewhere.
 */
export async function recordAudit(req: Request | null, entry: AuditEntry): Promise<void> {
  const principal = req ? (req as AuthenticatedRequest).principal : undefined;
  const full: AuditEntry = {
    actorUserId: principal?.userId ?? null,
    actorRole: principal?.roleKey ?? principal?.accountType ?? null,
    actorEmail: principal?.email ?? null,
    ...(req ? requestMeta(req) : {}),
    ...entry,
    previousValue: sanitizeForAudit(entry.previousValue),
    newValue: sanitizeForAudit(entry.newValue),
    metadata: sanitizeForAudit(entry.metadata),
  };
  const write = getRbacRepository().then((repo) => repo.writeAudit(full));
  if (isLambda) await write.catch(() => undefined);
  else void write.catch(() => undefined);
}
