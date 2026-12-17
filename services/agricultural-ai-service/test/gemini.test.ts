/**
 * Gemini provider request/response shape. axios is stubbed; no key or network is used.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:gemini
 */
process.env.GEMINI_API_KEY = 'AQ.test-key-not-real-1234567890';
delete process.env.GEMINI_MODEL;

async function main() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  // The provider may load axios as ESM or CJS; stub every copy so nothing ever reaches the network.
  const axiosCopies = [(await import('axios')).default, req('axios'), req('axios').default].filter(Boolean);
  const { GeminiProvider, DEFAULT_GEMINI_MODEL } = await import('../src/services/ai/providers/gemini.provider.js');
  const { agentTools } = await import('../src/services/ai/tools/registry.js');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  let sent: { url: string; body: any; config: any } | null = null;
  let reply: any = {};
  const fakePost = async (url: string, body: any, config: any) => {
    sent = { url, body, config };
    if (reply instanceof Error) throw reply;
    return { data: reply };
  };
  for (const a of axiosCopies) {
    a.post = fakePost;
    a.defaults.adapter = async () => { throw new Error('network blocked in test'); };
  }

  const provider = new GeminiProvider();
  reply = {
    candidates: [{ content: { parts: [
      { text: 'Thinking about soil values…', thought: true },
      { text: 'I need your soil test values.' },
      { functionCall: { name: 'ml_recommend_crop', args: { N: 90 } } },
    ] } }],
    usageMetadata: { totalTokenCount: 321 },
  };
  const res = await provider.generateResponse([{ role: 'user', content: 'Which crop?' }], agentTools, 'You are KM 360');

  assert(DEFAULT_GEMINI_MODEL === 'gemini-3.8-flash', 'default model is the current stable Flash');
  assert(sent!.url.endsWith('/models/gemini-3.8-flash:generateContent'), 'calls the default model', sent!.url);
  assert(!sent!.url.includes('key=') && !sent!.url.includes('AQ.'), 'API key is not in the URL', sent!.url);
  assert(sent!.config.headers['x-goog-api-key'] === process.env.GEMINI_API_KEY, 'API key is sent in the x-goog-api-key header');
  assert(res.content === 'I need your soil test values.', 'thought parts are left out of the reply', res.content);
  assert(res.toolCalls?.[0]?.name === 'ml_recommend_crop' && res.toolCalls[0].arguments.N === 90, 'function calls are returned', res.toolCalls);
  assert(res.tokensUsed === 321, 'token usage is reported for the budget');

  const decl = sent!.body.tools[0].functionDeclarations.find((d: any) => d.name === 'ml_recommend_crop');
  assert(decl.parameters.type === 'OBJECT' && decl.parameters.properties.N.type === 'NUMBER' && decl.parameters.properties.soil_type.type === 'STRING',
    'tool parameter types are converted to Gemini upper case', decl.parameters.properties.N);
  assert(sent!.body.systemInstruction.parts[0].text === 'You are KM 360', 'system prompt is sent as systemInstruction');

  process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
  const { env } = await import('../src/config/env.js');
  (env as any).GEMINI_MODEL = 'gemini-3.5-flash-lite';
  await provider.generateResponse([{ role: 'user', content: 'hi' }]);
  assert(sent!.url.endsWith('/models/gemini-3.5-flash-lite:generateContent'), 'GEMINI_MODEL overrides the default', sent!.url);
  assert(sent!.body.tools === undefined, 'no tools block when no tools are given');

  // A failed call is thrown (the orchestrator then uses the offline model path) and the key is not logged.
  const err: any = new Error('Request failed with status code 404');
  err.response = { status: 404, data: { error: { message: 'model not found' } } };
  err.config = { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } };
  reply = err;
  const logged: string[] = [];
  const { logger } = await import('../src/config/logger.js');
  const realError = logger.error.bind(logger);
  (logger as any).error = (obj: any, msg: string) => logged.push(JSON.stringify(obj) + msg);
  let threw = false;
  try { await provider.generateResponse([{ role: 'user', content: 'hi' }]); } catch { threw = true; }
  (logger as any).error = realError;
  assert(threw, 'API errors are thrown so the offline path can answer');
  assert(logged.length === 1 && !logged[0].includes('AQ.test-key'), 'the error log does not contain the key', logged);

  // Fallback: a busy main model (503/429) or a timeout is retried once on the lighter model.
  (env as any).GEMINI_MODEL = undefined;
  const { PRIMARY_TIMEOUT_MS, FALLBACK_TIMEOUT_MS } = await import('../src/services/ai/providers/gemini.provider.js');
  const calls: Array<{ url: string; timeout: number }> = [];
  const busy = (status?: number, code?: string) => { const e: any = new Error('busy'); if (status) e.response = { status, data: { error: { message: 'high demand' } } }; if (code) e.code = code; return e; };
  const scripted = (first: any) => async (url: string, body: any, config: any) => {
    calls.push({ url, timeout: config.timeout });
    sent = { url, body, config };
    if (calls.length === 1 && first) throw first;
    return { data: { candidates: [{ content: { parts: [{ text: 'fallback answer' }] } }] } };
  };
  const quiet = () => { (logger as any).error = () => {}; (logger as any).warn = () => {}; };
  const realWarn = logger.warn.bind(logger);
  quiet();
  for (const [label, first] of [['503 busy', busy(503)], ['429 rate limit', busy(429)], ['timeout', busy(undefined, 'ECONNABORTED')]] as const) {
    calls.length = 0;
    for (const a of axiosCopies) a.post = scripted(first);
    const r = await provider.generateResponse([{ role: 'user', content: 'hi' }]);
    assert(calls.length === 2 && calls[0].url.includes('/gemini-3.8-flash:') && calls[1].url.includes('/gemini-3.5-flash-lite:') && r.content === 'fallback answer',
      `${label} on the main model is retried on gemini-3.5-flash-lite`, calls);
    assert(calls[0].timeout === PRIMARY_TIMEOUT_MS && calls[1].timeout === FALLBACK_TIMEOUT_MS && PRIMARY_TIMEOUT_MS + FALLBACK_TIMEOUT_MS <= 15000,
      `${label}: both calls fit inside half the gateway's 25 s`, calls);
    assert(calls.every((c) => !c.url.includes('AQ.')), `${label}: key not in either URL`);
  }

  for (const [label, first] of [['400 bad request', busy(400)], ['401 bad key', busy(401)]] as const) {
    calls.length = 0;
    for (const a of axiosCopies) a.post = scripted(first);
    let t = false;
    try { await provider.generateResponse([{ role: 'user', content: 'hi' }]); } catch { t = true; }
    assert(t && calls.length === 1, `${label} is not retried on the fallback model`, calls);
  }

  calls.length = 0;
  (env as any).GEMINI_FALLBACK_MODEL = '';
  for (const a of axiosCopies) a.post = scripted(busy(503));
  let disabledThrew = false;
  try { await provider.generateResponse([{ role: 'user', content: 'hi' }]); } catch { disabledThrew = true; }
  assert(disabledThrew && calls.length === 1, 'an empty GEMINI_FALLBACK_MODEL turns the fallback off', calls);

  calls.length = 0;
  (env as any).GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
  for (const a of axiosCopies) a.post = async (url: string, b: any, c: any) => { calls.push({ url, timeout: c.timeout }); throw busy(503); };
  let bothThrew = false;
  try { await provider.generateResponse([{ role: 'user', content: 'hi' }]); } catch { bothThrew = true; }
  assert(bothThrew && calls.length === 2, 'if the fallback is busy too, the error is thrown (offline path answers)', calls);
  (logger as any).error = realError; (logger as any).warn = realWarn;

  // ---- structured output for the typed understanding step ----
  let json: any = null;
  for (const a of axiosCopies) a.post = async (url: string, b: any, c: any) => {
    json = { url, body: b, config: c };
    return { data: { candidates: [{ content: { parts: [{ text: '{"intent":"MANDI_PRICE","confidence":0.9}' }] } }], usageMetadata: { totalTokenCount: 77 } } };
  };
  const { TURN_UNDERSTANDING_JSON_SCHEMA } = await import('../src/services/ai/agent/intents.js');
  const out = await provider.generateJson({ model: 'gemini-3.5-flash-lite', system: 'sys', prompt: 'Message: పత్తి ధర', schema: TURN_UNDERSTANDING_JSON_SCHEMA, timeoutMs: 2500 });
  const gc = json.body.generationConfig;
  assert((out.json as any).intent === 'MANDI_PRICE' && out.tokensUsed === 77, 'the JSON answer is parsed and its tokens counted');
  assert(json.url.endsWith('/models/gemini-3.5-flash-lite:generateContent') && json.config.timeout === 2500 && json.config.headers['x-goog-api-key'],
    'the typed step calls its own model, with its own time limit and the key in the header', json.url);
  assert(gc.responseMimeType === 'application/json' && gc.responseSchema.type === 'OBJECT' && gc.responseSchema.properties.slots.properties.teamSize.type === 'INTEGER'
    && gc.responseSchema.properties.missing.items.type === 'STRING' && gc.temperature === 0,
    'structured output: JSON, the schema in Gemini\'s upper-case types (nested too), temperature 0', gc.responseSchema?.properties?.missing);
  assert(json.body.systemInstruction.parts[0].text === 'sys' && !json.body.tools, 'no tools are offered to the typed step');

  console.log(`\n📊 Gemini provider tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
