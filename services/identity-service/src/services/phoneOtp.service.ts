import crypto from 'crypto';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../middleware/errorHandler.js';
import { getOtpSender, OtpSender } from './sms.service.js';

/**
 * SMS login codes for farmers.
 *
 * - The code is never stored or logged: only an HMAC of phone + code is kept.
 * - A code works once, for 5 minutes, and locks after 5 wrong tries.
 * - A new code can be asked for 30 seconds after the last one; it replaces the old one.
 * - Test numbers (AUTH_TEST_NUMBERS, a secret) log in with a fixed code and get no SMS.
 * - No-SMS mode (AUTH_FIXED_OTP, a secret 6-digit code): every number logs in with that code and
 *   no SMS is sent, for running without an SMS provider. Expiry, single use, the wait and the
 *   lock still apply, and wrong codes across all numbers are capped per hour (they all guess
 *   the same code).
 *
 * Errors carry `details.code` so the app can show and speak the right message:
 * PHONE_INVALID, OTP_COOLDOWN, SMS_FAILED, OTP_INVALID, OTP_EXPIRED, OTP_LOCKED.
 */

export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_AFTER_MS = 30 * 1000;
/** No-SMS mode: wrong codes allowed per hour across all numbers before every login there is refused. */
export const FIXED_OTP_MAX_WRONG_PER_HOUR = 30;

const isProduction = () => env.NODE_ENV === 'production';

export const maskPhone = (phone10: string) => `***${phone10.slice(-4)}`;

/** The 10-digit Indian mobile number in any common spelling (+91…, 0…, spaces), or null. */
export function normalizePhone(raw: unknown): string | null {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^\d{10}$/.test(digits) ? digits : null;
}

/** Real Indian mobile numbers start with 6, 7, 8 or 9. */
export const isIndianMobile = (phone10: string) => /^[6-9]\d{9}$/.test(phone10);

/** "<phone>:<code>,<phone>:<code>" or {"<phone>":"<code>"} → Map(phone → code). */
export function parseTestNumbers(raw: string): Map<string, string> {
  const result = new Map<string, string>();
  const text = (raw || '').trim();
  if (!text || /^(none|off)$/i.test(text)) return result;
  let pairs: Array<[string, string]> = [];
  if (text.startsWith('{')) {
    try {
      pairs = Object.entries(JSON.parse(text)).map(([phone, code]) => [phone, String(code)]);
    } catch {
      logger.error('AUTH_TEST_NUMBERS is not valid JSON — no test numbers active');
      return result;
    }
  } else {
    pairs = text
      .split(/[,;\n]/)
      .filter((entry) => entry.trim())
      .map((entry) => {
        const [phone = '', code = ''] = entry.split(':');
        return [phone.trim(), code.trim()];
      });
  }
  for (const [phone, code] of pairs) {
    const normalized = normalizePhone(phone);
    if (normalized && /^\d{6}$/.test(code)) result.set(normalized, code);
    else logger.warn('Ignoring a malformed AUTH_TEST_NUMBERS entry (needs a 10-digit number and a 6-digit code)');
  }
  return result;
}

let testNumbersCache: { raw: string; map: Map<string, string> } | null = null;
function testNumbers(): Map<string, string> {
  if (!testNumbersCache || testNumbersCache.raw !== env.AUTH_TEST_NUMBERS) {
    testNumbersCache = { raw: env.AUTH_TEST_NUMBERS, map: parseTestNumbers(env.AUTH_TEST_NUMBERS) };
  }
  return testNumbersCache.map;
}

export const isTestNumber = (phone10: string) => testNumbers().has(phone10);

function hashKey(): Buffer {
  const secret = env.OTP_HASH_PEPPER || `km-phone-otp-v1:${env.JWT_SECRET}`;
  return crypto.createHash('sha256').update(secret).digest();
}

