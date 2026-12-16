/**
 * KM 360's voice: farming terms are said in Telugu or Hindi, unclear words are marked instead of
 * guessed, and spoken questions get the "say that again" rule. Network, database and AI are stubbed.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:pronunciation
 */
process.env.GEMINI_API_KEY = 'AQ.test-gemini-key-not-real-123';
delete process.env.GROQ_API_KEY;

async function main() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const axiosCopies = [(await import('axios')).default, req('axios'), req('axios').default].filter(Boolean);
  const { forSpeech, spokenLanguageOf } = await import('../src/services/ai/voice/pronunciation.js');
  const { SpeechService } = await import('../src/services/ai/speech.service.js');
  const { prisma } = await import('../src/config/db.js');
  const { OrchestratorService } = await import('../src/services/ai/orchestrator.service.js');
  const { logger } = await import('../src/config/logger.js');
  (logger as any).warn = () => {};
  (logger as any).info = () => {};

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const said = (text: string, expected: string) => {
    const out = forSpeech(text);
    assert(out === expected, `said aloud: "${text}"`, out);
  };

  // ---- Telugu ----
  said('ఎకరాకు 50 kg DAP వేయండి.', 'ఎకరాకు 50 కిలోలు డీఏపీ వేయండి.');
  said('యూరియా 35kg/acre చల్లండి.', 'యూరియా 35 కిలోలు ఎకరాకు చల్లండి.');
  said('లీటరు నీటికి 2 ml/L కలిపి పిచికారీ చేయండి.', 'లీటరు నీటికి 2 మిల్లీలీటర్లు లీటరుకు కలిపి పిచికారీ చేయండి.');
  said('200 L నీటిలో 500 g కలపండి.', '200 లీటర్లు నీటిలో 500 గ్రాములు కలపండి.');
  said('ధర క్వింటాలుకు ₹7,500 ఉంది.', 'ధర క్వింటాలుకు 7500 రూపాయలు ఉంది.');
  said('రేపు వర్షం 70% అవకాశం, 32°C వేడి.', 'రేపు వర్షం 70 శాతం అవకాశం, 32 డిగ్రీలు వేడి.');
  said('మీ దగ్గర KVK లేదా AEO ని కలవండి.', 'మీ దగ్గర కేవీకే లేదా ఏఈఓ ని కలవండి.');
  said('PM-KISAN డబ్బులు వచ్చాయా?', 'పీఎం కిసాన్ డబ్బులు వచ్చాయా?');
  said('NPK 19:19:19 స్ప్రే చేయండి.', 'ఎన్‌పీకే 19:19:19 స్ప్రే చేయండి.');
  said('మీ 5 acres పొలానికి neem oil వాడండి.', 'మీ 5 ఎకరాలు పొలానికి వేప నూనె వాడండి.');
  said('పంట అమ్మడానికి 1,50,000 రూపాయలు.', 'పంట అమ్మడానికి 150000 రూపాయలు.');
  said('KM 360 మీకు సహాయం చేస్తుంది.', 'KM 360 మీకు సహాయం చేస్తుంది.');

  // ---- Hindi ----
  said('प्रति एकड़ 50 kg DAP डालें।', 'प्रति एकड़ 50 किलो डीएपी डालें।');
  said('भाव ₹2,300 प्रति क्विंटल है।', 'भाव 2300 रुपये प्रति क्विंटल है।');

  // ---- English and edge cases are left alone ----
  said('Apply 50 kg DAP per acre.', 'Apply 50 kg DAP per acre.');
  said('డాపర్ DAPTO ఇవి మార్చవద్దు', 'డాపర్ DAPTO ఇవి మార్చవద్దు');
  assert(spokenLanguageOf('నమస్కారం, 50 kg') === 'te' && spokenLanguageOf('नमस्ते') === 'hi' && spokenLanguageOf('Hello') === undefined,
    'the sentence language comes from its script');

  // ---- the voice gets the spoken form, the chat keeps the written one ----
  const posts: Array<{ url: string; body: any }> = [];
  for (const a of axiosCopies) {
    a.post = async (url: string, body: any) => {
      posts.push({ url, body });
      if (url.includes('/interactions')) return { data: { outputs: [{ type: 'audio', data: Buffer.from('RIFFxxxxWAVE').toString('base64'), mime_type: 'audio/wav' }] } };
      return { data: { candidates: [{ content: { parts: [{ text: '{"text":"నా [?] పంటకు యూరియా","language":"te"}' }] } }] } };
    };
    a.defaults.adapter = async () => { throw new Error('network blocked in test'); };
  }
  await SpeechService.speak('ఎకరాకు 50 kg DAP వేయండి.');
  const voiced = posts.find((p) => p.url.includes('/interactions'))?.body?.input?.[0]?.content?.[0]?.text;
  assert(voiced === 'ఎకరాకు 50 కిలోలు డీఏపీ వేయండి.', 'speak: the voice model is sent the spoken form', voiced);

  const heard = await SpeechService.transcribe(Buffer.alloc(200, 1).toString('base64'), 'audio/wav', 'te');
  const prompt = posts.find((p) => p.url.includes(':generateContent'))?.body?.contents?.[0]?.parts?.[1]?.text || '';
  assert(/\[\?\]/.test(prompt) && /never guess/i.test(prompt), 'transcribe: unclear words are marked [?], never guessed', prompt);
  assert(heard.text.includes('[?]') && heard.languageCode === 'te', 'transcribe: the [?] mark reaches the chat', heard);

  // ---- spoken questions get the "say that again" rule ----
  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });
  patch(prisma.farmer, 'findUnique', async () => null);
  patch(prisma.conversationSession, 'findUnique', async () => null);
  patch(prisma.chatMessage, 'create', async ({ data }: any) => ({ id: 'm1', ...data }));
  patch(prisma.knowledgeChunk, 'findMany', async () => []);
  const systems: string[] = [];
  (OrchestratorService as any).geminiProvider = {
    name: 'stub',
    isAvailable: () => true,
    generateResponse: async (_m: any, _t: any, system: string) => {
      systems.push(system);
      return { content: 'ఏ పంటకు అండి? ఒకసారి మళ్ళీ చెప్పండి.', tokensUsed: 10 };
    },
  };
  (OrchestratorService as any).groqProvider = { name: 'off', isAvailable: () => false };

  await OrchestratorService.processMessage({ farmerId: 'guest', message: 'నా [?] పంటకు యూరియా', languageCode: 'te', inputMode: 'voice' });
  assert(/speech recognition/.test(systems[0]) && /\[\?\]/.test(systems[0]) && /Never guess/.test(systems[0]),
    'a spoken question: the AI is told to ask again for an unclear crop, chemical, quantity or place');
  await OrchestratorService.processMessage({ farmerId: 'guest', message: 'పత్తికి యూరియా ఎంత?', languageCode: 'te', inputMode: 'text' });
  assert(!/speech recognition/.test(systems[1]), 'a typed question does not get the speech rule (no extra tokens)');
  assert(/not a person/.test(systems[1]), 'KM 360 never claims to be a person');

  console.log(`\n📊 Voice engine tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
