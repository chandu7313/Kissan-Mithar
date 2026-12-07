/**
 * Orchard / Crop planning service: ownership, validation, idempotent submission, safe status changes.
 * Drives the real Express routes, auth and controllers; Prisma and the notification/realtime peers are
 * replaced by in-memory stubs (no database or network).
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:orchard
 */
import http from 'http';
import jwt from 'jsonwebtoken';

async function main() {
  const { Prisma } = await import('@prisma/client');
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { env } = await import('../src/config/env.js');
  const clients = await import('../src/config/clients.js');

  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // ---------- in-memory database ----------
  const requests = new Map<string, any>();
  const reports = new Map<string, any>();
  let seq = 0;
  const dupError = () => new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test', meta: { target: ['farmerId', 'clientRequestId'] } });
  const missing = () => new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: 'test' });
  const matches = (row: any, where: any = {}) => Object.entries(where).every(([k, v]) => v === undefined || row[k] === v);

  patch(prisma.orchardRequest, 'findFirst', async ({ where }: any) => [...requests.values()].find((r) => matches(r, where)) ?? null);
  patch(prisma.orchardRequest, 'findUnique', async ({ where }: any) => requests.get(where.id) ?? null);
  patch(prisma.orchardRequest, 'findMany', async ({ where, skip = 0, take }: any) =>
    [...requests.values()].filter((r) => matches(r, where)).sort((a, b) => b.submittedAt - a.submittedAt).slice(skip, take ? skip + take : undefined));
  patch(prisma.orchardRequest, 'count', async ({ where }: any = {}) => [...requests.values()].filter((r) => matches(r, where)).length);
  patch(prisma.orchardRequest, 'create', async ({ data }: any) => {
    if (data.clientRequestId && [...requests.values()].some((r) => r.farmerId === data.farmerId && r.clientRequestId === data.clientRequestId)) throw dupError();
    await sleep(15); // lets two concurrent submissions both pass any pre-check
    if (data.clientRequestId && [...requests.values()].some((r) => r.farmerId === data.farmerId && r.clientRequestId === data.clientRequestId)) throw dupError();
    const row = { id: `r${++seq}`, expertId: null, submittedAt: new Date(Date.now() + seq), updatedAt: new Date(), ...data, farmer: { id: data.farmerId } };
    requests.set(row.id, row);
    return row;
  });
  patch(prisma.orchardRequest, 'update', async ({ where, data }: any) => {
    const row = requests.get(where.id);
    if (!row) throw missing();
    Object.assign(row, data);
    return { ...row, farmer: { id: row.farmerId }, expert: null };
  });
  patch(prisma.orchardReport, 'upsert', async ({ where, create, update }: any) => {
    const existing = reports.get(where.orchardRequestId);
    const row = existing ? Object.assign(existing, update) : { id: `rep${reports.size + 1}`, ...create };
    reports.set(where.orchardRequestId, row);
    return row;
  });
  patch(prisma.expert, 'findUnique', async () => null);
  patch(prisma, '$transaction', async (arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)));

  // ---------- peers: count calls, optional latency ----------
  const sent = { notifications: [] as any[], emits: [] as any[] };
  let peerDelay = 0;
  patch(clients.NotificationClient, 'sendNotification', async (p: any) => { await sleep(peerDelay); sent.notifications.push(p); });
  patch(clients.RealtimeClient, 'emit', async (event: string, data: any) => { await sleep(peerDelay); sent.emits.push({ event, data }); });

  const server = http.createServer(createApp());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/orchard-requests`;

  const token = (p: any) => jwt.sign(p, env.JWT_SECRET, { expiresIn: '5m' });
  const farmerA = token({ userId: 'u-a', farmerId: 'farmer-a', role: 'FARMER' });
  const farmerB = token({ userId: 'u-b', farmerId: 'farmer-b', role: 'FARMER' });
  const expert = token({ userId: 'u-e', expertId: 'expert-1', role: 'EXPERT' });
  const call = async (method: string, path: string, tok?: string, body?: any) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, headers: res.headers, json: (await res.json().catch(() => ({}))) as any };
  };

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  const payload = (over: any = {}) => ({
    photos: { front: 'https://res.cloudinary.com/demo/front.jpg', gallery: ['https://res.cloudinary.com/demo/g1.jpg'] },
    gps: { latitude: 16.23, longitude: 77.8, village: 'Aiza', district: 'Jogulamba Gadwal', state: 'Telangana' },
    landDetails: { size: '1-3 Acres', soilType: 'Red Soil', waterSources: ['Borewell'], electricity: true, drip: false, existingCrops: ['Cotton'] },
    preferences: { budget: 45000, preferredOrchards: ['Mango'], needExpertSuggestion: true },
    ...over,
  });
  const key = () => `key-${Math.random().toString(36).slice(2)}-${Date.now()}`;

  // ================= ownership =================
  let r = await call('POST', '', farmerB, payload({ clientRequestId: key() }));
  const bId = r.json.data?.id;
  assert(r.status === 201 && Boolean(bId), 'farmer B can submit a request', r);

  r = await call('GET', `/${bId}`, farmerA);
  assert(r.status === 404, 'farmer A cannot read farmer B\'s request by id (404)', r);
  assert(!JSON.stringify(r.json).includes('Aiza') && !JSON.stringify(r.json).includes('16.23'), 'the refusal leaks nothing about B\'s land or location');
  r = await call('GET', `/${bId}`, farmerB);
  assert(r.status === 200 && r.json.data.id === bId, 'farmer B can read their own request');
  r = await call('GET', `/${bId}`, expert);
  assert(r.status === 200, 'staff can read any request');
  r = await call('GET', `/${bId}`);
  assert(r.status === 401, 'unauthenticated read is rejected');

  r = await call('GET', '?viewAsExpert=true', farmerA);
  assert(r.status === 200 && r.json.data.length === 0, 'farmer A cannot list everyone\'s requests with ?viewAsExpert=true', r.json.data?.length);
  r = await call('GET', '', farmerA);
  assert(r.json.data.every((x: any) => x.farmerId === 'farmer-a'), 'a farmer\'s list contains only their own requests');
  r = await call('GET', '/my-requests', expert);
  assert(r.status === 200 && r.json.data.length === 0, 'staff have no personal requests on /my-requests');
  r = await call('GET', '?viewAsExpert=true', expert);
  assert(r.json.data.length >= 1, 'staff can still use viewAsExpert to see all requests');
  const noFarmerId = token({ userId: 'u-x', role: 'FARMER' });
  r = await call('GET', '', noFarmerId);
  assert(r.json.data?.every((x: any) => x.farmerId === 'u-x') ?? r.status >= 400, 'a farmer token with no farmerId never falls through to "everyone"', r.json.data?.length);
  r = await call('POST', '', expert, payload({ clientRequestId: key() }));
  assert(r.status === 403, 'staff cannot submit a farmer\'s survey', r.status);

  // ================= pagination =================
  for (let i = 0; i < 5; i++) await call('POST', '', farmerA, payload({ clientRequestId: key() }));
  r = await call('GET', '/my-requests?limit=2&page=2', farmerA);
  assert(r.json.data.length === 2 && r.json.pagination?.total === 5 && r.json.pagination?.page === 2 && r.json.pagination?.hasMore === true, 'my-requests paginates (page 2 of 5 rows, limit 2)', r.json.pagination);
  r = await call('GET', '/my-requests?limit=100000', farmerA);
  assert(r.json.pagination?.limit === 200, 'limit is capped at 200', r.json.pagination);

  // ================= validation =================
  const bad = async (name: string, over: any, status = 400) => {
    const res = await call('POST', '', farmerA, payload({ clientRequestId: key(), ...over }));
    assert(res.status === status, name, res.json);
  };
  await bad('latitude out of range is rejected', { gps: { latitude: 95, longitude: 77 } });
  await bad('longitude out of range is rejected', { gps: { latitude: 16, longitude: 200 } });
  await bad('a local file path as a photo is rejected (never store device paths)', { photos: { front: '/data/user/0/app/cache/photo.jpg' } });
  await bad('a file:// photo is rejected', { photos: { front: 'file:///tmp/a.jpg' } });
  await bad('a blob: photo is rejected', { photos: { front: 'blob:http://localhost/abc' } });
  await bad('a local path as the voice note is rejected', { voiceNoteUrl: '/var/mobile/note.m4a' });
  await bad('more than 12 gallery photos is rejected', { photos: { gallery: Array.from({ length: 13 }, (_, i) => `https://x.test/${i}.jpg`) } });
  await bad('over-long notes are rejected', { notes: 'x'.repeat(2001) });
  await bad('a negative budget is rejected', { preferences: { budget: -5 } });
  await bad('an absurdly large crop list is rejected', { landDetails: { size: '1', waterSources: [], electricity: false, drip: false, existingCrops: Array.from({ length: 31 }, () => 'a') } });
  await bad('a malformed idempotency key is rejected', { clientRequestId: 'x' });
  await bad('an over-long idempotency key is rejected', { clientRequestId: 'a'.repeat(65) });

  // ================= unanswered questions are not invented =================
  const bare: any = payload({ clientRequestId: key() });
  delete bare.landDetails.electricity;
  delete bare.landDetails.drip;
  delete bare.preferences;
  r = await call('POST', '', farmerA, bare);
  assert(r.status === 201, 'a survey with electricity, drip and budget left unanswered is accepted', r.json);
  const stored = requests.get(r.json.data?.id);
  assert(stored && !('electricity' in stored.landDetails) && !('drip' in stored.landDetails) && stored.preferences === undefined,
    'unanswered questions are stored as missing, never as false', stored?.landDetails);

  // ================= idempotent submission =================
  const notifBefore = sent.notifications.length, emitBefore = sent.emits.length, rowsBefore = requests.size;
  const k1 = key();
  const first = await call('POST', '', farmerA, payload({ clientRequestId: k1 }));
  const again = await call('POST', '', farmerA, payload({ clientRequestId: k1 }));
  assert(first.status === 201 && again.status === 200, 'first submit is 201, replay of the same key is 200', [first.status, again.status]);
  assert(first.json.data.id === again.json.data.id && again.json.idempotentReplay === true, 'replay returns the same request and says so');
  assert(requests.size === rowsBefore + 1, 'only one row is stored for a repeated submission');
  assert(sent.notifications.length === notifBefore + 1 && sent.emits.length === emitBefore + 1, 'only one notification and one staff broadcast are sent');

  const k2 = key();
  const [c1, c2, c3] = await Promise.all([1, 2, 3].map(() => call('POST', '', farmerA, payload({ clientRequestId: k2 }))));
  assert(new Set([c1, c2, c3].map((x) => x.json.data?.id)).size === 1, 'three simultaneous submissions with one key create exactly one request', [c1.status, c2.status, c3.status]);
  assert([c1, c2, c3].every((x) => x.status === 200 || x.status === 201), 'none of the simultaneous submissions fails with an error', [c1.status, c2.status, c3.status]);

  const sharedKey = key();
  const a1 = await call('POST', '', farmerA, payload({ clientRequestId: sharedKey }));
  const b1 = await call('POST', '', farmerB, payload({ clientRequestId: sharedKey }));
  assert(a1.json.data.id !== b1.json.data.id && b1.status === 201, 'the same key from a different farmer is a separate request', [a1.status, b1.status]);

  const before = requests.size;
  const p = payload({ landDetails: { size: '5-10 Acres', soilType: 'Black Soil', waterSources: ['Canal'], electricity: false, drip: true, existingCrops: [] } });
  const n1 = await call('POST', '', farmerA, p);
  const n2 = await call('POST', '', farmerA, p);
  assert(n1.json.data.id === n2.json.data.id && requests.size === before + 1, 'without a key (older app), an identical resubmission within minutes is treated as a duplicate', [n1.status, n2.status]);
  const n3 = await call('POST', '', farmerA, payload({ landDetails: { size: '10+ Acres', soilType: 'Black Soil', waterSources: [], electricity: false, drip: false, existingCrops: [] } }));
  assert(n3.json.data.id !== n1.json.data.id, 'a different submission without a key is accepted');

  // ================= response time: side effects run together =================
  peerDelay = 250;
  const t0 = Date.now();
  await call('POST', '', farmerA, payload({ clientRequestId: key() }));
  const took = Date.now() - t0;
  assert(took < 450, `submit waits for the notification and staff broadcast together, not one after the other (${took} ms, sequential would be 500+)`, took);
  peerDelay = 0;

  // ================= status changes & reports =================
  const target = (await call('POST', '', farmerA, payload({ clientRequestId: key() }))).json.data.id;
  const n0 = sent.notifications.length;
  r = await call('PATCH', `/${target}/status`, expert, { status: 'UNDER_REVIEW' });
  assert(r.status === 200 && sent.notifications.length === n0 + 1, 'a status change notifies the farmer once', r.status);
  r = await call('PATCH', `/${target}/status`, expert, { status: 'UNDER_REVIEW' });
  assert(r.status === 200 && sent.notifications.length === n0 + 1, 'repeating the same status does not notify or broadcast again');
  r = await call('PATCH', '/does-not-exist/status', expert, { status: 'UNDER_REVIEW' });
  assert(r.status === 404, 'a status change on an unknown request is 404');
  r = await call('PATCH', `/${target}/status`, farmerA, { status: 'COMPLETED' });
  assert(r.status === 403, 'a farmer cannot change status', r.status);

  const report = { summary: 'Mango on red soil', recommendedVarieties: [{ crop: 'Mango', variety: 'Banganapalli', yieldPerAcre: '4 t', plantingSeason: 'Jul' }], plantationLayout: { rowSpacingMeters: 8, plantSpacingMeters: 8, totalPlantsEstimate: 60 }, waterRequirement: 'Drip', soilTreatment: 'FYM', pestControl: 'IPM', estimatedBudget: 90000 };
  r = await call('POST', '/does-not-exist/report', expert, report);
  assert(r.status === 404, 'a report for an unknown request is 404, not a server error', r.status);
  const n1c = sent.notifications.length;
  r = await call('POST', `/${target}/report`, expert, report);
  assert(r.status === 201 && requests.get(target).status === 'PLAN_READY' && sent.notifications.length === n1c + 1, 'the first report moves the request to PLAN_READY and notifies once', [r.status, requests.get(target)?.status]);
  r = await call('POST', `/${target}/report`, expert, { ...report, summary: 'Mango on red soil (revised)' });
  assert(r.status === 201 && sent.notifications.length === n1c + 1, 're-sending the report updates it without notifying the farmer again');
  requests.get(target).status = 'COMPLETED';
  await call('POST', `/${target}/report`, expert, report);
  assert(requests.get(target).status === 'COMPLETED', 'a report update never moves a COMPLETED request back to PLAN_READY');

  server.close();
  console.log(`\n📊 Orchard service tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
