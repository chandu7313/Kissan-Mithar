/**
 * Farmer phone login and app sessions, through the real HTTP routes. The database and the SMS
 * provider are in-memory fakes; nothing is sent or stored.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/phoneAuth.test.ts
 */
import http from 'http';
import jwt from 'jsonwebtoken';
import { checker, fakeSender, installFakeDb } from './helpers/fakeDb.js';

process.env.NODE_ENV = 'test';
delete process.env.REDIS_URL;
delete process.env.SMS_PROVIDER;

async function main() {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { env } = await import('../src/config/env.js');
  const { setOtpSenderForTests } = await import('../src/services/sms.service.js');
  const otp = await import('../src/services/phoneOtp.service.js');
  const { SessionService, hashRefreshToken } = await import('../src/services/session.service.js');

  const { assert, done } = checker('Phone login & session tests');
  const db = installFakeDb(prisma);
  const sms = fakeSender();
  setOtpSenderForTests(sms);
  env.AUTH_TEST_NUMBERS = '';

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/auth`;

  const call = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const json: any = await res.json();
    return { status: res.status, data: json.data, error: json.error, code: json.error?.details?.code };
  };
  const lastCode = () => sms.sent[sms.sent.length - 1]?.code;
  const pushBack = (phone10: string, ms: number) => {
    for (const row of db.phoneOtp.rows.filter((r) => r.phone === phone10)) row.createdAt = new Date(row.createdAt.getTime() - ms);
  };

  try {
    // ---- helpers ----
    assert(otp.normalizePhone('+91 98765-43210') === '9876543210', 'phone: +91 with spaces and dashes');
    assert(otp.normalizePhone('09876543210') === '9876543210', 'phone: leading 0');
    assert(otp.normalizePhone('919876543210') === '9876543210', 'phone: 91 without plus');
    assert(otp.normalizePhone('12345') === null, 'phone: too short is rejected');
    assert(!otp.isIndianMobile('1234567890') && otp.isIndianMobile('6123456789'), 'phone: Indian mobiles start with 6-9');
    const csv = otp.parseTestNumbers('9900112233:246810, +919800011122:135790, 99:1, 9811111111:12');
    assert(csv.size === 2 && csv.get('9900112233') === '246810' && csv.get('9800011122') === '135790',
      'test numbers: list form, malformed entries ignored', [...csv]);
    const asJson = otp.parseTestNumbers('{"+91 9900112233":"246810"}');
    assert(asJson.get('9900112233') === '246810', 'test numbers: JSON form');
    assert(otp.parseTestNumbers('{broken').size === 0, 'test numbers: bad JSON activates none');
    const h = otp.hashOtp('9876543210', '123456');
    assert(/^[0-9a-f]{64}$/.test(h) && h !== otp.hashOtp('9876543211', '123456'), 'hash: HMAC per phone and code');

    // ---- send: code is hashed, wait before resending ----
    const P1 = '9876543210';
    let r = await call('/send-phone-otp', { phoneNumber: '+91 98765 43210' });
    const code1 = lastCode();
    assert(r.status === 200 && r.data.expiresInSeconds === 300 && r.data.resendAfterSeconds === 30,
      'send: 200 with expiry and resend timing', r);
    assert(sms.sent.length === 1 && sms.sent[0].phone === P1 && /^\d{6}$/.test(code1), 'send: one SMS with a 6-digit code');
    assert(r.data.devOtp === code1, 'send: the code is shown outside production (local testing)');
    const row1 = db.phoneOtp.raw({ phone: P1 })!;
    assert(row1 && row1.codeHash === otp.hashOtp(P1, code1) && !Object.values(row1).includes(code1),
      'send: only a hash of the code is stored');
    assert(row1.provider === 'FAKE_SMS' && row1.providerRef === 'req-1', 'send: provider and its message id recorded');

    r = await call('/send-phone-otp', { phoneNumber: P1 });
    assert(r.status === 429 && r.code === 'OTP_COOLDOWN' && r.error.details.retryAfterSeconds > 0 && sms.sent.length === 1,
      'send again at once: 429 OTP_COOLDOWN, no SMS', r);

    // ---- verify ----
    const wrong = code1 === '000000' ? '111111' : '000000';
    r = await call('/verify-phone-otp', { phoneNumber: P1, otp: wrong });
    assert(r.status === 400 && r.code === 'OTP_INVALID' && r.error.details.attemptsLeft === 4,
      'wrong code: 400 OTP_INVALID, 4 tries left', r);

    r = await call('/verify-phone-otp', {
      phoneNumber: P1, otp: code1, languageCode: 'te', session: true, deviceLabel: 'Pixel 7',
    });
    assert(r.status === 200 && typeof r.data.token === 'string', 'right code: 200 with access token', r);
    const firstRefresh: string = r.data?.refreshToken;
    assert(typeof firstRefresh === 'string' && firstRefresh.startsWith('kmr1.'), 'session: refresh token returned');
    const claims: any = jwt.decode(r.data.token);
    assert(claims.role === 'FARMER' && typeof claims.sid === 'string' && claims.exp - claims.iat === 86400,
      'session: 1-day access token carrying the session id', claims);
    assert(r.data.expiresIn > 86000 && r.data.expiresIn <= 86400, 'session: expiresIn in seconds');
    const farmer = db.farmer.raw({ phoneNumber: `+91${P1}` })!;
    assert(farmer && farmer.languageCode === 'te', 'first login: farmer created with the chosen language', farmer);
    assert(farmer.dataEnvironment === 'PRODUCTION', 'first login: a real number is a real farmer');
    const s1 = db.authSession.raw({ refreshTokenHash: hashRefreshToken(firstRefresh) })!;
    assert(s1 && s1.familyId === claims.sid && s1.deviceLabel === 'Pixel 7' && s1.userId === farmer.id,
      'session: stored by hash with the device label');
    const audit = db.authAuditLog.rows.find((a) => a.action === 'LOGIN' && a.userId === farmer.id);
    assert(audit?.metadata?.loginMethod === 'phone_otp' && audit?.metadata?.session === true, 'login audited', audit?.metadata);

    r = await call('/verify-phone-otp', { phoneNumber: P1, otp: code1 });
    assert(r.status === 400 && r.code === 'OTP_EXPIRED', 'a used code does not work again', r);

    // ---- refresh rotation and reuse ----
    r = await call('/refresh', { refreshToken: firstRefresh, deviceLabel: 'Pixel 7' });
    const secondRefresh: string = r.data?.refreshToken;
    assert(r.status === 200 && secondRefresh && secondRefresh !== firstRefresh && typeof r.data.token === 'string',
      'refresh: new access and refresh tokens', r);
    assert((jwt.decode(r.data.token) as any).sid === claims.sid && r.data.user.profile.id === farmer.id,
      'refresh: same session, current profile returned');
    assert(s1.revokeReason === 'ROTATED' && s1.replacedById, 'refresh: the old token is retired');

    // The reply carrying secondRefresh is "lost": the app retries with the old token.
    r = await call('/refresh', { refreshToken: firstRefresh });
    const thirdRefresh: string = r.data?.refreshToken;
    assert(r.status === 200 && thirdRefresh && thirdRefresh !== secondRefresh,
      'lost reply: the old token gets a new one (farmer stays logged in)', r);
    assert(db.authSession.raw({ refreshTokenHash: hashRefreshToken(secondRefresh) })?.revokeReason === 'SUPERSEDED',
      'lost reply: the never-received token is retired');

    r = await call('/refresh', { refreshToken: thirdRefresh });
    const fourthRefresh: string = r.data?.refreshToken;
    assert(r.status === 200 && fourthRefresh, 'the re-issued token works', r);

    r = await call('/refresh', { refreshToken: firstRefresh });
    assert(r.status === 401 && r.code === 'REFRESH_STALE',
      'old token whose replacement was already used, within a minute: REFRESH_STALE (race)', r);

    s1.revokedAt = new Date(Date.now() - 2 * 60 * 1000);
    r = await call('/refresh', { refreshToken: firstRefresh });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', 'old token used again later: refused', r);
    r = await call('/refresh', { refreshToken: fourthRefresh });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', '…and the whole session is ended (possible copy)', r);
    assert(db.authSession.rows.some((s) => s.familyId === claims.sid && s.revokeReason === 'REUSE_DETECTED'),
      'reuse recorded as REUSE_DETECTED');

    // A copied token: the thief refreshes first, then the farmer's own (now superseded) token comes back.
    const copied = await SessionService.start(farmer.id, 'FARMER');
    const farmersNext = (await SessionService.rotate(copied.refreshToken)).refreshToken;
    const thiefs = (await SessionService.rotate(copied.refreshToken)).refreshToken;
    r = await call('/refresh', { refreshToken: farmersNext });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', 'superseded token used: refused', r);
    r = await call('/refresh', { refreshToken: thiefs });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', "…and the copy's session is ended too", r);

    r = await call('/refresh', { refreshToken: 'not-a-refresh-token' });
    assert(r.status === 401 && r.code === 'SESSION_INVALID', 'unknown token: SESSION_INVALID', r);
    r = await call('/refresh', {});
    assert(r.status === 400, 'refresh without a token: 400');

    // ---- lockout after 5 wrong codes ----
    const P2 = '9876500001';
    await call('/send-phone-otp', { phoneNumber: P2 });
    const code2 = lastCode();
    const bad2 = code2 === '000000' ? '111111' : '000000';
    const left: unknown[] = [];
    for (let i = 0; i < 4; i++) left.push((await call('/verify-phone-otp', { phoneNumber: P2, otp: bad2 })).error?.details?.attemptsLeft);
    assert(left.join() === '4,3,2,1', 'wrong codes count down 4,3,2,1', left);
    r = await call('/verify-phone-otp', { phoneNumber: P2, otp: bad2 });
    assert(r.status === 429 && r.code === 'OTP_LOCKED', '5th wrong code: 429 OTP_LOCKED', r);
    r = await call('/verify-phone-otp', { phoneNumber: P2, otp: code2 });
    assert(r.status === 429 && r.code === 'OTP_LOCKED', 'after lockout even the right code is refused', r);

    // ---- a new code replaces the old one; legacy (no session) login ----
    const P3 = '9876500002';
    await call('/send-phone-otp', { phoneNumber: P3 });
    const oldCode = lastCode();
    pushBack(P3, 31 * 1000);
    r = await call('/send-phone-otp', { phoneNumber: P3 });
    const newCode = lastCode();
    assert(r.status === 200 && sms.sent.length === 4, 'resend allowed after 30 seconds', r);
    if (oldCode !== newCode) {
      r = await call('/verify-phone-otp', { phoneNumber: P3, otp: oldCode });
      assert(r.status === 400 && r.code === 'OTP_INVALID', 'the replaced code no longer works', r);
    }
    r = await call('/verify-phone-otp', { phoneNumber: P3, otp: newCode });
    const legacy: any = jwt.decode(r.data?.token);
    assert(r.status === 200 && !('refreshToken' in r.data) && !legacy.sid && legacy.exp - legacy.iat === 30 * 86400,
      'older app builds (no session): 30-day token, no refresh token', legacy);

    // ---- expiry ----
    const P4 = '9876500003';
    await call('/send-phone-otp', { phoneNumber: P4 });
    db.phoneOtp.raw({ phone: P4 })!.expiresAt = new Date(Date.now() - 1000);
    r = await call('/verify-phone-otp', { phoneNumber: P4, otp: lastCode() });
    assert(r.status === 400 && r.code === 'OTP_EXPIRED', 'a code older than 5 minutes: OTP_EXPIRED', r);

    // ---- SMS failure ----
    const P5 = '9876500004';
    sms.fail = true;
    r = await call('/send-phone-otp', { phoneNumber: P5 });
    assert(r.status === 502 && r.code === 'SMS_FAILED' && !db.phoneOtp.raw({ phone: P5 }), 'SMS not sent: 502 SMS_FAILED, nothing kept', r);
    sms.fail = false;
    r = await call('/send-phone-otp', { phoneNumber: P5 });
    assert(r.status === 200, 'after a failed SMS the farmer can ask again at once', r);

    r = await call('/send-phone-otp', { phoneNumber: '1234567890' });
    assert(r.status === 400 && r.code === 'PHONE_INVALID', 'not an Indian mobile: PHONE_INVALID', r);

    // ---- logout ends the session (by access token) ----
    r = await call('/verify-phone-otp', { phoneNumber: P5, otp: lastCode(), session: true });
    const p5Refresh = r.data?.refreshToken;
    r = await call('/logout', {}, { Authorization: `Bearer ${r.data?.token}` });
    assert(r.status === 200, 'logout: 200', r);
    r = await call('/refresh', { refreshToken: p5Refresh });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', 'after logout (access token) the refresh token is dead', r);

    // ---- test numbers ----
    env.AUTH_TEST_NUMBERS = '9900112233:246810';
    const sentBefore = sms.sent.length;
    r = await call('/send-phone-otp', { phoneNumber: '+919900112233' });
    assert(r.status === 200 && sms.sent.length === sentBefore && !db.phoneOtp.raw({ phone: '9900112233' }),
      'test number: no SMS, nothing stored', r);
    r = await call('/verify-phone-otp', { phoneNumber: '+919900112233', otp: '123456' });
    assert(r.status === 400 && r.code === 'OTP_INVALID', 'test number: wrong code refused', r);
    r = await call('/verify-phone-otp', { phoneNumber: '+919900112233', otp: '246810', session: true });
    assert(r.status === 200 && r.data.refreshToken, 'test number: its code logs in', r);
    const demo = db.farmer.raw({ phoneNumber: '+919900112233' })!;
    assert(demo.dataEnvironment === 'DEMO' && demo.sourceType === 'TEST_NUMBER', 'test number: account marked as demo data', demo);
    const demoAudit = db.authAuditLog.rows.find((a) => a.action === 'LOGIN' && a.userId === demo.id);
    assert(demoAudit?.metadata?.loginMethod === 'phone_otp_test_number' && demoAudit?.metadata?.testNumber === true,
      'test number: login audited as such');

    r = await call('/logout', { refreshToken: r.data.refreshToken });
    const demoRefresh = db.authSession.rows.find((s) => s.userId === demo.id);
    assert(r.status === 200 && demoRefresh?.revokeReason === 'LOGOUT', 'logout with the refresh token ends that session');
    env.AUTH_TEST_NUMBERS = '';

    // ---- account removed / session expired ----
    const gone = await SessionService.start(farmer.id, 'FARMER');
    db.farmer.rows = db.farmer.rows.filter((f) => f.id !== farmer.id);
    r = await call('/refresh', { refreshToken: gone.refreshToken });
    assert(r.status === 401 && r.code === 'SESSION_REVOKED', 'farmer deleted: refresh refused', r);
    assert(db.authSession.rows.some((s) => s.familyId === gone.session.familyId && s.revokeReason === 'ACCOUNT_GONE'),
      '…and the session ended');

    const old = await SessionService.start(demo.id, 'FARMER');
    db.authSession.raw({ id: old.session.id })!.expiresAt = new Date(Date.now() - 1000);
    r = await call('/refresh', { refreshToken: old.refreshToken });
    assert(r.status === 401 && r.code === 'SESSION_EXPIRED', 'unused for a year: SESSION_EXPIRED', r);
    assert(env.FARMER_SESSION_IDLE_DAYS === 365, 'idle limit defaults to 365 days');
  } finally {
    setOtpSenderForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    done();
  }
}

main().catch((err) => {
  console.error('Fatal phone login test error:', err);
  process.exit(1);
});
