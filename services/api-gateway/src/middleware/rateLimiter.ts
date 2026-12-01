import type { Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Signed-in callers are limited per account, everyone else per IP. A staff
 * dashboard fires ~15 calls per load plus periodic refreshes, and an office
 * shares one IP, so a per-IP budget made the portal return 429s. The token is
 * verified (not just decoded), so a forged token only gets the anonymous budget.
 */
function verifiedUser(req: Request): { userId: string; role: string } | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const p = jwt.verify(header.slice(7), env.JWT_SECRET) as { userId?: string; role?: string };
    return p?.userId ? { userId: String(p.userId), role: String(p.role ?? '') } : null;
  } catch {
    return null;
  }
}

export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  keyGenerator: (req) => {
    const user = verifiedUser(req);
    return user ? `user:${user.role}:${user.userId}` : `ip:${req.ip}`;
  },
  // Per account: staff 3000 / 15 min (≈3.3 req/s sustained), farmers 1200; anonymous per IP 600.
  max: (req) => {
    if (isDev) return 5000;
    const user = verifiedUser(req);
    if (!user) return 600;
    return user.role === 'ADMIN' || user.role === 'EXPERT' ? 3000 : 1200;
  },
  skip: () => isDev,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many requests from this IP, please try again after 15 minutes.',
      statusCode: 429,
    },
  },
});

// Strict limiter for OTP send endpoints — 5 requests per 10 minutes per IP
export const otpSendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many OTP requests. Please wait 10 minutes before trying again.',
      statusCode: 429,
    },
  },
});

// Strict limiter for OTP verify endpoints — 10 attempts per 10 minutes per IP
export const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many verification attempts. Please request a new OTP.',
      statusCode: 429,
    },
  },
});

// General auth limiter — for login-password, etc
export const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 20, // 20 auth requests per 10 minutes
  skip: () => isDev,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many authentication attempts, please try again shortly.',
      statusCode: 429,
    },
  },
});
