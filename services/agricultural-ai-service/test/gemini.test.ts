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

  console.log(`\n📊 Gemini provider tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