export function hashOtp(phone10: string, code: string): string {
  return crypto.createHmac('sha256', hashKey()).update(`${phone10}:${code}`).digest('hex');
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** The no-SMS mode's code (AUTH_FIXED_OTP), or null when the mode is off. */
export function fixedOtp(): string | null {
  const code = (env.AUTH_FIXED_OTP || '').trim();
  if (!code || /^(none|off)$/i.test(code)) return null;
  if (/^\d{6}$/.test(code)) return code;
  logger.error('AUTH_FIXED_OTP must be 6 digits — no-SMS mode is off');
  return null;
}

/** No-SMS mode: the farmer already knows the code, so nothing is sent. */
const noSmsSender: OtpSender = {
  name: 'fixed',
  async sendOtp() {
    return { success: true, message: 'No SMS: fixed login code' };
  },
};

async function wrongFixedCodesLastHour(): Promise<number> {
  const rows = await prisma.phoneOtp.findMany({
    where: { provider: noSmsSender.name, createdAt: { gte: new Date(Date.now() - 3600 * 1000) } },
    select: { attempts: true },
  });
  return rows.reduce((sum, row) => sum + (row.attempts || 0), 0);
}

const generateCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');

const invalidPhone = () =>
  new AppError('Please enter a valid 10-digit mobile number.', 400, { code: 'PHONE_INVALID' });

export interface IssuedOtp {
  phone: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** Local development and tests only — never set in production. */
  devOtp?: string;
}

export class PhoneOtpService {
  /** Sends a new code by SMS (or nothing, for a test number). */
  static async issue(rawPhone: string, ctx: { ip?: string } = {}): Promise<IssuedOtp> {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw invalidPhone();
    const timing = { expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: OTP_RESEND_AFTER_MS / 1000 };

    const testCode = testNumbers().get(phone);
    if (testCode) {
      logger.info({ phone: maskPhone(phone), testNumber: true }, 'Test number: no SMS sent');
      return { phone, ...timing, ...(isProduction() ? {} : { devOtp: testCode }) };
    }
    if (!isIndianMobile(phone)) throw invalidPhone();

    const latest = await prisma.phoneOtp.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
    const sinceLast = latest ? Date.now() - latest.createdAt.getTime() : Infinity;
    if (sinceLast < OTP_RESEND_AFTER_MS) {
      const wait = Math.ceil((OTP_RESEND_AFTER_MS - sinceLast) / 1000);
      throw new AppError(`Please wait ${wait} seconds before asking for a new code.`, 429, {
        code: 'OTP_COOLDOWN',
        retryAfterSeconds: wait,
      });
    }

    const fixed = fixedOtp();
    const sender = fixed ? noSmsSender : getOtpSender();
    const code = fixed ?? generateCode();
    // Only the newest code works; codes older than a day are removed.
    await prisma.phoneOtp.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date() } });
    await prisma.phoneOtp.deleteMany({ where: { phone, createdAt: { lt: new Date(Date.now() - 24 * 3600 * 1000) } } });
    const row = await prisma.phoneOtp.create({
      data: {
        phone,
        codeHash: hashOtp(phone, code),
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
        requestIp: ctx.ip ? ctx.ip.slice(0, 64) : null,
        provider: sender.name,
      },
    });

    const sent = await sender.sendOtp(phone, code, { validMinutes: OTP_TTL_MS / 60000 });
    if (!sent.success) {
      // Nothing reached the farmer, so this attempt neither counts for the wait nor stays valid.
      await prisma.phoneOtp.delete({ where: { id: row.id } }).catch(() => undefined);
      logger.error({ phone: maskPhone(phone), provider: sender.name, reason: sent.message }, 'OTP SMS not sent');
      throw new AppError('We could not send the SMS. Please try again in a minute.', 502, { code: 'SMS_FAILED' });
    }
    if (sent.requestId) {
      await prisma.phoneOtp
        .update({ where: { id: row.id }, data: { providerRef: String(sent.requestId).slice(0, 100) } })
        .catch(() => undefined);
    }
    return { phone, ...timing, ...(isProduction() ? {} : { devOtp: code }) };
  }

  /** Checks a code. Returns the phone number on success; throws a coded AppError otherwise. */
  static async verify(rawPhone: string, rawCode: string): Promise<{ phone: string; testNumber: boolean }> {
    const phone = normalizePhone(rawPhone);
    const code = String(rawCode ?? '').trim();
    if (!phone) throw invalidPhone();
    if (!/^\d{6}$/.test(code)) {
      throw new AppError('Please enter the 6-digit code from the SMS.', 400, { code: 'OTP_INVALID' });
    }

    const testCode = testNumbers().get(phone);
    if (testCode) {
      if (!sameText(testCode, code)) throw new AppError('Wrong code. Please try again.', 400, { code: 'OTP_INVALID' });
      logger.warn({ phone: maskPhone(phone), testNumber: true }, 'Test number logged in');
      return { phone, testNumber: true };
    }

    const row = await prisma.phoneOtp.findFirst({
      where: { phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      throw new AppError('This code has expired. Please ask for a new code.', 400, { code: 'OTP_EXPIRED' });
    }
    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      throw new AppError('Too many wrong codes. Please ask for a new code.', 429, { code: 'OTP_LOCKED' });
    }
    if (row.provider === noSmsSender.name && (await wrongFixedCodesLastHour()) >= FIXED_OTP_MAX_WRONG_PER_HOUR) {
      logger.error({ phone: maskPhone(phone) }, 'No-SMS login paused: too many wrong codes in the last hour');
      throw new AppError('Too many wrong codes. Please try again later.', 429, { code: 'OTP_LOCKED' });
    }
    if (!sameText(row.codeHash, hashOtp(phone, code))) {
      const updated = await prisma.phoneOtp.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      const attemptsLeft = Math.max(0, OTP_MAX_ATTEMPTS - updated.attempts);
      if (attemptsLeft === 0) {
        throw new AppError('Too many wrong codes. Please ask for a new code.', 429, { code: 'OTP_LOCKED' });
      }
      throw new AppError('Wrong code. Please check the SMS and try again.', 400, { code: 'OTP_INVALID', attemptsLeft });
    }
    // Single use, even when two requests arrive together.
    const claimed = await prisma.phoneOtp.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new AppError('This code was already used. Please ask for a new code.', 400, { code: 'OTP_EXPIRED' });
    }
    return { phone, testNumber: false };
  }
}
