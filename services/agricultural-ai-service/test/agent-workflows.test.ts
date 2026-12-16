/**
 * KM 360 as an agent, whole turns through the orchestrator: the typed step, the conversation state
 * across turns (logged in and guest), tools per intent, the tool runner, the claims check, and the
 * mandi and machinery results. The typed step, the AI, Prisma and the services are stubbed.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:agent-workflows
 */
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:1';

async function main() {
  const { prisma } = await import('../src/config/db.js');
  const { OrchestratorService } = await import('../src/services/ai/orchestrator.service.js');
  const { TurnUnderstandingSchema } = await import('../src/services/ai/agent/intents.js');
  const { NOTHING_BOOKED, NO_PROVIDER_LIST } = await import('../src/services/ai/agent/claims-check.js');
  const { agentTools } = await import('../src/services/ai/tools/registry.js');
  const { MarketplaceClient, FieldClient } = await import('../src/config/clients.js');
  const { logger } = await import('../src/config/logger.js');

  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });

  // ---- in-memory conversations ----
  const sessions = new Map<string, any>();
  const messages: any[] = [];
  patch(prisma.farmer, 'findUnique', async () => null);
  patch(prisma.knowledgeChunk, 'findMany', async () => []); // no verified documents: the built-in notes
  patch(prisma.conversationSession, 'findUnique', async ({ where }: any) => sessions.get(where.id) ?? null);
  patch(prisma.conversationSession, 'create', async ({ data }: any) => {
    const row = { id: `s${sessions.size + 1}`, metadata: null, ...data };
    sessions.set(row.id, row);
    return row;
  });
  patch(prisma.conversationSession, 'update', async ({ where, data }: any) => Object.assign(sessions.get(where.id), data));
  patch(prisma.chatMessage, 'create', async ({ data }: any) => {
    const row = { id: `m${messages.length + 1}`, createdAt: new Date(messages.length), ...data };
    messages.push(row);
    return row;
  });
  patch(prisma.chatMessage, 'findMany', async (args: any) =>
    messages.filter((m) => m.sessionId === args.where.sessionId)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, args.take)
      .map((m) => ({ sender: m.sender, text: m.text })));

  // ---- scripted typed step and AI ----
  let understandings: any[] = [];
  const understandInputs: any[] = [];
  (OrchestratorService as any).understander = {
    run: async (input: any) => {
      understandInputs.push(JSON.parse(JSON.stringify(input)));
      const next = understandings.shift();
      if (!next) throw new Error('understanding script exhausted');
      return { understanding: TurnUnderstandingSchema.parse(next), source: 'model', ms: 300, tokensUsed: 120 };
    },
  };
  const calls: Array<{ messages: any[]; tools: any; system?: string }> = [];
  let script: any[] = [];
  (OrchestratorService as any).geminiProvider = {
    name: 'Google Gemini',
    isAvailable: () => true,
    generateResponse: async (msgs: any[], tools: any, system?: string) => {
      calls.push({ messages: JSON.parse(JSON.stringify(msgs)), tools, system });
      const next = script.shift();
      if (!next) throw new Error('script exhausted');
      return next;
    },
  };
  (OrchestratorService as any).groqProvider = { name: 'Groq', isAvailable: () => false };

  const turns: any[] = [];
  const realInfo = logger.info.bind(logger);
  (logger as any).info = (obj: any, msg?: string) => {
    if (typeof msg === 'string' && msg.includes('Turn Completed')) turns.push(obj);
    return realInfo(obj, msg);
  };

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const chat = (message: string, o: { farmerId?: string; sessionId?: string; state?: any } = {}) =>
    OrchestratorService.processMessage({ farmerId: o.farmerId ?? 'farmer-1', sessionId: o.sessionId, message, languageCode: 'te', channel: 'APP', state: o.state } as any);
  const toolNames = (i = -1) => (calls.at(i)!.tools || []).map((t: any) => t.name);
  const lastPrompt = () => calls.at(-1)!.messages.at(-1).content as string;

  // ---- 1. The spec's cotton conversation, logged in: the crop is never asked again ----
  understandings = [
    { intent: 'CROP_ADVISORY', crop: 'Cotton', confidence: 0.9 },
    { intent: 'CROP_ADVISORY', crop: 'Cotton', stage: 'flowering', confidence: 0.9 },
    { intent: 'FERTILIZER_GUIDANCE', confidence: 0.92 },
  ];
  script = [
    { content: 'మీ పత్తి పంట ప్రస్తుతం ఏ దశలో ఉంది?' },
    { content: 'పూత దశలో నీటి ఎద్దడి లేకుండా చూడండి.' },
    { content: 'పూత దశలో యూరియా మరియు పొటాష్ వేస్తారు. మోతాదు కోసం మీ వ్యవసాయ అధికారిని అడగండి.' },
  ];
  const t1 = await chat('నా పత్తి పంట గురించి చెప్పు');
  assert(t1.detectedIntent === 'CROP_ADVISORY' && (t1.state as any)?.activeCrop === 'Cotton', 'turn 1: typed intent and the crop are kept', t1.state);
  await chat('ఇప్పుడు పూలు వస్తున్నాయి', { sessionId: t1.sessionId });
  assert(/crop: Cotton/.test(calls.at(-1)!.system!), 'turn 2: the reply model is told the crop without the farmer repeating it');
  assert(understandInputs.at(-1).state.activeCrop === 'Cotton', 'turn 2: the typed step sees the state');
  const t3 = await chat('ఇప్పుడు ఏ ఎరువు వేయాలి?', { sessionId: t1.sessionId });
  const sys3 = calls.at(-1)!.system!;
  assert(/crop: Cotton; stage: flowering/.test(sys3) && /do not ask for it again/.test(sys3), 'turn 3: crop and stage are in the prompt, with "do not ask again"', sys3.slice(0, 900));
  assert(/CICR Nagpur Soil Fertility/.test(sys3) && !/PJTSAU/.test(sys3), 'turn 3: the notes looked up are cotton\'s fertilizer schedule, not another crop\'s');
  assert(toolNames().includes('ml_recommend_fertilizer') && !toolNames().includes('book_labour') && toolNames().length < agentTools.length,
    'turn 3: only the fertilizer tools (and an expert call) are offered', toolNames());
  assert(sessions.get(t1.sessionId)?.metadata?.km360State?.stage === 'flowering' && t3.detectedIntent === 'FERTILIZER_GUIDANCE',
    'the state is saved with the farmer\'s own conversation');
  assert(turns.at(-1)?.understandSource === 'model' && turns.at(-1)?.understandMs === 300 && turns.at(-1)?.toolsOffered === toolNames().length,
    'the turn log shows the typed step and how many tools were offered', turns.at(-1));

  // ---- 2. The same as a guest: the app sends the state back; nothing is stored ----
  const before = sessions.size;
  understandings = [
    { intent: 'CROP_ADVISORY', crop: 'Cotton', stage: 'flowering', confidence: 0.9 },
    { intent: 'FERTILIZER_GUIDANCE', confidence: 0.92 },
    { intent: 'FERTILIZER_GUIDANCE', confidence: 0.92 },
  ];
  script = [{ content: 'సరే.' }, { content: 'సరే.' }, { content: 'సరే.' }];
  const g1 = await chat('నా పత్తి పూత దశలో ఉంది', { farmerId: 'guest' });
  await chat('ఇప్పుడు ఏ ఎరువు వేయాలి?', { farmerId: 'guest', state: g1.state });
  assert(/crop: Cotton; stage: flowering/.test(calls.at(-1)!.system!) && /CICR Nagpur Soil Fertility/.test(calls.at(-1)!.system!),
    'a guest\'s next turn uses the state their app sent back');
  assert(sessions.size === before, 'nothing is stored for a guest');
  await chat('ఇప్పుడు ఏ ఎరువు వేయాలి?', { farmerId: 'guest', state: { ...g1.state, updatedAt: '2026-01-01T00:00:00.000Z' } });
  assert(!/crop: Cotton/.test(calls.at(-1)!.system!), 'an old state sent by an app is ignored');
  understandings = [{ intent: 'FERTILIZER_GUIDANCE', confidence: 0.9 }];
  script = [{ content: 'సరే.' }];
  await chat('ఇప్పుడు ఏ ఎరువు వేయాలి?', { sessionId: t1.sessionId, farmerId: 'farmer-1', state: { activeCrop: 'Paddy', updatedAt: new Date().toISOString() } });
  assert(/crop: Cotton/.test(calls.at(-1)!.system!) && !/crop: Paddy/.test(calls.at(-1)!.system!), 'a logged-in farmer\'s saved state wins over one sent by the app');

  // ---- 3. Requests: login, checked values, no booking claims ----
  understandings = [{ intent: 'LABOUR_REQUEST', confidence: 0.9 }];
  script = [
    { content: '', toolCalls: [{ name: 'book_labour', arguments: { taskType: 'WEEDING', labourersRequired: 6, startDate: 'tomorrow' } }] },
    { content: 'అభ్యర్థన పంపాలంటే ముందు యాప్‌లో లాగిన్ అవ్వండి.' },
  ];
  let r = await chat('రేపు కలుపు తీయడానికి ఆరుగురు కూలీలు కావాలి', { farmerId: 'guest' });
  assert(r.actions.length === 0 && /book_labour \[denied\]/.test(lastPrompt()), 'a guest asking for labour gets no card; the AI is told to ask them to log in', lastPrompt());

  understandings = [{ intent: 'LABOUR_REQUEST', confidence: 0.9 }];
  script = [
    { content: '', toolCalls: [{ name: 'book_labour', arguments: { taskType: 'WEEDING', labourersRequired: 'చాలా మంది', startDate: 'tomorrow' } }] },
    { content: 'ఎంత మంది కూలీలు కావాలో చెప్పండి.' },
  ];
  r = await chat('రేపు కలుపు తీయడానికి కూలీలు కావాలి');
  assert(r.actions.length === 0 && /book_labour \[invalid\]/.test(lastPrompt()) && /labourersRequired/.test(lastPrompt()), 'a value the tool cannot use makes no card and is asked again');

  understandings = [{ intent: 'LABOUR_REQUEST', confidence: 0.9 }];
  script = [
    { content: '', toolCalls: [{ name: 'book_labour', arguments: { taskType: 'WEEDING', labourersRequired: 6, startDate: 'tomorrow' } }] },
    { content: 'రేపటికి ఆరుగురు కూలీలు బుక్ అయ్యారు.' },
    { content: 'మీ కూలీలు బుక్ అయ్యారు.' },
  ];
  r = await chat('రేపు కలుపు తీయడానికి ఆరుగురు కూలీలు కావాలి');
  assert(r.actions.length === 1 && r.actions[0].path === '/labour-requests', 'a logged-in farmer gets the labour card to confirm');
  assert(r.reply.includes(NOTHING_BOOKED.te) && !/బుక్ అయ్యారు/.test(r.reply) && turns.at(-1)?.claimsFix === 'cut',
    'a reply saying the workers are booked is rewritten once, then the claim is cut', r.reply);

  understandings = [{ intent: 'LABOUR_REQUEST', confidence: 0.9 }];
  script = [
    { content: 'మీ కూలీలు బుక్ అయ్యారు.' },
    { content: 'ఎన్ని రోజులు పని ఉంటుందో చెప్పండి.' },
  ];
  r = await chat('రేపు కలుపు తీయడానికి కూలీలు కావాలి');
  assert(r.reply === 'ఎన్ని రోజులు పని ఉంటుందో చెప్పండి.' && turns.at(-1)?.claimsFix === 'rewritten', 'a good rewrite is used as it is', r.reply);

  // ---- 4. Providers: counted only from a search that found them ----
  const realCheck = FieldClient.checkMachinery;
  understandings = [{ intent: 'MACHINERY_DISCOVERY', confidence: 0.9 }];
  script = [
    { content: 'మీ ఊరిలో రెండు నమోదైన ట్రాక్టర్ యజమానులు ఉన్నారు.' },
    { content: 'మీ ఊరిలో రెండు నమోదైన ట్రాక్టర్ యజమానులు ఉన్నారు.' },
  ];
  r = await chat('ట్రాక్టర్ కావాలి');
  assert(r.reply.includes(NO_PROVIDER_LIST.te) && !/రెండు నమోదైన/.test(r.reply), 'providers counted without any search are cut', r.reply);
  assert(toolNames(-2).includes('book_machinery') && !toolNames(-2).includes('get_mandi_prices'), 'a machinery question is offered the machinery tool');

  (FieldClient as any).checkMachinery = async () => ({ status: 'AVAILABLE', availableUnits: 2, hourlyRate: 900, rateUnit: 'per hour', operatorLocation: 'Aiza' });
  understandings = [{ intent: 'MACHINERY_DISCOVERY', confidence: 0.9 }];
  script = [
    { content: '', toolCalls: [{ name: 'book_machinery', arguments: { machineryType: 'Tractor' } }] },
    { content: 'ఐజాలో రెండు ట్రాక్టర్లు అందుబాటులో ఉన్నాయి, గంటకు 900 రూపాయలు.' },
  ];
  const callsBefore = calls.length;
  r = await chat('ట్రాక్టర్ కావాలి');
  assert(/రెండు ట్రాక్టర్లు/.test(r.reply) && calls.length - callsBefore === 2 && r.actions.length === 0,
    'after the registry found two, saying "two tractors" is fine (no rewrite), and no fake machinery screen is opened', r);
  (FieldClient as any).checkMachinery = realCheck;

  // ---- 5. Mandi: the typed step catches a Telugu price question, and old prices are flagged ----
  const realMandi = MarketplaceClient.getMandiPrices;
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  let mandiAsked: string | undefined;
  (MarketplaceClient as any).getMandiPrices = async (commodity: string) => {
    mandiAsked = commodity;
    return [{ market: 'Warangal', district: 'Warangal', modalPrice: 7200, minPrice: 6900, maxPrice: 7450, priceDate: ago(9) }];
  };
  understandings = [{ intent: 'MANDI_PRICE', crop: 'Cotton', confidence: 0.95 }];
  script = [{ content: 'చూస్తాను.' }, { content: 'వరంగల్‌లో 9 రోజుల క్రితం క్వింటాలుకు 7,200.' }];
  r = await chat('పత్తి ధర ఎంత?');
  assert(mandiAsked === 'Cotton', 'the typed step runs the mandi lookup for a Telugu question the word lists miss', mandiAsked);
  assert(/Warangal/.test(lastPrompt()) && /₹7,200/.test(lastPrompt()) && /9 days old/.test(lastPrompt()), 'the AI gets the rows with their date and is told they are old', lastPrompt());
  (MarketplaceClient as any).getMandiPrices = async () => [];
  understandings = [{ intent: 'MANDI_PRICE', crop: 'Cotton', confidence: 0.95 }];
  script = [{ content: 'చూస్తాను.' }, { content: 'ఇప్పుడు ధరలు అందుబాటులో లేవు.' }];
  r = await chat('పత్తి ధర ఎంత?');
  assert(/get_mandi_prices \[no_data\]/.test(lastPrompt()), 'no rows: the AI is told there is no data');
  (MarketplaceClient as any).getMandiPrices = realMandi;

  // ---- 6. The typed step fails: every tool stays available ----
  (OrchestratorService as any).understander = { run: async () => ({ understanding: TurnUnderstandingSchema.parse({ intent: 'UNKNOWN', confidence: 0 }), source: 'fallback', ms: 2500, tokensUsed: 0 }) };
  script = [{ content: 'సరే.' }];
  await chat('ఏదో అడగాలి');
  assert(toolNames().length === agentTools.length && turns.at(-1)?.understandSource === 'fallback', 'when the typed step fails, nothing is narrowed');

  (logger as any).info = realInfo;
  console.log(`\n📊 Agent workflow tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
