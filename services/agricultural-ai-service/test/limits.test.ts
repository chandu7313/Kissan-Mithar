/**
 * LLM budget / rate-limit tests. Drives the real Express route + limiter; Prisma is stubbed in memory.
 * Counters use process memory, or Redis when REDIS_URL is set (run it both ways).
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:limits
 *      DATABASE_URL=... REDIS_URL=redis://127.0.0.1:6390 npm run test:limits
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
  const { getRedis, counterGet } = await import('../src/config/redis.js');
  const { dayKey, LlmBudget } = await import('../src/services/ai/limits.service.js');
  const { OrchestratorService } = await import('../src/services/ai/orchestrator.service.js');

  const redis = getRedis();
  if (redis && redis.status !== 'ready') await new Promise((res) => redis.once('ready', res));
  console.log(`Counter backend: ${redis ? 'Redis' : 'process memory'}\n`);

  // ---- Prisma stubs; these also count how often the chat pipeline really ran ----
  const seen = { farmerLookups: 0, messageCreates: 0 };
  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });
  patch(prisma.farmer, 'findUnique', async () => { seen.farmerLookups++; return null; });
  patch(prisma.conversationSession, 'findUnique', async () => null);
  patch(prisma.conversationSession, 'create', async ({ data }: any) => ({ id: 's_' + Math.random().toString(36).slice(2), ...data }));
  patch(prisma.chatMessage, 'create', async ({ data }: any) => { seen.messageCreates++; return { id: 'm_' + Math.random().toString(36).slice(2), ...data }; });

  const server = http.createServer(createApp());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const run = Date.now().toString(36); // unique ids so reruns against the same Redis do not collide
  const farmerToken = (id: string) => jwt.sign({ userId: `u-${id}`, farmerId: id, role: 'FARMER' }, env.JWT_SECRET, { expiresIn: '5m' });
  const chat = async (opts: { farmer?: string; ip?: string; message?: string }) => {
    const res = await fetch(`${base}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(opts.farmer ? { authorization: `Bearer ${farmerToken(opts.farmer)}` } : {}),
        ...(opts.ip ? { 'x-forwarded-for': opts.ip } : {}),
      },
      body: JSON.stringify({ message: opts.message ?? 'hello' }),
    });
    return { status: res.status, retryAfter: res.headers.get('retry-after'), body: (await res.json().catch(() => ({}))) as any };
  };
  const limited = (r: any) => r.body?.data?.limited === true;
  const reason = (r: any) => r.body?.data?.limitReason;

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const setLimits = (o: Record<string, number>) => Object.entries(o).forEach(([k, v]) => (process.env[k] = String(v)));
  const reset = () => setLimits({
    AI_RATE_PER_MIN_FARMER: 1000, AI_RATE_PER_MIN_GUEST: 1000, AI_DAILY_MESSAGES_FARMER: 100000,
    AI_DAILY_MESSAGES_GUEST: 100000, AI_DAILY_TOKENS_FARMER: 100_000_000,
    AI_GLOBAL_DAILY_GUEST_MESSAGES: 100_000_000, AI_GLOBAL_DAILY_TOKENS: 100_000_000_000,
  });
  const day = dayKey();

  // ---- A. guest burst limit, per IP ----
  reset(); setLimits({ AI_RATE_PER_MIN_GUEST: 3 });
  const ipA = `10.${run}.0.1`, ipB = `10.${run}.0.2`;
  const a = [await chat({ ip: ipA }), await chat({ ip: ipA }), await chat({ ip: ipA }), await chat({ ip: ipA })];
  assert(a.slice(0, 3).every((r) => r.status === 200 && !limited(r)), 'guest: first 3 messages in a minute are answered', a.map((r) => r.body?.data?.limitReason));
  assert(limited(a[3]) && reason(a[3]) === 'RATE', 'guest: 4th message in a minute is limited (RATE)', a[3].body);
  assert(a[3].status === 200 && a[3].body.success === true, 'limited request is a normal 200 chat reply, not an HTTP error (the app would swap in mock answers on errors)');
  assert(Number(a[3].retryAfter) >= 1 && Number(a[3].retryAfter) <= 60 && a[3].body.data.retryAfterSeconds === Number(a[3].retryAfter), 'Retry-After is within the minute and matches the body', a[3].retryAfter);
  const other = await chat({ ip: ipB });
  assert(!limited(other), 'a different guest IP is not affected');

  // ---- B. farmer burst limit, per farmer ----
  reset(); setLimits({ AI_RATE_PER_MIN_FARMER: 2 });
  const fB1 = `farmer-b1-${run}`, fB2 = `farmer-b2-${run}`;
  const b = [await chat({ farmer: fB1 }), await chat({ farmer: fB1 }), await chat({ farmer: fB1 })];
  assert(!limited(b[0]) && !limited(b[1]) && limited(b[2]) && reason(b[2]) === 'RATE', 'farmer: 3rd message in a minute is limited', b.map((r) => reason(r)));
  assert(!limited(await chat({ farmer: fB2 })), 'a different farmer is not affected');

  // ---- C. a limited request does no work and speaks the farmer's language ----
  reset(); setLimits({ AI_RATE_PER_MIN_GUEST: 1 });
  const ipC = `10.${run}.0.3`;
  await chat({ ip: ipC });
  const lookupsBefore = seen.farmerLookups, createsBefore = seen.messageCreates;
  const c = await chat({ ip: ipC, message: 'నా పంట ఆకులు పసుపు రంగులో ఉన్నాయి' });
  assert(limited(c) && /[ఀ-౿]/.test(c.body.data.reply), 'limited reply is in Telugu for a Telugu message', c.body.data?.reply);
  assert(c.body.data.detectedIntent === 'RATE_LIMITED' && c.body.data.uiCards.length === 0, 'limited reply carries no cards and a RATE_LIMITED intent');
  assert(seen.farmerLookups === lookupsBefore && seen.messageCreates === createsBefore, 'limited request never reached the profile lookup, LLM pipeline or database writes');

  // ---- D. daily messages per farmer ----
  reset(); setLimits({ AI_DAILY_MESSAGES_FARMER: 3 });
  const fD = `farmer-d-${run}`;
  const d = [await chat({ farmer: fD }), await chat({ farmer: fD }), await chat({ farmer: fD }), await chat({ farmer: fD })];
  assert(d.slice(0, 3).every((r) => !limited(r)) && limited(d[3]) && reason(d[3]) === 'DAILY_MESSAGES', 'farmer: 4th message of the day is limited (DAILY_MESSAGES)', d.map((r) => reason(r)));
  assert(d[3].body.data.retryAfterSeconds >= 1 && d[3].body.data.retryAfterSeconds <= 86400, 'daily limit retries after the IST midnight reset', d[3].body.data.retryAfterSeconds);

  // ---- E. daily tokens per farmer (real usage reported by the LLM) ----
  reset(); setLimits({ AI_DAILY_TOKENS_FARMER: 1000 });
  const fE = `farmer-e-${run}`, fE2 = `farmer-e2-${run}`;
  assert(!limited(await chat({ farmer: fE })), 'farmer under the token cap is answered');
  await LlmBudget.recordTokens(fE, 1500);
  const e = await chat({ farmer: fE });
  assert(limited(e) && reason(e) === 'DAILY_TOKENS', 'farmer over the daily token cap is limited (DAILY_TOKENS)', e.body.data);
  assert(!limited(await chat({ farmer: fE2 })), 'another farmer\'s tokens are counted separately');

  // ---- F. guests share one daily cap, so spoofed IPs cannot dodge it ----
  reset();
  const guestsSoFar = await counterGet(`ai:msgs:${day}:guests`);
  setLimits({ AI_GLOBAL_DAILY_GUEST_MESSAGES: guestsSoFar + 2 });
  const f = [await chat({ ip: `10.${run}.1.1` }), await chat({ ip: `10.${run}.1.2` }), await chat({ ip: `10.${run}.1.3` })];
  assert(!limited(f[0]) && !limited(f[1]) && limited(f[2]) && reason(f[2]) === 'GUEST_BUDGET', 'guests with different (spoofed) IPs still hit the shared guest cap', f.map((r) => reason(r)));
  assert(!limited(await chat({ farmer: `farmer-f-${run}` })), 'the guest cap does not affect signed-in farmers');

  // ---- G. real token usage from the orchestrator is recorded ----
  reset();
  const fG = `farmer-g-${run}`;
  const globalBefore = await counterGet(`ai:tokens:${day}:global`);
  const original = (OrchestratorService as any).geminiProvider;
  (OrchestratorService as any).geminiProvider = {
    isAvailable: () => true,
    generateResponse: async () => ({ content: 'ok', tokensUsed: 321 }),
  };
  await chat({ farmer: fG });
  await new Promise((r) => setTimeout(r, 100));
  (OrchestratorService as any).geminiProvider = original;
  assert(await counterGet(`ai:tokens:${day}:f:${fG}`) === 321, 'orchestrator records the farmer\'s real token usage (321)');
  assert(await counterGet(`ai:tokens:${day}:global`) === globalBefore + 321, 'orchestrator also adds it to the global daily total');

  // ---- H. global hard ceiling stops everyone ----
  reset();
  const globalNow = await counterGet(`ai:tokens:${day}:global`);
  setLimits({ AI_GLOBAL_DAILY_TOKENS: globalNow + 500 });
  assert(!limited(await chat({ farmer: `farmer-h-${run}` })), 'under the global token ceiling, requests are answered');
  await LlmBudget.recordTokens(`farmer-h2-${run}`, 600);
  const h1 = await chat({ farmer: `farmer-h3-${run}` });
  const h2 = await chat({ ip: `10.${run}.2.1` });
  assert(limited(h1) && reason(h1) === 'GLOBAL_BUDGET' && limited(h2) && reason(h2) === 'GLOBAL_BUDGET', 'over the global ceiling, farmers and guests are both limited (GLOBAL_BUDGET)', [reason(h1), reason(h2)]);

  // ---- I. input size cap ----
  reset();
  const big = await chat({ farmer: `farmer-i-${run}`, message: 'x'.repeat(2001) });
  assert(big.status === 400, 'a 2001-character message is rejected before it can be billed (400)', big.status);
  const ok = await chat({ farmer: `farmer-i2-${run}`, message: 'x'.repeat(2000) });
  assert(ok.status === 200, 'a 2000-character message is still accepted');

  server.close();
  redis?.disconnect();
  // ---- Voice: a chat message may bring one listening request and up to three voiced reply pieces ----
  reset(); setLimits({ AI_RATE_PER_MIN_FARMER: 2 });
  const { SPEECH_PER_MESSAGE } = await import('../src/services/ai/limits.service.js');
  const voiceFarmer = { farmerId: `farmer-voice-${run}`, guestId: 'g' };
  const voice = [];
  for (let i = 0; i < 2 * SPEECH_PER_MESSAGE + 1; i++) voice.push(await LlmBudget.checkSpeech(voiceFarmer));
  assert(SPEECH_PER_MESSAGE >= 4, 'voice: room for one listening request and three reply pieces per message', SPEECH_PER_MESSAGE);
  assert(voice.slice(0, 2 * SPEECH_PER_MESSAGE).every((d) => d.ok) && !voice.at(-1)!.ok && voice.at(-1)!.reason === 'RATE',
    'voice: 2 messages a minute allow 10 voice requests; the 11th waits', voice.map((d) => d.ok));

  console.log(`\n📊 LLM budget tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
