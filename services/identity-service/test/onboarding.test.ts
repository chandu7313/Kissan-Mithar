/**
 * First-run onboarding after login (the farmer's confirmed name), through the real HTTP routes.
 * The database and the SMS provider are in-memory fakes; nothing is sent or stored.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/onboarding.test.ts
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
  const { isNameLike, onboardingStatus } = await import('../src/services/onboarding.service.js');

  const { assert, done } = checker('Onboarding tests');
  const db = installFakeDb(prisma);
  const sms = fakeSender();
  setOtpSenderForTests(sms);
  env.AUTH_TEST_NUMBERS = '';

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;

  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json();
    return { status: res.status, data: json.data, error: json.error, code: json.error?.details?.code };
  };
  const login = async (phone10: string) => {
    for (const row of db.phoneOtp.rows.filter((r) => r.phone === phone10)) {
      row.createdAt = new Date(row.createdAt.getTime() - 60 * 1000); // past the resend wait
    }
    await call('POST', '/auth/send-phone-otp', { phoneNumber: phone10 });
    const code = sms.sent[sms.sent.length - 1].code;
    return call('POST', '/auth/verify-phone-otp', { phoneNumber: phone10, otp: code, languageCode: 'te', session: true });
  };

  try {
    // ---- the rules on their own ----
    assert(isNameLike('Ram Reddy') && isNameLike('రాములు గౌడ్') && isNameLike('राम कुमार') && isNameLike('ರಾಮಪ್ಪ'),
      'names in all four scripts are accepted');
    assert(isNameLike('K. Ramulu') && isNameLike('కె. రాములు'), 'an initial with a dot is accepted');
    assert(!isNameLike('R') && !isNameLike('Ram123') && !isNameLike('farmer') && !isNameLike('my name is ram and i live in gadwal'),
      'one letter, digits, the placeholder and sentences are refused');
    assert(onboardingStatus({ name: 'farmer', nameConfirmedAt: null }).nextStep === 'NAME', 'placeholder name: the name step is next');
    assert(onboardingStatus({ name: 'Suresh Kumar', nameConfirmedAt: null }).completed,
      'a farmer who already had a real name is not asked again');

    // ---- first login: the name step is still to do ----
    const P = '9876501234';
    let r = await login(P);
    assert(r.status === 200 && r.data.onboarding?.completed === false && r.data.onboarding?.nextStep === 'NAME',
      'first login: the reply says the name step is next', r.data?.onboarding);
    const token: string = r.data.token;
    const farmer = db.farmer.raw({ phoneNumber: `+91${P}` })!;
    assert(farmer.name === 'farmer' && farmer.nameConfirmedAt === null, 'first login: the account has no real name yet');

    r = await call('GET', '/farmers/me', undefined, token);
    assert(r.status === 200 && r.data.onboarding?.nextStep === 'NAME', 'GET /farmers/me carries the same status', r.data?.onboarding);

    r = await call('GET', '/farmers/me/onboarding', undefined, token);
    assert(r.status === 200 && r.data.completed === false && r.data.steps?.name === false, 'GET /farmers/me/onboarding: name missing', r);

    // ---- nothing is saved without a valid, confirmed name ----
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram123', source: 'VOICE' } }, token);
    assert(r.status === 400 && r.code === 'NAME_INVALID', 'digits in a name: 400 NAME_INVALID', r);
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'farmer', source: 'TYPED' } }, token);
    assert(r.status === 400 && r.code === 'NAME_INVALID', 'the placeholder is not a name: 400', r);
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'GUESS' } }, token);
    assert(r.status === 400, 'an unknown source is refused', r);
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'VOICE' } });
    assert(r.status === 401, 'without a login: 401', r);
    assert(farmer.name === 'farmer' && farmer.nameConfirmedAt === null, '…and the account is unchanged');

    // ---- the farmer confirms a name said in Telugu ----
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: '  రాములు   గౌడ్ ', latin: 'Ramulu Goud', source: 'VOICE' } }, token);
    assert(r.status === 200 && r.data.profile?.name === 'రాములు గౌడ్', 'confirmed name saved, spaces tidied', r);
    assert(r.data.onboarding?.completed === true && r.data.onboarding?.nextStep === null, 'onboarding complete after the name');
    assert(farmer.nameLatin === 'Ramulu Goud' && farmer.nameSource === 'VOICE' && farmer.nameConfirmedAt instanceof Date,
      'Latin spelling, source and confirmation time stored');
    const firstConfirmed = farmer.nameConfirmedAt;

    // Sent again (a lost reply): replaced, nothing added.
    const before = db.farmer.rows.length;
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'రాములు గౌడ్', latin: 'Ramulu Goud', source: 'VOICE' } }, token);
    assert(r.status === 200 && db.farmer.rows.length === before, 'sending again changes nothing else (idempotent)');

    // Latin spelling that is not Latin letters is dropped; an English name is its own Latin spelling.
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'రాములు', latin: 'రాము', source: 'VOICE' } }, token);
    assert(r.status === 200 && farmer.nameLatin === null, 'a non-Latin "latin" spelling is not stored');
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'TYPED' } }, token);
    assert(r.status === 200 && farmer.nameLatin === 'Ram Reddy' && farmer.nameSource === 'TYPED', 'a typed English name');
    assert(farmer.nameConfirmedAt.getTime() >= firstConfirmed.getTime(), 'confirmation time moves forward');

    // ---- logging in again: same account, nothing left to do ----
    const accounts = db.farmer.rows.length;
    r = await login(P);
    assert(r.status === 200 && r.data.onboarding?.completed === true, 'next login: onboarding already complete', r.data?.onboarding);
    assert(db.farmer.rows.length === accounts && farmer.name === 'Ram Reddy',
      'next login: no second account, the confirmed name is kept');

    // ---- only farmers have onboarding ----
    const staff = jwt.sign({ userId: 'expert-1', expertId: 'expert-1', role: 'EXPERT' }, env.JWT_SECRET, { expiresIn: 300 });
    r = await call('GET', '/farmers/me/onboarding', undefined, staff);
    assert(r.status === 403, 'staff: GET onboarding refused (403)', r);
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'TYPED' } }, staff);
    assert(r.status === 403, 'staff: PUT onboarding refused (403)', r);

    const ghost = jwt.sign({ userId: 'no-such-farmer', farmerId: 'no-such-farmer', role: 'FARMER' }, env.JWT_SECRET, { expiresIn: 300 });
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'TYPED' } }, ghost);
    assert(r.status === 404 && db.farmer.rows.length === accounts, 'deleted farmer: 404, nothing created', r);
  } finally {
    setOtpSenderForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    done();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
