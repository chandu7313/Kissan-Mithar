/**
 * Self-service account deletion tests (in-app DELETE /api/farmers/me and web
 * /api/auth/account-deletion/{send-otp,confirm}), with in-memory fakes.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/accountDeletion.test.ts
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

  const { assert, done } = checker('Account deletion tests');
  const db = installFakeDb(prisma);
  const sms = fakeSender();
  setOtpSenderForTests(sms);
  env.AUTH_TEST_NUMBERS = '';

  const store: any = {
    orders: [] as any[],
    agriRecs: 0,
    cropCycles: 0,
    soilTests: 0,
    farmDeleted: 0,
    auditUpdates: 0,
  };

  // Extend prisma mock for models touched by AccountDeletionService
  (prisma as any).order = {
    findMany: async ({ where }: any) => store.orders.filter((o: any) => o.farmerId === where.farmerId),
  };
  (prisma as any).orchardRequest = { findMany: async () => [] };
  (prisma as any).fertilizerRequest = { findMany: async () => [] };
  (prisma as any).diseaseRequest = { findMany: async () => [] };
  (prisma as any).consultation = { findMany: async () => [] };
  (prisma as any).agriProductListing = { findMany: async () => [] };
  (prisma as any).agriProductRequest = { findMany: async () => [] };
  (prisma as any).chatMessage = { findMany: async () => [] };
  (prisma as any).agriRecommendation = { deleteMany: async () => { store.agriRecs++; return { count: 1 }; } };
  (prisma as any).cropCycle = { deleteMany: async () => { store.cropCycles++; return { count: 1 }; } };
  (prisma as any).soilTest = { deleteMany: async () => { store.soilTests++; return { count: 1 }; } };
  (prisma as any).accessAuditLog = { updateMany: async () => ({ count: 0 }) };
  (prisma as any).predictionAuditLog = { updateMany: async () => ({ count: 0 }) };
  (prisma as any).authAuditLog.updateMany = async () => {
    store.auditUpdates++;
    return { count: 1 };
  };
  (prisma as any).farmer.delete = async ({ where }: any) => {
    const idx = db.farmer.rows.findIndex((r) => r.id === where.id);
    if (idx < 0) throw new Error('Not found');
    const [removed] = db.farmer.rows.splice(idx, 1);
    store.farmDeleted++;
    return removed;
  };
  (prisma as any).$transaction = async (fn: any) => fn(prisma);

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const api = `http://127.0.0.1:${(server.address() as any).port}/api`;

  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json: any = await res.json();
    return { status: res.status, data: json.data, error: json.error, code: json.error?.details?.code };
  };

  try {
    // Seed 2 farmers via direct row push
    db.farmer.rows.push({
      id: 'farmer-del-1',
      phoneNumber: '+919876543211',
      name: 'Mallesh',
      languageCode: 'te',
      photoUrl: null,
      village: 'Gadwal',
      mandal: 'Gadwal',
      district: 'Mahabubnagar',
      state: 'Telangana',
      dataEnvironment: 'PRODUCTION',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    db.farmer.rows.push({
      id: 'farmer-hold-2',
      phoneNumber: '+919876543212',
      name: 'Suresh',
      languageCode: 'en',
      photoUrl: null,
      dataEnvironment: 'PRODUCTION',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    // 1. Unauthenticated DELETE /farmers/me rejected
    const unauth = await req('DELETE', '/farmers/me', { otp: '123456' });
    assert(unauth.status === 401, 'DELETE /farmers/me without auth returns 401', unauth);

    // 2. Web confirm without explicit confirmation boolean rejected
    const noConfirm = await req('POST', '/auth/account-deletion/confirm', {
      phoneNumber: '9876543211',
      otp: '123456',
      confirmPermanentDeletion: false,
    });
    assert(noConfirm.status === 400, 'confirm requires confirmPermanentDeletion: true', noConfirm);

    // 3. Issue OTP for web deletion & reject wrong OTP
    const sent1 = await req('POST', '/auth/account-deletion/send-otp', { phoneNumber: '9876543211' });
    assert(sent1.status === 200, 'send-otp succeeds for valid Indian mobile', sent1);
    const code1 = sms.sent[sms.sent.length - 1]?.code;

    const wrongOtp = await req('POST', '/auth/account-deletion/confirm', {
      phoneNumber: '9876543211',
      otp: '000000',
      confirmPermanentDeletion: true,
    });
    assert(wrongOtp.status === 400 && wrongOtp.code === 'OTP_INVALID', 'wrong OTP refused', wrongOtp);

    // 4. Right OTP deletes farmer via web endpoint
    const delWeb = await req('POST', '/auth/account-deletion/confirm', {
      phoneNumber: '9876543211',
      otp: code1,
      confirmPermanentDeletion: true,
      reason: 'Testing web deletion',
    });
    assert(delWeb.status === 200 && delWeb.data?.deleted === true, 'web deletion succeeds with OTP', delWeb);
    assert(db.farmer.rows.find((f) => f.id === 'farmer-del-1') === undefined, 'farmer row deleted');
    assert(store.auditUpdates > 0 && store.farmDeleted === 1, 'audit logs redacted & delete executed');

    // 5. Legal retention hold blocks automatic deletion when settled order exists
    store.orders.push({ id: 'ord-1', farmerId: 'farmer-hold-2', paymentStatus: 'SUCCESS', orderStatus: 'DELIVERED' });
    const sent2 = await req('POST', '/auth/account-deletion/send-otp', { phoneNumber: '9876543212' });
    assert(sent2.status === 200, 'send-otp for held account', sent2);
    const code2 = sms.sent[sms.sent.length - 1]?.code;
    const token2 = jwt.sign({ userId: 'farmer-hold-2', farmerId: 'farmer-hold-2', role: 'FARMER' }, env.JWT_SECRET);

    const held = await req('DELETE', '/farmers/me', { otp: code2 }, { Authorization: `Bearer ${token2}` });
    assert(held.status === 409 && held.code === 'LEGAL_RETENTION_HOLD', 'settled order triggers legal retention hold (409)', held);
    assert(db.farmer.rows.find((f) => f.id === 'farmer-hold-2') !== undefined, 'held farmer is NOT deleted');

    // 6. Clearing settled orders allows in-app DELETE /farmers/me
    store.orders.length = 0;
    for (const row of db.phoneOtp.rows.filter((r) => r.phone === '9876543212')) {
      row.createdAt = new Date(row.createdAt.getTime() - 35_000);
    }
    const sent3 = await req('POST', '/auth/account-deletion/send-otp', { phoneNumber: '9876543212' });
    assert(sent3.status === 200, 'send-otp after clearing hold', sent3);
    const code3 = sms.sent[sms.sent.length - 1]?.code;
    const delApp = await req('DELETE', '/farmers/me', { otp: code3, reason: 'In-app deletion' }, { Authorization: `Bearer ${token2}` });
    assert(delApp.status === 200 && delApp.data?.deleted === true, 'in-app DELETE /farmers/me succeeds', delApp);
    assert(db.farmer.rows.find((f) => f.id === 'farmer-hold-2') === undefined, 'farmer removed in-app');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  done();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
