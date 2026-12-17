/**
 * The same login routes with NODE_ENV=production: the SMS code never comes back in a response
 * or appears in logs, and the old shortcuts (unchecked Firebase tokens, e-mail codes returned
 * to the caller) are refused. Database and SMS provider are in-memory fakes.
 *
 * Run: npx tsx test/phoneAuth.production.test.ts
 */
import http from 'http';
import jwt from 'jsonwebtoken';
import { checker, fakeSender, installFakeDb } from './helpers/fakeDb.js';

process.env.NODE_ENV = 'production';
process.env.DATABASE_URL = 'postgresql://x:x@127.0.0.1:1/x';
process.env.JWT_SECRET = 'production-test-jwt-secret';
process.env.INTERNAL_SERVICE_SECRET = 'production-test-internal-secret';
process.env.AUTH_TEST_NUMBERS = '9900112233:246810';
delete process.env.REDIS_URL;
delete process.env.SMS_PROVIDER;
delete process.env.SMS_API_KEY;
delete process.env.FIREBASE_PRIVATE_KEY;

async function main() {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { logger } = await import('../src/config/logger.js');
  const { setOtpSenderForTests } = await import('../src/services/sms.service.js');

  const { assert, done } = checker('Phone login (production) tests');
  const db = installFakeDb(prisma);

  // Everything the service logs or prints while the tests run.
  const logged: string[] = [];
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) {
    const original = (logger as any)[level].bind(logger);
    (logger as any)[level] = (...args: unknown[]) => {
      logged.push(JSON.stringify(args));
      return original(...args);
    };
  }
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
      original(...args);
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
    return { status: res.status, data: json.data, error: json.error, code: json.error?.details?.code, raw: JSON.stringify(json) };
  };

  try {
    // ---- a real number: SMS sent, code never returned or logged ----
    const sms = fakeSender();
    setOtpSenderForTests(sms);
    let r = await call('/send-phone-otp', { phoneNumber: '9876543210' });
    const code = sms.sent[0]?.code;
    assert(r.status === 200 && /^\d{6}$/.test(code), 'send: 200 and an SMS went out', r);
    assert(!('devOtp' in (r.data ?? {})) && !r.raw.includes(code), 'send: the code is not in the response', r.raw);

    r = await call('/verify-phone-otp', { phoneNumber: '9876543210', otp: code, session: true, languageCode: 'kn' });
    assert(r.status === 200 && r.data.refreshToken && (jwt.decode(r.data.token) as any).sid, 'verify: logs in with a session', r);
    assert(db.farmer.raw({ phoneNumber: '+919876543210' })?.languageCode === 'kn', 'verify: language saved');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert(logged.length > 0 && !logged.some((line) => line.includes(code)), 'the code never appears in logs');

    // ---- no SMS provider configured ----
    setOtpSenderForTests(null);
    r = await call('/send-phone-otp', { phoneNumber: '9876500001' });
    assert(r.status === 502 && r.code === 'SMS_FAILED', 'no provider: 502 with code SMS_FAILED for the app', r);
    assert(r.error && !r.raw.includes('stack') && Object.keys(r.error.details).join() === 'code',
      'no provider: only the code is shown, no internal details', r.raw);
    assert(!db.phoneOtp.raw({ phone: '9876500001' }), 'no provider: nothing kept');

    // ---- test number: no SMS, no code in the response, still logs in ----
    r = await call('/send-phone-otp', { phoneNumber: '+91 99001 12233' });
    assert(r.status === 200 && !('devOtp' in (r.data ?? {})) && !r.raw.includes('246810'),
      'test number: 200, code not returned', r.raw);
    r = await call('/verify-phone-otp', { phoneNumber: '+91 99001 12233', otp: '246810' });
    assert(r.status === 200 && db.farmer.raw({ phoneNumber: '+919900112233' })?.dataEnvironment === 'DEMO',
      'test number: logs in as demo data', r);

    // ---- closed shortcuts ----
    r = await call('/verify', { idToken: 'anything', phoneNumber: '+919876500002' });
    assert(r.status === 503 && r.code === 'FIREBASE_UNAVAILABLE' && !db.farmer.raw({ phoneNumber: '+919876500002' }),
      'Firebase token with Firebase not running: refused (503), no account', r);
    r = await call('/verify', { phoneNumber: '+919876500002' });
    assert(r.status === 401, 'no Firebase token: 401', r);
    r = await call('/send-email-otp', { email: 'expert@example.com', role: 'EXPERT' });
    assert(r.status === 503 && r.code === 'EMAIL_OTP_UNAVAILABLE' && !r.raw.match(/\d{6}/),
      'staff e-mail code: refused (503) instead of returning the code', r.raw);
    r = await call('/send-email-otp', { email: 'expert@example.com', purpose: 'RESET_PASSWORD' });
    assert(r.status === 503 && r.code === 'EMAIL_OTP_UNAVAILABLE', 'password-reset code: refused too', r);
  } finally {
    setOtpSenderForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    done();
  }
}

main().catch((err) => {
  console.error('Fatal production login test error:', err);
  process.exit(1);
});
