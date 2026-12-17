/**
 * No-SMS mode (AUTH_FIXED_OTP) with NODE_ENV=production: every number logs in with the one
 * secret code, no SMS goes out, the code is never returned or logged, and the usual limits
 * (single use, wait, lock) plus the hourly cap on wrong codes still hold.
 *
 * Run: npx tsx test/fixedOtp.test.ts
 */
import http from 'http';
import { checker, fakeSender, installFakeDb } from './helpers/fakeDb.js';

const CODE = '482915';
process.env.NODE_ENV = 'production';
process.env.DATABASE_URL = 'postgresql://x:x@127.0.0.1:1/x';
process.env.JWT_SECRET = 'fixed-otp-test-jwt-secret';
process.env.INTERNAL_SERVICE_SECRET = 'fixed-otp-test-internal-secret';
process.env.AUTH_FIXED_OTP = CODE;
process.env.AUTH_TEST_NUMBERS = '';
delete process.env.REDIS_URL;

async function main() {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { env } = await import('../src/config/env.js');
  const { logger } = await import('../src/config/logger.js');
  const { setOtpSenderForTests } = await import('../src/services/sms.service.js');
  const { FIXED_OTP_MAX_WRONG_PER_HOUR } = await import('../src/services/phoneOtp.service.js');

  const { assert, done } = checker('No-SMS login (fixed code) tests');
  const db = installFakeDb(prisma);
  const sms = fakeSender();
  setOtpSenderForTests(sms);

  const logged: string[] = [];
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
    const original = (logger as any)[level].bind(logger);
    (logger as any)[level] = (...args: unknown[]) => {
      logged.push(JSON.stringify(args));
      return original(...args);
    };
  }

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/auth`;
  const call = async (path: string, body: unknown) => {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json: any = await res.json();
    return { status: res.status, data: json.data, code: json.error?.details?.code, raw: JSON.stringify(json) };
  };
  /** Lets the same number ask again without the 30-second wait. */
  const skipWait = () => db.phoneOtp.rows.forEach((row: any) => { row.createdAt = new Date(Date.now() - 60_000); });
  const farmers = (phone: string) => db.farmer.rows.filter((row: any) => row.phoneNumber === phone).length;

  try {
    // ---- any number: no SMS, the fixed code logs in ----
    let r = await call('/send-phone-otp', { phoneNumber: '9876543210' });
    assert(r.status === 200 && sms.sent.length === 0, 'send: 200 and no SMS goes out', r);
    assert(!('devOtp' in (r.data ?? {})) && !r.raw.includes(CODE), 'send: the code is not in the response', r.raw);

    r = await call('/verify-phone-otp', { phoneNumber: '9876543210', otp: '111111' });
    assert(r.status === 400 && r.code === 'OTP_INVALID', 'a wrong code is refused', r);
    r = await call('/verify-phone-otp', { phoneNumber: '9876543210', otp: CODE, session: true, languageCode: 'te' });
    assert(r.status === 200 && r.data?.token && r.data?.refreshToken, 'the fixed code logs in', r);
    assert(farmers('+919876543210') === 1, 'a new number gets one farmer account');

    r = await call('/verify-phone-otp', { phoneNumber: '9876543210', otp: CODE });
    assert(r.status === 400 && r.code === 'OTP_EXPIRED', 'single use: the same code needs a new send', r);
    r = await call('/send-phone-otp', { phoneNumber: '9876543210' });
    assert(r.status === 429 && r.code === 'OTP_COOLDOWN', 'the 30-second wait still applies', r);

    skipWait();
    r = await call('/send-phone-otp', { phoneNumber: '9876543210' });
    r = await call('/verify-phone-otp', { phoneNumber: '9876543210', otp: CODE });
    assert(r.status === 200 && farmers('+919876543210') === 1, 'logging in again: same account, no second one', r);

    r = await call('/send-phone-otp', { phoneNumber: '7012345678' });
    r = await call('/verify-phone-otp', { phoneNumber: '7012345678', otp: CODE });
    assert(r.status === 200 && farmers('+917012345678') === 1, 'another number logs in with the same code', r);

    r = await call('/send-phone-otp', { phoneNumber: '5012345678' });
    assert(r.status === 400 && r.code === 'PHONE_INVALID', 'numbers that are not Indian mobiles are still refused', r);

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert(!logged.some((line) => line.includes(CODE)), 'the code never appears in logs');

    // ---- wrong codes across all numbers are capped ----
    skipWait();
    r = await call('/send-phone-otp', { phoneNumber: '9123456780' });
    const recent = db.phoneOtp.rows.find((row: any) => row.phone === '9123456780');
    recent.attempts = 0;
    db.phoneOtp.rows.filter((row: any) => row !== recent && row.provider === 'fixed')[0].attempts = FIXED_OTP_MAX_WRONG_PER_HOUR;
    r = await call('/verify-phone-otp', { phoneNumber: '9123456780', otp: CODE });
    assert(r.status === 429 && r.code === 'OTP_LOCKED', `after ${FIXED_OTP_MAX_WRONG_PER_HOUR} wrong codes in an hour even the right code waits`, r);
    db.phoneOtp.rows.forEach((row: any) => { row.createdAt = new Date(Date.now() - 2 * 3600 * 1000); });
    recent.createdAt = new Date();
    r = await call('/verify-phone-otp', { phoneNumber: '9123456780', otp: CODE });
    assert(r.status === 200, 'an hour later logins work again', r);

    // ---- mode off: real SMS codes again ----
    for (const value of ['', 'none', '12ab56']) {
      (env as any).AUTH_FIXED_OTP = value;
      skipWait();
      const before = sms.sent.length;
      r = await call('/send-phone-otp', { phoneNumber: '9988776655' });
      assert(r.status === 200 && sms.sent.length === before + 1 && sms.sent[before].code !== CODE,
        `AUTH_FIXED_OTP="${value}": a random code goes out by SMS`, r);
    }
  } finally {
    setOtpSenderForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    done();
  }
}

main().catch((err) => {
  console.error('Fatal no-SMS login test error:', err);
  process.exit(1);
});
