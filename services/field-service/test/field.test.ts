import crypto from 'crypto';
import http from 'http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import {
  bookCounts,
  bookSchema,
  saveDecision,
  staffFarmerWhere,
  summarize,
} from '../src/modules/farmRecords/farmRecords.routes.js';

async function runFieldServiceTests() {
  console.log('🧪 Starting Independent Field Service Test Suite...\n');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) {
      console.log(`✅ PASS: ${name}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${name}`, detail || '');
      failed++;
    }
  };

  try {
    // 1. Health & request tracing
    const health = await fetch(`${baseUrl}/health`);
    const healthJson: any = await health.json();
    assert(health.status === 200, 'GET /health returns 200 OK');
    assert(healthJson.service === 'kissan-mithar-field-service', 'Confirms field-service identity');
    assert(Boolean(health.headers.get('x-request-id')), 'Echoes x-request-id header');

    // 2. Labour catalog (public)
    const cat = await fetch(`${baseUrl}/api/labour-requests/catalog`);
    const catJson: any = await cat.json();
    assert(cat.status === 200 && Array.isArray(catJson.data), 'GET /api/labour-requests/catalog returns wage guidelines');

    // 3. Labour Zod enum rejection
    const badLabour = await fetch(`${baseUrl}/api/labour-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'INVALID_TASK_ENUM' }),
    });
    assert(badLabour.status === 400, 'POST /api/labour-requests rejects invalid taskType enum (400)');

    // 3b. A request with no identifiable farmer must be rejected, never filed under an arbitrary farmer
    const anonLabour = await fetch(`${baseUrl}/api/labour-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'WEEDING', labourersRequired: 3 }),
    });
    assert(anonLabour.status === 400, 'POST /api/labour-requests without a farmer identity is rejected (400), not assigned to the first farmer');

    // 4. Auth guards for consultations & experts & admin collaborations
    const unauthConsult = await fetch(`${baseUrl}/api/consultations`);
    assert(unauthConsult.status === 401, 'GET /api/consultations without auth returns 401');

    const farmerToken = jwt.sign({ userId: 'f1', role: 'FARMER' }, env.JWT_SECRET, { expiresIn: '1h' });
    const farmerExperts = await fetch(`${baseUrl}/api/experts`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
    });
    assert(farmerExperts.status === 403, 'GET /api/experts forbids FARMER role (403)');

    // 5. Collaboration validation
    const badCollab = await fetch(`${baseUrl}/api/collaborations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyName: '' }),
    });
    assert(badCollab.status === 400, 'POST /api/collaborations rejects empty payload (400)');

    // 6. Internal machinery endpoint enforces HMAC auth
    const unsignedMach = await fetch(`${baseUrl}/internal/machinery/availability?machineryType=Tractor`);
    assert(unsignedMach.status === 403, 'GET /internal/machinery/availability rejects unsigned request (403)');

    const ts = String(Date.now());
    const sig = crypto
      .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
      .update(`ai-service:${ts}:GET:/internal/machinery/availability`)
      .digest('hex');

    const signedMach = await fetch(`${baseUrl}/internal/machinery/availability?machineryType=Tractor`, {
      headers: {
        'x-service-name': 'ai-service',
        'x-service-timestamp': ts,
        'x-service-signature': sig,
      },
    });
    const machJson: any = await signedMach.json();
    // The lookup is DB-backed (machinery_assets). A valid signature must get past auth:
    // 200 with data when a database is reachable, 503 when it is not (CI has no DB).
    const signedAccepted = signedMach.status === 200
      ? machJson.data?.machineryType === 'Tractor'
      : signedMach.status === 503;
    assert(signedAccepted, `Signed internal machinery lookup passes HMAC auth (status ${signedMach.status})`);

    // 7. Farm Records
    const put = (token: string | null, body: unknown, extra: Record<string, string> = {}) =>
      fetch(`${baseUrl}/api/farm-records/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
        body: JSON.stringify(body),
      });
    const goodBook = {
      version: 1,
      fields: [{ id: 'fld1', number: 1, acres: 2.5, seasons: [{ id: 's1', cropId: 'cotton', season: 'kharif', year: 2026, startedOn: '2026-06-10T00:00:00.000', active: true }] }],
      records: [
        { id: 'r1', kind: 'expense', date: '2026-07-01T00:00:00.000', fieldId: 'fld1', seasonId: 's1', expenseCategory: 'seeds', amount: 3200, photoPath: '/data/user/0/app/photo.jpg' },
        { id: 'r2', kind: 'sale', date: '2026-11-20T00:00:00.000', fieldId: 'fld1', seasonId: 's1', quantity: 8, unit: 'quintal', pricePerUnit: 7000, buyerName: 'Ravi Traders', paymentStatus: 'pending', receivedAmount: 20000 },
      ],
    };
    const goodSummary = { investment: 3200, income: 56000, received: 20000, pendingFromBuyers: 36000, owedToShops: 0, byCategory: { seeds: 3200 }, crops: [{ crop: 'cotton', acres: 2.5, investment: 3200, income: 56000 }] };

    assert((await put(null, { book: goodBook, summary: goodSummary, clientUpdatedAt: new Date().toISOString() })).status === 401,
      'PUT /api/farm-records/me without a login returns 401 (guests keep records on the phone)');
    const staffToken = jwt.sign({ userId: 'a1', role: 'ADMIN', staffRole: 'SYSTEM_ADMIN' }, env.JWT_SECRET, { expiresIn: '1h' });
    assert((await put(staffToken, { book: goodBook, summary: goodSummary, clientUpdatedAt: new Date().toISOString() })).status === 403,
      'Staff cannot write a farm record book as their own (403)');
    const badKind = await put(farmerToken, { book: { ...goodBook, records: [{ ...goodBook.records[0], kind: 'loan' }] }, summary: goodSummary, clientUpdatedAt: new Date().toISOString() });
    assert(badKind.status === 400, 'An unknown record kind is rejected (400)', badKind.status);
    const negative = await put(farmerToken, { book: { ...goodBook, records: [{ ...goodBook.records[0], amount: -5 }] }, summary: goodSummary, clientUpdatedAt: new Date().toISOString() });
    assert(negative.status === 400, 'A negative amount is rejected (400)', negative.status);
    const badSummary = await put(farmerToken, { book: goodBook, summary: { ...goodSummary, income: -1 }, clientUpdatedAt: new Date().toISOString() });
    assert(badSummary.status === 400, 'A negative total is rejected (400)', badSummary.status);
    const huge = await put(farmerToken, { book: goodBook, summary: goodSummary, clientUpdatedAt: new Date().toISOString(), pad: 'x'.repeat(1_100_000) });
    assert(huge.status === 413, 'A book over 1 MB is refused (413)', huge.status);
    const farmerList = await fetch(`${baseUrl}/api/farm-records/farmers`, { headers: { Authorization: `Bearer ${farmerToken}` } });
    assert(farmerList.status === 403, "A farmer cannot list other farmers' books (403)", farmerList.status);
    const anonSummary = await fetch(`${baseUrl}/api/farm-records/summary`);
    assert(anonSummary.status === 401, 'The staff summary needs a login (401)');

    const parsedBook = bookSchema.parse(goodBook);
    assert(!('photoPath' in parsedBook.records[0]), 'Photo paths on the phone are not stored');
    assert(bookSchema.safeParse({ ...goodBook, records: [{ ...goodBook.records[0], expenseCategory: 'droneSpraying' }] }).success,
      'A category from a newer app version is still accepted');
    assert(!bookSchema.safeParse({ ...goodBook, records: [{ ...goodBook.records[0], expenseCategory: '<script>' }] }).success,
      'A category that is not a plain word is rejected');
    assert(!bookSchema.safeParse({ ...goodBook, records: Array.from({ length: 5001 }, (_, i) => ({ ...goodBook.records[0], id: `r${i}` })) }).success,
      'More than 5000 records is rejected');
    const counts = bookCounts(parsedBook);
    assert(counts.fieldsCount === 1 && counts.recordsCount === 2 && counts.acres === 2.5 && counts.lastRecordAt?.getFullYear() === 2026 && counts.lastRecordAt.getMonth() === 10 && counts.lastRecordAt.getDate() === 20,
      'Counts come from the book: fields, records, acres, newest record date', counts);

    const t0 = new Date('2026-12-01T10:00:00Z');
    const saved = { clientUpdatedAt: t0, fieldsCount: 1, recordsCount: 2 };
    assert(saveDecision(null, { fields: [], records: [] }, t0) === 'save', 'A first book is saved, even an empty one');
    assert(saveDecision(saved, { fields: [], records: [] }, new Date('2026-12-02T00:00:00Z')) === 'conflict',
      'An empty book never wipes a saved book with records (fresh install must restore)');
    assert(saveDecision(saved, parsedBook, new Date('2026-11-30T00:00:00Z')) === 'stale', 'An older book does not replace a newer one');
    assert(saveDecision(saved, parsedBook, new Date('2026-12-02T00:00:00Z')) === 'save', 'A newer book replaces the saved one');

    const scoped = (districts: string, envHeader?: string) =>
      staffFarmerWhere({ callerService: 'api-gateway', headers: { 'x-user-districts': districts, ...(envHeader ? { 'x-data-environment': envHeader } : {}) }, user: { role: 'ADMIN' } } as any);
    assert(JSON.stringify(scoped('*')) === JSON.stringify({ dataEnvironment: 'PRODUCTION' }), 'Company-wide staff see production farmers in every district');
    assert(JSON.stringify(scoped('d1,d2')) === JSON.stringify({ dataEnvironment: 'PRODUCTION', districtId: { in: ['d1', 'd2'] } }), 'District staff see only their districts');
    assert(JSON.stringify(scoped('-')) === JSON.stringify({ dataEnvironment: 'PRODUCTION', districtId: { in: [] } }), 'Staff with no districts see no farmers');
    assert(scoped('*', 'DEMO').dataEnvironment === 'DEMO', 'The demo view shows demo farmers only');
    const direct = staffFarmerWhere({ headers: {}, user: { role: 'ADMIN', staffRole: 'DISTRICT_ADMIN' } } as any);
    assert(JSON.stringify(direct) === JSON.stringify({ dataEnvironment: 'PRODUCTION', districtId: { in: [] } }), 'A direct call (not via the gateway) by district staff sees nothing');

    const at = new Date('2026-12-10T00:00:00Z');
    const sum = summarize([
      { fieldsCount: 1, acres: 2.5, recordsCount: 2, investment: 3200, income: 56000, received: 20000, pendingFromBuyers: 36000, owedToShops: 0, crops: [{ crop: 'cotton', acres: 2.5, investment: 3200, income: 56000 }], byCategory: { seeds: 3200 }, updatedAt: at, farmer: { district: 'Siddipet' } },
      { fieldsCount: 2, acres: 4, recordsCount: 5, investment: 10000, income: 0, received: 0, pendingFromBuyers: 0, owedToShops: 1500, crops: [{ crop: 'cotton', acres: 1, investment: 4000, income: 0 }, { crop: 'paddy', acres: 3, investment: 6000, income: 0 }], byCategory: { seeds: 800, labour: 9200 }, updatedAt: new Date('2026-12-01T00:00:00Z'), farmer: { district: null } },
    ]);
    assert(sum.totals.farmers === 2 && sum.totals.acres === 6.5 && sum.totals.investment === 13200 && sum.totals.owedToShops === 1500,
      'Summary totals add up across farmers', sum.totals);
    const cotton = sum.byCrop.find((c) => c.crop === 'cotton');
    assert(cotton?.farmers === 2 && cotton.acres === 3.5 && sum.byCrop.length === 2, 'Crops add up across farmers', sum.byCrop);
    assert(sum.byDistrict.some((d) => d.district === 'Not set' && d.farmers === 1), 'Farmers with no district are grouped as "Not set"', sum.byDistrict);
    assert(sum.byCategory.seeds === 4000 && sum.byCategory.labour === 9200 && sum.lastSyncAt?.getTime() === at.getTime(), 'Spend by category and last sync time', sum);
  } finally {
    server.close();
  }

  console.log(`\n📊 FIELD SERVICE TESTS: ${passed} PASSED, ${failed} FAILED`);
  if (failed > 0) process.exit(1);
}

runFieldServiceTests();
