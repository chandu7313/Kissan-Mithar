/**
 * First-run onboarding after login (the farmer's confirmed name), through the real HTTP routes.
 * The database and the SMS provider are in-memory fakes; nothing is sent or stored.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/onboarding.test.ts
 */
import crypto from 'crypto';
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

  /** Staff through the gateway: HMAC-signed headers with permissions and district scope. */
  const staffHeaders = (method: string, path: string, permissions: string[], districts = '*') => {
    const ts = String(Date.now());
    const signature = crypto.createHmac('sha256', env.INTERNAL_SERVICE_SECRET).update(`api-gateway:${ts}:${method}:/api${path}`).digest('hex');
    return {
      'x-service-name': 'api-gateway', 'x-service-timestamp': ts, 'x-service-signature': signature,
      'x-user-id': 'admin-7', 'x-user-role': 'ADMIN', 'x-user-staff-role': 'DISTRICT_MANAGER',
      'x-user-permissions': permissions.join(','), 'x-user-districts': districts,
    };
  };
  const call = async (method: string, path: string, body?: unknown, token?: string, extra: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extra,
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
    assert(onboardingStatus({ name: 'Ramulu', village: 'Gadwal' }).completed === true, 'older account with a name and village: nothing to do');
    assert(onboardingStatus({ name: 'Ramulu', village: null, district: null }).nextStep === 'LOCATION', 'named but no place: the location step is next');
    assert(onboardingStatus({ name: 'Suresh Kumar', nameConfirmedAt: null }).steps.name,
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
    assert(r.data.onboarding?.steps.name === true && r.data.onboarding?.nextStep === 'LOCATION', 'after the name: location is next');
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

    // ---- location: the step after the name ----
    db.geoState.rows.push({ id: 'st-tg', name: 'Telangana' });
    db.geoDistrict.rows.push({ id: 'd-mbnr', name: 'Mahabubnagar', stateId: 'st-tg', operationalStatus: 'ACTIVE' });
    db.geoDistrict.rows.push({ id: 'd-gdwl', name: 'Jogulamba Gadwal', stateId: 'st-tg', operationalStatus: 'PLANNED' });
    db.geoMandal.rows.push({ id: 'm-jdc', name: 'Jadcherla', districtId: 'd-mbnr', isActive: true });
    db.geoMandal.rows.push({ id: 'm-alm', name: 'Alampur', districtId: 'd-gdwl', isActive: true });
    db.geoVillage.rows.push({ id: 'v-gng', name: 'Gangapur', mandalId: 'm-jdc', districtId: 'd-mbnr', isActive: true });
    r = await call('GET', '/farmers/me/onboarding', undefined, token);
    assert(r.status === 200 && r.data.nextStep === 'LOCATION' && r.data.completed === false, 'after the name: the location step is next', r.data);

    const gps = { source: 'GPS', latitude: 16.7613, longitude: 78.1394, accuracyM: 18, capturedAt: new Date().toISOString() };
    r = await call('PUT', '/farmers/me/onboarding', { location: { ...gps, villageId: 'v-gng', mandalId: 'm-alm' } }, token);
    assert(r.status === 400 && r.code === 'LOCATION_MISMATCH', 'a village in another mandal is refused', r);
    r = await call('PUT', '/farmers/me/onboarding', { location: { ...gps, villageId: 'v-nowhere' } }, token);
    assert(r.status === 400 && r.code === 'LOCATION_UNKNOWN_PLACE', 'an unknown village is refused', r);
    r = await call('PUT', '/farmers/me/onboarding', { location: { source: 'GPS', villageId: 'v-gng' } }, token);
    assert(r.status === 400, 'GPS without coordinates is refused', r);
    r = await call('PUT', '/farmers/me/onboarding', { name: { value: 'Ram Reddy', source: 'TYPED' }, location: gps }, token);
    assert(r.status === 400, 'name and location in one request are refused', r);
    assert(db.farmerLocationChange.rows.length === 0 && !farmer.locationConfirmedAt, 'refused requests change nothing');

    r = await call('PUT', '/farmers/me/onboarding', { location: { ...gps, villageId: 'v-gng', villageName: 'ignored', districtName: 'ignored' } }, token);
    assert(r.status === 200 && r.data.onboarding.completed === true && r.data.inCoverage === true, 'GPS village saved: onboarding complete, inside coverage', r.data);
    assert(farmer.villageId === 'v-gng' && farmer.mandalId === 'm-jdc' && farmer.districtId === 'd-mbnr' && farmer.village === 'Gangapur'
      && farmer.mandal === 'Jadcherla' && farmer.district === 'Mahabubnagar' && farmer.state === 'Telangana' && farmer.locationStatus === 'VILLAGE',
      'names come from the official list (mandal and district filled from the village), not from the app', farmer);
    assert(farmer.latitude === 16.7613 && farmer.locationAccuracyM === 18 && farmer.locationSource === 'GPS', 'GPS fix and accuracy kept');
    assert(db.farmerLocationChange.rows.length === 1 && db.farmerLocationChange.rows[0].changedByRole === 'FARMER'
      && db.farmerLocationChange.rows[0].before.villageId === null && db.farmerLocationChange.rows[0].after.villageId === 'v-gng', 'the change is recorded with before and after');
    r = await call('PUT', '/farmers/me/onboarding', { location: { ...gps, villageId: 'v-gng' } }, token);
    assert(r.status === 200 && db.farmerLocationChange.rows.length === 1, 'confirming the same place again: no new history entry');

    // A village that is not in the official list yet: kept as said, mandal known, never invented as an id.
    r = await call('PUT', '/farmers/me/location', { source: 'MANUAL', mandalId: 'm-jdc', villageName: 'Chinna Thanda' }, token);
    assert(r.status === 200 && farmer.villageId === null && farmer.village === 'Chinna Thanda' && farmer.locationStatus === 'MANDAL'
      && farmer.latitude === null && farmer.locationSource === 'MANUAL', 'village not in list: name kept, status MANDAL, no GPS', farmer);

    // Outside our districts: names kept exactly, not moved into a covered district.
    r = await call('PUT', '/farmers/me/location', { source: 'GPS', latitude: 17.38, longitude: 78.48, stateName: 'Telangana', districtName: 'Rangareddy', villageName: 'Shamshabad' }, token);
    assert(r.status === 200 && r.data.inCoverage === false && farmer.districtId === null && farmer.district === 'Rangareddy'
      && farmer.locationStatus === 'UNLISTED', 'outside coverage: saved with its own names, marked outside coverage', r.data);
    r = await call('PUT', '/farmers/me/location', { source: 'MANUAL' }, token);
    assert(r.status === 400 && r.code === 'LOCATION_INCOMPLETE', 'no place at all is refused', r);
    r = await call('GET', '/farmers/me/location', undefined, token);
    assert(r.status === 200 && r.data.district === 'Rangareddy' && r.data.status === 'UNLISTED', 'the farmer reads their location back');

    // ---- staff changes ----
    const farmerId = farmer.id;
    const staffPath = `/farmers/${farmerId}/location`;
    r = await call('PUT', staffPath, { villageId: 'v-gng', reason: 'Farmer called the helpline' }, undefined, staffHeaders('PUT', staffPath, ['farmers.view']));
    assert(r.status === 403, 'staff without farmers.edit: refused', r);
    r = await call('PUT', staffPath, { villageId: 'v-gng' }, undefined, staffHeaders('PUT', staffPath, ['farmers.edit']));
    assert(r.status === 400, 'staff change without a reason: refused', r);
    r = await call('PUT', staffPath, { villageId: 'v-gng', reason: 'Farmer called the helpline' }, undefined, staffHeaders('PUT', staffPath, ['farmers.edit'], 'd-gdwl'));
    assert(r.status === 403, 'staff of another district: refused', r);
    const historyBefore = db.farmerLocationChange.rows.length;
    r = await call('PUT', staffPath, { villageId: 'v-gng', reason: 'Farmer called the helpline' }, undefined, staffHeaders('PUT', staffPath, ['farmers.edit']));
    const last = db.farmerLocationChange.rows[db.farmerLocationChange.rows.length - 1];
    assert(r.status === 200 && farmer.villageId === 'v-gng' && farmer.locationSource === 'STAFF' && db.farmerLocationChange.rows.length === historyBefore + 1
      && last.changedById === 'admin-7' && last.changedByRole === 'STAFF' && last.reason === 'Farmer called the helpline'
      && last.before.district === 'Rangareddy' && last.after.village === 'Gangapur', 'staff change saved with who, why, before and after', last);
    const histPath = `/farmers/${farmerId}/location-history`;
    r = await call('GET', histPath, undefined, undefined, staffHeaders('GET', histPath, ['farmers.view'], 'd-mbnr'));
    assert(r.status === 200 && r.data.length === db.farmerLocationChange.rows.length, 'staff read the location history', r);
    r = await call('PUT', staffPath, { villageId: 'v-gng', reason: 'x' }, token);
    assert(r.status === 403, 'a farmer cannot use the staff route', r);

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
