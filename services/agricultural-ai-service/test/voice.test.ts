/**
 * KM 360 language detection, spoken-text cleanup, the Groq backup provider and the voice service.
 * axios and fetch are stubbed; no key or network is used.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:voice
 */
process.env.GEMINI_API_KEY = 'AQ.test-gemini-key-not-real-123';
process.env.GROQ_API_KEY = 'gsk_test_groq_key_not_real_1234';
delete process.env.GEMINI_MODEL;
delete process.env.GEMINI_FALLBACK_MODEL;

async function main() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const axiosCopies = [(await import('axios')).default, req('axios'), req('axios').default].filter(Boolean);
  const { IntentService } = await import('../src/services/ai/intent.service.js');
  const { toSpokenText } = await import('../src/services/ai/spoken-text.js');
  const { GroqProvider, GROQ_CHAT_URL } = await import('../src/services/ai/providers/groq.provider.js');
  const { SpeechService, findAudio, pcmToWav, speakableText, MAX_SPEAK_CHARS, GROQ_STT_URL, retryAfterMs, MAX_REST_MS } = await import('../src/services/ai/speech.service.js');
  const { agentTools } = await import('../src/services/ai/tools/registry.js');
  const { logger } = await import('../src/config/logger.js');
  (logger as any).warn = () => {};
  (logger as any).error = () => {};

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  // ---- 1. language detection ----
  const lang = (t: string, app?: string) => IntentService.resolveReplyLanguage(t, app);
  const cases: Array<[string, string | undefined, string, boolean]> = [
    ['నా వరి పంటకు నీళ్ళు ఎప్పుడు పెట్టాలి?', 'en', 'te', true],
    ['ನನ್ನ ಟೊಮೇಟೊ ಗಿಡದ ಎಲೆಗಳು ಒಣಗುತ್ತಿವೆ', 'te', 'kn', true],
    ['मेरे गेहूं में कितना यूरिया डालना चाहिए?', 'en', 'hi', true],
    ['naa vari panta ki eppudu neellu pettali', 'en', 'te', true],
    ['nanna bele ge yaavaga gobbara haakabeku', 'en', 'kn', true],
    ['mere khet me kya dawai dalni hai', 'te', 'hi', true],
    ['There is a problem with chemical spray on my cotton', 'te', 'te', true], // KM 360 in Telugu answers in Telugu
    ['There is a problem with chemical spray on my cotton', 'en', 'en', true],
    ['Can you talk in Telugu?', 'te', 'te', true],
    ['ok', 'kn', 'kn', false],
    ['', 'hi', 'hi', false],
    ['500', undefined, 'en', false],
  ];
  for (const [text, app, want, sure] of cases) {
    const got = lang(text, app);
    assert(got.code === want && got.sure === sure, `language: "${text.slice(0, 30)}" (app ${app}) -> ${want}${sure ? '' : ' (app setting)'}`, got);
  }
  assert(IntentService.detectLanguage('problem') === 'en' && IntentService.detectLanguage('chemical') === 'en',
    'English words are not mistaken for Telugu "em" or Hindi "kal" inside them');

  // ---- 2. spoken text ----
  const md = '## Advice\n**Water** the field *today*.\n- Give 2 irrigations\n- Check the leaves\n1. Apply urea\n[link](http://x) 🌾';
  const plain = toSpokenText(md);
  assert(!/[*#\[\]🌾]|^- |^1\./m.test(plain), 'markdown, links, bullets and emojis are removed', plain);
  assert(/Give 2 irrigations\. Check the leaves\./.test(plain) && plain.includes('Apply urea.') && plain.includes('link'), 'bullet items become sentences', plain);
  assert(toSpokenText('నీళ్ళు పెట్టండి.') === 'నీళ్ళు పెట్టండి.', 'plain Telugu text is left as it is');
  const long = 'ఇది ఒక వాక్యం. '.repeat(200);
  const cut = speakableText(long);
  assert(cut.length <= MAX_SPEAK_CHARS && cut.endsWith('.'), 'long replies are cut at a sentence end for speech', cut.length);

  // ---- network stubs ----
  type Call = { url: string; body: any; config: any };
  const posts: Call[] = [];
  let respond: (c: Call) => any = () => ({});
  const fakePost = async (url: string, body: any, config: any) => {
    const c = { url, body, config };
    posts.push(c);
    const r = respond(c);
    if (r instanceof Error) throw r;
    return { data: r };
  };
  for (const a of axiosCopies) {
    a.post = fakePost;
    a.defaults.adapter = async () => { throw new Error('network blocked in test'); };
  }
  const fetches: Array<{ url: string; init: any }> = [];
  let fetchRespond: (init?: any) => any = () => ({ ok: true, json: async () => ({}) });
  (globalThis as any).fetch = async (url: string, init: any) => { fetches.push({ url, init }); return fetchRespond(init); };
  const httpError = (status: number) => Object.assign(new Error(`status ${status}`), { response: { status, data: { error: { message: 'x' } } } });

  // ---- 3. Groq provider ----
  respond = () => ({
    choices: [{ message: { content: 'Vari ki neeru pettandi.', tool_calls: [{ id: 't1', type: 'function', function: { name: 'ml_recommend_crop', arguments: '{"N":90}' } }] } }],
    usage: { total_tokens: 77 },
  });
  const groq = await new GroqProvider().generateResponse([{ role: 'user', content: 'hi' }], agentTools, 'SYSTEM', { timeoutMs: 3000 });
  const g = posts.at(-1)!;
  assert(g.url === GROQ_CHAT_URL && g.config.headers.Authorization === `Bearer ${process.env.GROQ_API_KEY}` && !g.url.includes('gsk_'), 'Groq: key in the Authorization header, not the URL');
  assert(g.body.messages[0].role === 'system' && g.body.messages[0].content === 'SYSTEM' && g.body.model === 'openai/gpt-oss-120b', 'Groq: system prompt and model are sent', g.body.messages[0]);
  assert(g.body.tools.some((t: any) => t.type === 'function' && t.function.name === 'ml_recommend_crop' && t.function.parameters.type === 'object'), 'Groq: tools sent in OpenAI function format');
  assert(g.config.timeout === 3000, 'Groq: respects the time left in the turn', g.config.timeout);
  assert(groq.content === 'Vari ki neeru pettandi.' && groq.toolCalls?.[0].name === 'ml_recommend_crop' && groq.toolCalls[0].arguments.N === 90 && groq.tokensUsed === 77,
    'Groq: reply, tool calls (JSON arguments parsed) and token use are returned', groq);

  // ---- 4. transcription ----
  posts.length = 0;
  respond = () => ({ candidates: [{ content: { parts: [{ text: '{"text":"నా వరి పంటకు నీళ్ళు ఎప్పుడు పెట్టాలి","language":"te"}' }] } }] });
  const t1 = await SpeechService.transcribe('UklGRgAAAAA='.repeat(20), 'audio/wav', 'en');
  assert(t1.text.startsWith('నా వరి') && t1.languageCode === 'te' && t1.provider === 'gemini', 'transcribe: Telugu speech comes back as Telugu text, language te', t1);
  const tb = posts[0].body;
  assert(tb.contents[0].parts[0].inlineData.mimeType === 'audio/wav' && /own script/.test(tb.contents[0].parts[1].text), 'transcribe: audio is sent inline with a keep-the-language instruction');
  assert(posts[0].url.endsWith('/models/gemini-3.8-flash:generateContent') && !posts[0].url.includes('AQ.'), 'transcribe: main Gemini model, key not in the URL');

  posts.length = 0;
  fetches.length = 0;
  respond = (c) => (c.url.includes('gemini-3.8-flash:') ? httpError(429) : { candidates: [{ content: { parts: [{ text: '{"text":"నిమ్మ టొమాటో","language":"te"}' }] } }] });
  fetchRespond = () => ({ ok: true, json: async () => ({ text: 'ನಿಮ್ಮ ಟೊಮೇಟೊ ಗಿಡಗಳಿಗೆ ನೀರು ಹಾಕಿ', language: 'kannada' }) });
  const t2 = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/m4a');
  assert(t2.provider === 'groq' && t2.languageCode === 'kn' && posts.length === 1 && !posts.some((p) => p.url.includes('lite')),
    'transcribe: busy main model -> Groq Whisper before the lighter Gemini model (which wrote Kannada in Telugu script)', { t2, urls: posts.map((p) => p.url) });

  posts.length = 0;
  respond = (c) => (c.url.includes('gemini-3.8-flash:') ? httpError(503) : { candidates: [{ content: { parts: [{ text: '{"text":"ನಮಸ್ಕಾರ","language":"kn"}' }] } }] });
  fetchRespond = () => ({ ok: false, status: 503, json: async () => ({}) });
  const t2b = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/m4a');
  assert(posts.length === 2 && posts[1].url.includes('gemini-3.5-flash-lite') && t2b.languageCode === 'kn', 'transcribe: main model and Groq both busy -> the lighter Gemini model is the last resort', posts.map((p) => p.url));

  posts.length = 0;
  respond = () => httpError(503);
  fetchRespond = () => ({ ok: true, json: async () => ({ text: 'मेरे गेहूं में पानी कब दूं', language: 'hindi' }) });
  const t3 = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/m4a', 'te');
  const f = fetches.at(-1)!;
  assert(t3.provider === 'groq' && t3.languageCode === 'hi' && t3.text.startsWith('मेरे'), 'transcribe: Gemini busy -> Groq Whisper, Hindi detected', t3);
  assert(f.url === GROQ_STT_URL && f.init.headers.Authorization.startsWith('Bearer ') && (f.init.body as FormData).get('model') === 'whisper-large-v3', 'transcribe: Groq gets the audio as a form with the Whisper model');

  // Whisper guessed a language KM 360 does not speak (live: a short Kannada clip came back as Punjabi).
  const whisper = (text: string, language: string, avg_logprob?: number) =>
    ({ ok: true, json: async () => ({ text, language, segments: avg_logprob === undefined ? [] : [{ avg_logprob }, { avg_logprob }] }) });
  const asked = (init: any) => (init.body as FormData).get('language');
  fetches.length = 0;
  fetchRespond = (init) => ({
    null: whisper('ਨੀਮਾ ਟੋਮੇਟੋ ਗੀਡਗਲੁ', 'punjabi', -0.2),
    te: whisper('నిమ్మ టొమేటో గిడగళిగె', 'telugu', -0.9),
    kn: whisper('ನಿಮ್ಮ ಟೊಮೇಟೊ ಗಿಡಗಳಿಗೆ ನೀರು ಹಾಕಿ', 'kannada', -0.3),
    hi: whisper('nimma tomato gidagalige', 'hindi', -0.1), // surest, but not in Hindi script: not used
  } as any)[String(asked(init))];
  const t4 = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/wav', 'en');
  assert(t4.provider === 'groq' && t4.languageCode === 'kn' && t4.text.startsWith('ನಿಮ್ಮ'),
    'transcribe: Whisper guessed Punjabi -> asked again in te/kn/hi, the surest answer in its own script wins (Kannada)', t4);
  assert(fetches.length === 4 && asked(fetches[0].init) === null && ['te', 'kn', 'hi'].every((l) => fetches.slice(1).some((f) => asked(f.init) === l)),
    'transcribe: one free guess, then one call per language (not English)', fetches.map((f) => asked(f.init)));

  fetches.length = 0;
  fetchRespond = (init) => ({ ok: true, json: async () => ({ text: 'ನಮಸ್ಕಾರ', language: asked(init) ? 'kannada' : 'punjabi', segments: [] }) });
  respond = (c) => (c.url.includes('gemini-3.8-flash:') ? httpError(429) : { candidates: [{ content: { parts: [{ text: '{"text":"ನಮಸ್ಕಾರ ಅಣ್ಣ","language":"kn"}' }] } }] });
  posts.length = 0;
  const t5 = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/wav', 'en');
  assert(t5.provider === 'gemini' && t5.text === 'ನಮಸ್ಕಾರ ಅಣ್ಣ' && posts.some((p) => p.url.includes('gemini-3.5-flash-lite')),
    'transcribe: Whisper cannot say how sure it is -> no guessing, the lighter Gemini model listens instead', { t5, urls: posts.map((p) => p.url) });

  fetchRespond = () => ({ ok: true, json: async () => ({ text: 'Water the paddy early', language: 'english', segments: [{ avg_logprob: -0.2 }] }) });
  fetches.length = 0;
  respond = () => httpError(503);
  const t6 = await SpeechService.transcribe('AAAA'.repeat(40), 'audio/wav', 'te');
  assert(t6.languageCode === 'en' && fetches.length === 1, 'transcribe: Whisper heard one of our languages -> one call only', { t6, calls: fetches.length });

  fetchRespond = () => ({ ok: false, status: 503, json: async () => ({}) });
  let threw: any;
  try { await SpeechService.transcribe('AAAA'.repeat(40), 'audio/m4a'); } catch (e) { threw = e; }
  assert(threw?.statusCode === 503, 'transcribe: when nothing can listen, a 503 is returned (the app lets the farmer type)', threw?.message);

  // ---- 5. speech ----
  const pcm = Buffer.alloc(4800, 1);
  posts.length = 0;
  respond = () => ({ steps: [{ content: [{ type: 'text', text: 'ok' }, { type: 'audio', data: pcmToWav(pcm).toString('base64'), mime_type: 'audio/wav' }] }] });
  const s1 = await SpeechService.speak('**నమస్కారం!** పంటకు నీళ్ళు పెట్టండి.');
  const sb = posts[0].body;
  assert(posts[0].url.endsWith('/v1beta/interactions') && sb.model === 'gemini-3.8-flash-tts' && sb.response_format.type === 'audio', 'speak: Gemini TTS model through the Interactions API', posts[0].url);
  assert(sb.input[0].content[0].text === 'నమస్కారం! పంటకు నీళ్ళు పెట్టండి.' && /warm/.test(sb.input[0].content[0].annotations[0].style), 'speak: markdown removed, warm speaking style requested', sb.input[0].content[0]);
  assert(sb.generation_config.speech_config[0].voice === 'Sulafat' && posts[0].config.headers['x-goog-api-key'] === process.env.GEMINI_API_KEY, 'speak: chosen voice, key in the header');
  assert(Buffer.from(s1.audioBase64, 'base64').subarray(0, 4).toString() === 'RIFF' && s1.mimeType === 'audio/wav', 'speak: returns a WAV file');

  posts.length = 0;
  respond = (c) => (c.body.model === 'gemini-3.8-flash-tts' ? httpError(503) : { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] });
  const s2 = await SpeechService.speak('Hello farmer.');
  const wav = Buffer.from(s2.audioBase64, 'base64');
  assert(posts.length === 2 && posts[1].body.model === 'gemini-3.8-flash-lite-tts', 'speak: busy voice model -> lighter voice model');
  assert(wav.subarray(0, 4).toString() === 'RIFF' && wav.readUInt32LE(24) === 24000 && wav.length === pcm.length + 44, 'speak: raw PCM is wrapped into a 24 kHz WAV', wav.length);
  assert(findAudio({ a: { b: [{ inline_data: { mime_type: 'audio/wav', data: 'QQ==' } }] } })?.data === 'QQ==', 'audio is found in either response shape');

  // The same text again (the greeting, a fixed question) comes from memory: no second paid call.
  posts.length = 0;
  respond = () => ({ steps: [{ content: [{ type: 'audio', data: pcmToWav(pcm).toString('base64'), mime_type: 'audio/wav' }] }] });
  const first = await SpeechService.speak('Namaste, I am KM 360.');
  const again = await SpeechService.speak('Namaste, I am KM 360.');
  assert(posts.length === 1 && again.audioBase64 === first.audioBase64, 'speak: a text voiced before is not paid for again', posts.length);

  respond = () => httpError(401);
  posts.length = 0;
  let speakErr: any;
  try { await SpeechService.speak('Hello.'); } catch (e) { speakErr = e; }
  assert(speakErr?.statusCode === 503 && posts.length === 1, 'speak: a bad key is not retried; 503 lets the app use the phone voice', posts.length);
  posts.length = 0;
  respond = () => ({ steps: [{ content: [{ type: 'audio', data: pcmToWav(pcm).toString('base64'), mime_type: 'audio/wav' }] }] });
  await SpeechService.speak('Hello.');
  assert(posts.length === 1, 'speak: a failure is not remembered; the next try asks the voice again', posts.length);

  // Daily limit reached: both voice models are left alone, so the app's phone voice starts at once.
  const limit = (model: string) => Object.assign(new Error('status 429'), { response: { status: 429, data: { error: { message: `Rate limit exceeded for model ${model} (limit: 10 requests per day on Free Tier). Please retry in 14h35m57s or upgrade your tier.` } } } });
  posts.length = 0;
  respond = (c) => { throw limit(c.body.model); };
  let limitErr: any;
  try { await SpeechService.speak('Water the paddy today.'); } catch (e) { limitErr = e; }
  assert(limitErr?.statusCode === 503 && posts.length === 2, 'speak: both voice models at their limit -> 503', posts.length);
  posts.length = 0;
  let restErr: any;
  try { await SpeechService.speak('Spray in the evening.'); } catch (e) { restErr = e; }
  assert(restErr?.statusCode === 503 && posts.length === 0, 'speak: models at their limit are not asked again for the next sentence', posts.length);
  assert(retryAfterMs(limit('x')) === MAX_REST_MS && retryAfterMs({ response: { data: { error: { details: [{ retryDelay: '52s' }] } } } }) === 52000 && retryAfterMs({}) === 60000,
    'speak: the wait Gemini asks for is used, capped at 10 minutes');

  console.log(`\n📊 Voice and language tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
