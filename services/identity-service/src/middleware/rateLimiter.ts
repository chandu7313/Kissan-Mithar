import { createHash } from 'crypto';
import type { Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedis } from '../config/redis.js';
import { verifyHmacSignature } from './auth.js';

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Counters shared by every Lambda copy via Redis; without Redis (or while it is
 * unreachable, see passOnStoreError) each copy counts on its own.
 */
function sharedStore(name: string): RedisStore | undefined {
  const redis = getRedis();
  if (!redis) return undefined;
  const store = new RedisStore({
    prefix: `km:rl:identity:${name}:`,
    // Fail fast while Redis is down; passOnStoreError then lets the request through.
    sendCommand: (command: string, ...args: string[]) =>
      redis.status === 'ready' ? (redis.call(command, ...args) as Promise<any>) : Promise.reject(new Error('redis not ready')),
  });
  // Scripts load eagerly; observe the promises so an unreachable Redis at start-up
  // cannot crash the process (the store reloads them on the next request).
  for (const p of [(store as any).incrementScriptSha, (store as any).getScriptSha]) p?.catch?.(() => {});
  return store;
}

/**
 * The caller's IP. Requests arrive through the API gateway, so req.ip is the
 * gateway's address; the gateway forwards the real one in x-client-ip, which is
 * trusted only when the request carries a valid gateway HMAC signature.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers['x-client-ip'];
  if (typeof forwarded === 'string' && forwarded && verifyHmacSignature(req)) return forwarded;
  return req.ip || 'unknown';
}

/** Phone number (last 10 digits) or e-mail the OTP is for, so limits follow the target, not the IP. */
function otpTarget(req: Request): string | null {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (typeof body.phoneNumber === 'string') {
    const digits = body.phoneNumber.replace(/\D/g, '').slice(-10);
    if (digits) return `phone:${digits}`;
  }
  if (typeof body.email === 'string' && body.email.trim()) return `email:${body.email.trim().toLowerCase()}`;
  return null;
}

const message = (text: string) => ({ success: false, error: { message: text, statusCode: 429 } });
const common = { standardHeaders: true, legacyHeaders: false, passOnStoreError: true } as const;

export const globalLimiter = rateLimit({
  ...common,
  store: sharedStore('global'),
  windowMs: 15 * 60 * 1000,
  max: isDev ? 5000 : 600,
  skip: () => isDev,
  keyGenerator: (req) => `ip:${clientIp(req)}`,
  message: message('Too many requests from this IP, please try again after 15 minutes.'),
});

/** OTP sends per phone / e-mail — 5 per 10 minutes, whichever IPs they come from. */
export const otpSendLimiter = rateLimit({
  ...common,
  store: sharedStore('otp-send'),
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => otpTarget(req) ?? `ip:${clientIp(req)}`,
  message: message('Too many OTP requests. Please wait 10 minutes before trying again.'),
});

/** OTP sends per IP across all numbers — 20 per 10 minutes (stops SMS pumping). */
export const otpSendIpLimiter = rateLimit({
  ...common,
  store: sharedStore('otp-send-ip'),
  windowMs: 10 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => `ip:${clientIp(req)}`,
  message: message('Too many OTP requests from this network. Please wait 10 minutes before trying again.'),
});

/** OTP / reset verification attempts per phone / e-mail — 10 per 10 minutes. */
export const otpVerifyLimiter = rateLimit({
  ...common,
  store: sharedStore('otp-verify'),
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => otpTarget(req) ?? `ip:${clientIp(req)}`,
  message: message('Too many verification attempts. Please request a new OTP.'),
});

/**
 * Session refreshes per refresh token — 20 per 10 minutes. Keyed by the token (hashed), not
 * the IP: many farmers share one mobile-network IP, and an app refreshes at most a few times a day.
 */
export const refreshLimiter = rateLimit({
  ...common,
  store: sharedStore('refresh'),
  windowMs: 10 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => {
    const token = (req.body as Record<string, unknown> | undefined)?.refreshToken;
    return typeof token === 'string' && token
      ? `rt:${createHash('sha256').update(token).digest('hex').slice(0, 32)}`
      : `ip:${clientIp(req)}`;
  },
  message: message('Too many session refreshes. Please try again shortly.'),
});

/** Password and token logins per IP — 60 per 10 minutes. */
export const authLimiter = rateLimit({
  ...common,
  store: sharedStore('auth'),
  windowMs: 10 * 60 * 1000,
  max: 60,
  skip: () => isDev,
  keyGenerator: (req) => `ip:${clientIp(req)}`,
  message: message('Too many authentication attempts, please try again shortly.'),
});
