/**
 * Conversation-session ownership tests. Drives the real Express routes, auth middleware and
 * controller; only the Prisma calls are replaced by an in-memory store (no database needed).
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:sessions
 */
process.env.GEMINI_API_KEY = '';
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';

import http from 'http';
import jwt from 'jsonwebtoken';

async function main() {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { env } = await import('../src/config/env.js');

  // ---- in-memory stand-in for the Prisma calls these routes make ----
  const sessions = new Map<string, any>();
  const messages: any[] = [];
  const calls = { messageCreate: 0, messageFind: [] as string[], deleteWhere: [] as any[], sessionCreate: [] as any[] };

  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });

  patch(prisma.conversationSession, 'findUnique', async ({ where }: any) => sessions.get(where.id) ?? null);
  patch(prisma.conversationSession, 'findMany', async ({ where }: any) =>
    [...sessions.values()].filter((s) => s.farmerId === where.farmerId).map((s) => ({ ...s, messages: [] })));
  patch(prisma.conversationSession, 'create', async ({ data }: any) => {
    calls.sessionCreate.push(data);
    const row = { id: `sess_${sessions.size + 1}`, isActive: true, metadata: null, createdAt: new Date(), updatedAt: new Date(), ...data };
    sessions.set(row.id, row);
    return row;
  });
  patch(prisma.conversationSession, 'deleteMany', async ({ where }: any) => {
    calls.deleteWhere.push(where);
    const s = sessions.get(where.id);
    if (s && s.farmerId === where.farmerId) { sessions.delete(where.id); return { count: 1 }; }
    return { count: 0 };
  });
  patch(prisma.chatMessage, 'findMany', async ({ where }: any) => {
    calls.messageFind.push(where.sessionId);
    return messages.filter((m) => m.sessionId === where.sessionId);
  });
  patch(prisma.chatMessage, 'create', async ({ data }: any) => {
    calls.messageCreate++;
    const row = { id: `msg_${messages.length + 1}`, createdAt: new Date(), ...data };
    messages.push(row);
    return row;
  });
  patch(prisma.farmer, 'findUnique', async () => null);

  const server = http.createServer(createApp());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const token = (payload: any) => jwt.sign(payload, env.JWT_SECRET, { expiresIn: '5m' });
  const farmerA = token({ userId: 'user-a', farmerId: 'farmer-a', role: 'FARMER' });
  const farmerB = token({ userId: 'user-b', farmerId: 'farmer-b', role: 'FARMER' });
  const admin = token({ userId: 'admin-1', role: 'ADMIN' });

  const call = async (method: string, path: string, tok?: string, body?: any) => {
    const res = await fetch(`${base}/api/ai${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => ({})) as any };
  };

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  // Farmer B owns a conversation with a private message.
  sessions.set('sess_b', { id: 'sess_b', farmerId: 'farmer-b', title: 'B private', languageCode: 'en', isActive: true, metadata: null, createdAt: new Date(), updatedAt: new Date() });
  messages.push({ id: 'msg_b', sessionId: 'sess_b', sender: 'USER', text: 'B secret question', createdAt: new Date() });

  // ---- reading history ----
  let r = await call('GET', '/sessions/sess_b/messages', farmerA);
  assert(r.status === 404, 'farmer A cannot read farmer B\'s messages (404)', r);
  assert(!JSON.stringify(r.json).includes('B secret'), 'response body leaks nothing from B\'s conversation');
  assert(!calls.messageFind.includes('sess_b'), 'B\'s messages are never even queried for A');

  r = await call('GET', '/sessions/sess_b/messages');
  assert(r.status === 401, 'unauthenticated caller cannot read history (401)', r);

  r = await call('GET', '/sessions/sess_b/messages', admin);
  assert(r.status === 404, 'staff token cannot read a farmer\'s conversation through this API', r);

  r = await call('GET', '/sessions/does-not-exist/messages', farmerA);
  assert(r.status === 404, 'unknown session id looks identical to someone else\'s (404)', r);

  r = await call('GET', '/sessions/sess_b/messages', farmerB);
  assert(r.status === 200 && r.json.data?.length === 1, 'farmer B can read their own messages', r);

  // ---- listing ----
  r = await call('GET', '/sessions', farmerA);
  assert(r.status === 200 && r.json.data.length === 0, 'farmer A\'s session list does not include B\'s sessions', r);
  r = await call('GET', '/sessions', farmerB);
  assert(r.status === 200 && r.json.data.length === 1, 'farmer B sees only their own session', r);
  r = await call('GET', '/sessions', admin);
  assert(r.status === 200 && r.json.data.length === 0, 'staff token gets an empty list, not all farmers\' sessions', r);

  // ---- deleting ----
  r = await call('DELETE', '/sessions/sess_b', farmerA);
  assert(r.status === 404 && sessions.has('sess_b'), 'farmer A cannot delete B\'s session; it still exists', r);
  assert(calls.deleteWhere.at(-1)?.farmerId === 'farmer-a', 'delete is scoped by the caller\'s farmer id in the query itself', calls.deleteWhere);
  r = await call('DELETE', '/sessions/sess_b');
  assert(r.status === 401 && sessions.has('sess_b'), 'unauthenticated delete is rejected', r);

  // ---- creating ----
  r = await call('POST', '/sessions', undefined, { title: 'x' });
  assert(r.status === 401, 'guest cannot create a saved session', r);
  r = await call('POST', '/sessions', farmerA, { title: 'My crop questions' });
  assert(r.status === 201 && r.json.data.farmerId === 'farmer-a', 'created session belongs to the caller, not a body-supplied id', r);
  r = await call('POST', '/sessions', farmerA, { title: 'spoof', farmerId: 'farmer-b' });
  assert(r.status === 201 && r.json.data.farmerId === 'farmer-a', 'a farmerId in the request body is ignored', r);

  // ---- chatting ----
  const before = calls.messageCreate;
  r = await call('POST', '/chat', farmerA, { message: 'hello', sessionId: 'sess_b' });
  assert(r.status === 404, 'farmer A cannot post into B\'s conversation (404)', r);
  r = await call('POST', '/chat', undefined, { message: 'hello', sessionId: 'sess_b' });
  assert(r.status === 404, 'a guest cannot post into B\'s conversation (404)', r);
  assert(calls.messageCreate === before && messages.every((m) => m.sessionId !== 'sess_b' || m.id === 'msg_b'),
    'nothing was written into B\'s conversation by the rejected attempts');

  r = await call('POST', '/chat', undefined, { message: 'hello' });
  assert(r.status === 200 && !String(r.json.data?.sessionId).startsWith('sess_'), 'guest can still chat without saved history', r);

  const createdBefore = calls.sessionCreate.length;
  r = await call('POST', '/chat', farmerA, { message: 'hello' });
  assert(r.status === 200, 'signed-in farmer can chat', r);
  assert(calls.sessionCreate.length === createdBefore + 1 && calls.sessionCreate.at(-1).farmerId === 'farmer-a',
    'a signed-in farmer\'s chat is saved under their own farmer id (no longer treated as "guest")', calls.sessionCreate);

  const ownId = r.json.data?.sessionId;
  r = await call('POST', '/chat', farmerA, { message: 'hello again', sessionId: ownId });
  assert(r.status === 200 && r.json.data.sessionId === ownId, 'farmer A can continue their own session', r);

  r = await call('POST', '/chat', admin, { message: 'hello' });
  assert(r.status === 200 && calls.sessionCreate.at(-1).farmerId === 'farmer-a', 'staff chat is stateless and creates no farmer session', r);

  server.close();
  console.log(`\n📊 Session ownership tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
