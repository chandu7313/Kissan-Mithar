/**
 * Orchestrator behaviour: conversation history, the tool-result second pass, and honest replies when
 * a tool has nothing to give. Prisma and the LLM are stubbed; no network or database is used.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:orchestrator
 */
process.env.GEMINI_API_KEY = '';
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:1';

async function main() {
  const { prisma } = await import('../src/config/db.js');
  const { OrchestratorService } = await import('../src/services/ai/orchestrator.service.js');
  const { counterGet } = await import('../src/config/redis.js');
  const { dayKey } = await import('../src/services/ai/limits.service.js');

  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });

  // ---- in-memory conversation store ----
  const sessions = new Map<string, any>();
  const messages: any[] = [];
  let findManyArgs: any = null;
  patch(prisma.farmer, 'findUnique', async () => null);
  patch(prisma.conversationSession, 'findUnique', async ({ where }: any) => sessions.get(where.id) ?? null);
  patch(prisma.conversationSession, 'create', async ({ data }: any) => {
    const row = { id: `s${sessions.size + 1}`, ...data };
    sessions.set(row.id, row);
    return row;
  });
  patch(prisma.chatMessage, 'create', async ({ data }: any) => {
    const row = { id: `m${messages.length + 1}`, createdAt: new Date(messages.length), ...data };
    messages.push(row);
    return row;
  });
  patch(prisma.chatMessage, 'findMany', async (args: any) => {
    findManyArgs = args;
    const all = messages.filter((m) => m.sessionId === args.where.sessionId);
    const ordered = [...all].sort((a, b) => (args.orderBy?.createdAt === 'desc' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
    return ordered.slice(0, args.take ?? ordered.length).map((m) => ({ sender: m.sender, text: m.text }));
  });

  // ---- stub LLM that records every call ----
  const calls: Array<{ messages: any[]; tools: any; system?: string }> = [];
  let script: Array<{ content: string; toolCalls?: any[]; tokensUsed?: number } | Error> = [];
  const stubLlm = {
    isAvailable: () => true,
    generateResponse: async (msgs: any[], tools: any, system?: string) => {
      calls.push({ messages: JSON.parse(JSON.stringify(msgs)), tools, system });
      const next = script.shift();
      if (!next) throw new Error('script exhausted');
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const original = (OrchestratorService as any).geminiProvider;
  const useLlm = (on: boolean) => ((OrchestratorService as any).geminiProvider = on ? stubLlm : original);

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const chat = (message: string, sessionId?: string, farmerId = 'farmer-1') =>
    OrchestratorService.processMessage({ farmerId, sessionId, message, languageCode: 'en', channel: 'APP' } as any);
  const day = dayKey();
  const run = Date.now().toString(36);

  // ---- 1. history ----
  useLlm(true);
  script = [{ content: 'Paddy needs water.', tokensUsed: 100 }];
  const t1 = await chat('How much water for paddy?', undefined, `h-${run}`);
  assert(calls.at(-1)!.messages.length === 1, 'first turn of a new conversation sends only the current message', calls.at(-1)!.messages);
  assert(/You are KM 360/.test(calls.at(-1)!.system || ''), 'the model is told the assistant\'s name is KM 360', calls.at(-1)!.system?.slice(0, 80));

  script = [{ content: 'About 5 cm standing water.', tokensUsed: 120 }];
  const t2 = await chat('And at flowering?', t1.sessionId, `h-${run}`);
  const m2 = calls.at(-1)!.messages;
  assert(m2.length === 3 && m2[0].role === 'user' && m2[1].role === 'assistant' && m2[2].role === 'user', 'second turn sends earlier user/assistant turns plus the new message, alternating', m2);
  assert(m2[0].content === 'How much water for paddy?' && m2[1].content === 'Paddy needs water.' && m2[2].content === 'And at flowering?', 'history is in order and the current message is not duplicated', m2);
  assert(findManyArgs?.take === OrchestratorService.HISTORY_MESSAGES, 'history query is capped', findManyArgs);

  // alternation repair: two user messages in a row (an earlier turn never got an answer)
  const stuck = `stuck-${run}`;
  sessions.set('sx', { id: 'sx', farmerId: stuck });
  let t = 0;
  for (const [sender, text] of [['ASSISTANT', 'stale greeting'], ['USER', 'first q'], ['USER', 'second q'], ['ASSISTANT', 'ans']] as const) {
    messages.push({ id: `x${t}`, sessionId: 'sx', sender, text, createdAt: new Date(1000 + t++) });
  }
  script = [{ content: 'ok' }];
  await chat('third q', 'sx', stuck);
  const mx = calls.at(-1)!.messages;
  assert(mx[0].role === 'user' && mx.every((m, i) => i === 0 || m.role !== mx[i - 1].role), 'leading assistant turn dropped and consecutive turns merged so roles strictly alternate', mx);

  // long messages are truncated
  sessions.set('sl', { id: 'sl', farmerId: stuck });
  messages.push({ id: 'l1', sessionId: 'sl', sender: 'USER', text: 'x'.repeat(5000), createdAt: new Date(5000) });
  messages.push({ id: 'l2', sessionId: 'sl', sender: 'ASSISTANT', text: 'y'.repeat(5000), createdAt: new Date(5001) });
  script = [{ content: 'ok' }];
  await chat('next', 'sl', stuck);
  assert(calls.at(-1)!.messages.slice(0, 2).every((m) => m.content.length <= OrchestratorService.HISTORY_CHARS), 'each history message is truncated to bound token cost');

  // guests have no history
  script = [{ content: 'hi' }];
  await chat('hello', undefined, 'guest');
  assert(calls.at(-1)!.messages.length === 1, 'guest turn sends no history');

  // ---- 2. tool-result second pass ----
  const farmer = `tool-${run}`;
  script = [
    { content: '', toolCalls: [{ name: 'ml_predict_yield', arguments: { crop: 'Paddy', land_acres: 3 } }], tokensUsed: 200 },
    { content: 'To estimate your yield I need your district, irrigation type, soil type, rainfall and fertilizer used.', tokensUsed: 300 },
  ];
  const before = await counterGet(`ai:tokens:${day}:f:${farmer}`);
  const r = await chat('What yield can I expect?', undefined, farmer);
  assert(calls.length >= 2 && calls.at(-1)!.tools === undefined, 'a second model call is made without tools after a tool ran');
  const secondUser = calls.at(-1)!.messages.at(-1).content as string;
  assert(/ml_predict_yield \[needs_input\]/.test(secondUser) && /district/.test(secondUser), 'the tool result (including what is missing) is given to the model', secondUser);
  assert(/Do not call tools/.test(secondUser), 'second pass tells the model not to call tools');
  assert(r.reply.startsWith('To estimate your yield'), 'the reply comes from the second pass, so the farmer is told what is missing', r.reply);
  assert((await counterGet(`ai:tokens:${day}:f:${farmer}`)) - before === 500, 'tokens from BOTH model calls are billed (200 + 300)');
  assert(r.uiCards.length === 0 && r.toolCallsExecuted[0] === 'ml_predict_yield', 'no card is shown when the tool needed more input');

  // no tool => no second call
  script = [{ content: 'Just advice.' }];
  const n = calls.length;
  await chat('Tell me about crop rotation', undefined, farmer);
  assert(calls.length === n + 1, 'a turn with no tool call uses a single model call');

  // second pass failure falls back to the tool's plain message
  script = [
    { content: '', toolCalls: [{ name: 'ml_predict_yield', arguments: { crop: 'Paddy' } }] },
    new Error('LLM down'),
  ];
  const f = await chat('yield?', undefined, farmer);
  assert(/I need a few details first/.test(f.reply), 'if the second pass fails the farmer still gets the tool\'s plain message', f.reply);

  // a throwing tool does not break the turn
  const realTool = (await import('../src/services/ai/tools/registry.js')).agentTools.find((x) => x.name === 'get_mandi_prices')!;
  const realExec = realTool.execute;
  realTool.execute = async () => { throw new Error('boom'); };
  script = [
    { content: '', toolCalls: [{ name: 'get_mandi_prices', arguments: { commodity: 'Cotton' } }] },
    { content: 'Prices are unavailable right now.' },
  ];
  const boom = await chat('cotton price?', undefined, farmer);
  realTool.execute = realExec;
  assert(boom.reply === 'Prices are unavailable right now.' && /unavailable/.test(calls.at(-1)!.messages.at(-1).content), 'a tool that throws is reported to the model as unavailable instead of failing the request');

  // ---- 3. intent auto-run and the mock (offline) path ----
  useLlm(false);
  const mock = await chat('what is the mandi price today', undefined, farmer);
  assert(/which crop/.test(mock.reply) && mock.uiCards.length === 0, 'offline path: with no crop known it asks which crop instead of showing placeholder prices', mock.reply);

  const mockNoData = await chat('cotton mandi price', undefined, farmer);
  assert(/do not have current mandi prices for cotton/i.test(mockNoData.reply) && mockNoData.uiCards.length === 0, 'offline path: a crop with no price data gets an honest "no data" message, not a placeholder reply', mockNoData.reply);

  const mockLabour = await chat('I need labour', undefined, farmer);
  assert(/details first/.test(mockLabour.reply) && !/Connecting/.test(mockLabour.reply), 'offline path: labour asks for task and head-count instead of "Connecting with coordinators…"', mockLabour.reply);

  const yellow = await chat('my leaves are yellow', undefined, farmer);
  assert(!/urea|blitox|కిలోల|గ్రాములు/i.test(yellow.reply) && /agriculture officer|AEO/i.test(yellow.reply), 'offline path gives no diagnosis or dose for yellow leaves', yellow.reply);

  // ---- 4. intent: crop names match whole words only ----
  const { IntentService } = await import('../src/services/ai/intent.service.js');
  assert(IntentService.classifyIntent('what is the price today').extractedEntities.crop === undefined, '"price" is not read as the crop "rice"');
  assert(IntentService.classifyIntent('rice price today').extractedEntities.crop === 'rice', 'a real mention of rice is still detected');
  assert(IntentService.classifyIntent('Cotton rate in Gadwal').extractedEntities.crop === 'cotton', 'a capitalised crop name is still detected');

  // ---- language, Groq backup, spoken text ----
  const groqCalls: any[] = [];
  let groqScript: any[] = [];
  const groqStub = {
    name: 'Groq', isAvailable: () => true,
    generateResponse: async (msgs: any[], tools: any, system?: string) => {
      groqCalls.push({ msgs, tools, system });
      const next = groqScript.shift();
      if (!next) throw new Error('groq script exhausted');
      return next;
    },
  };
  const originalGroq = (OrchestratorService as any).groqProvider;
  (OrchestratorService as any).groqProvider = groqStub;
  useLlm(true);
  const chatIn = (message: string, languageCode: string) =>
    OrchestratorService.processMessage({ farmerId: 'guest', message, languageCode, channel: 'APP' } as any);

  script = [new Error('503 busy')];
  groqScript = [{ content: 'పత్తి ఆకులు పసుపు రంగులోకి మారితే నత్రజని లోపం కావచ్చు.' }];
  const te = await chatIn('నా పత్తి ఆకులు పసుపు రంగులోకి మారుతున్నాయి', 'en');
  assert(te.languageCode === 'te', 'a Telugu question is answered in Telugu even when the app is set to English', te.languageCode);
  assert(groqCalls.length === 1 && /Reply only in Telugu/.test(groqCalls[0].system), 'when Gemini is busy, Groq answers with the same Telugu instruction', groqCalls[0]?.system?.slice(0, 60));
  assert(te.reply.startsWith('పత్తి'), 'the Groq answer is the reply', te.reply);

  script = [{ content: '**ನಮಸ್ಕಾರ!** ನಿಮ್ಮ ಟೊಮೇಟೊ:\n- ನೀರು ಕೊಡಿ\n- ಫೋಟೋ ಕಳುಹಿಸಿ' }];
  const kn = await chatIn('ನನ್ನ ಟೊಮೇಟೊ ಗಿಡದ ಎಲೆಗಳು ಒಣಗುತ್ತಿವೆ', 'te');
  assert(kn.languageCode === 'kn' && /Reply only in Kannada/.test(calls.at(-1)!.system || ''), 'a Kannada question gets a Kannada reply (never Telugu)', kn.languageCode);
  assert(!/[*#]|^- /m.test(kn.reply) && kn.reply.includes('ನೀರು ಕೊಡಿ.'), 'markdown and bullets are turned into plain spoken sentences', kn.reply);

  script = [{ content: 'Haan ji.' }];
  const hiRoman = await chatIn('mere gehu me kitna khad dalna hai', 'en');
  assert(hiRoman.languageCode === 'hi' && /Devanagari/.test(calls.at(-1)!.system || ''), 'Hindi typed in English letters gets a Hindi (Devanagari) reply', hiRoman.languageCode);

  script = [{ content: 'Sure.' }];
  const ok = await chatIn('ok', 'kn');
  assert(ok.languageCode === 'kn', 'a message with no language clue follows the app setting', ok.languageCode);

  script = [new Error('busy')];
  groqScript = [new Error('busy') as any];
  (groqStub as any).generateResponse = async () => { throw new Error('busy'); };
  const offlineKn = await chatIn('ನಮಸ್ಕಾರ', 'en');
  assert(/[\u0C80-\u0CFF]/.test(offlineKn.reply) && !/[\u0C00-\u0C7F]/.test(offlineKn.reply), 'when every AI is busy, the offline reply is in Kannada, not Telugu', offlineKn.reply);
  (OrchestratorService as any).groqProvider = originalGroq;
  useLlm(false);

  // ---- One front door: a service request comes back as a card to confirm, never as "booked" ----
  useLlm(true);
  (OrchestratorService as any).groqProvider = { name: 'groq', isAvailable: () => false };
  script = [
    { content: '', toolCalls: [{ name: 'book_labour', arguments: { taskType: 'WEEDING', labourersRequired: 5, startDate: 'tomorrow' } }] },
    { content: 'I have filled in a request for 5 workers for weeding from tomorrow. Please check the card and say yes to send it.' },
  ];
  const booking = await chat('I need 5 workers for weeding from tomorrow');
  assert(booking.actions.length === 1 && booking.actions[0].kind === 'submit' && booking.actions[0].path === '/labour-requests',
    'a labour request comes back as one card for the farmer to confirm', booking.actions);
  assert(/Today in India is/.test(calls.at(-2)?.system || '') && /only sent when the farmer confirms/.test(calls.at(-2)?.system || ''),
    'KM 360 knows today\'s date and that requests need the farmer\'s yes');
  script = [{ content: 'Hello! How can I help?' }];
  const plain = await chat('hello');
  assert(Array.isArray(plain.actions) && plain.actions.length === 0, 'a normal answer has no cards');
  (OrchestratorService as any).groqProvider = originalGroq;

  // ---- Never claim a request card that was not made ----
  const { claimsRequestCard, NO_CARD_MADE } = await import('../src/services/ai/orchestrator.service.js');
  assert(claimsRequestCard('मैंने कल सुबह कॉल की तैयारी कर दी है। कृपया स्क्रीन पर दिख रहे कार्ड को देखकर पुष्टि कर दीजिए।'), 'a Hindi "check the card and confirm" is a card claim');
  assert(claimsRequestCard('కార్డు చూసి సరే అని చెప్పండి') && claimsRequestCard('ಕಾರ್ಡ್ ನೋಡಿ ಖಚಿತಪಡಿಸಿ ಒತ್ತಿ') && claimsRequestCard("I've booked a tractor for you"),
    'Telugu, Kannada and "I\'ve booked" claims are caught');
  assert(!claimsRequestCard('You can get a Soil Health Card free from your agriculture office. Tap the weather tile for rain.') && !claimsRequestCard('Kisan Credit Card gives you a crop loan; tap Open to apply.')
    && !claimsRequestCard('మృత్తికా పరీక్ష కోసం ఆరోగ్య కార్డు తీసుకోండి, నొక్కండి') && !claimsRequestCard('किसान क्रेडिट कार्ड के लिए बैंक जाइए, फ़ॉर्म पर हाँ बोलिए'),
    'talking about a Soil Health Card or Kisan Credit Card is not a claim');

  const claimGroqCalls: any[] = [];
  let claimGroqScript: any[] = [];
  (OrchestratorService as any).groqProvider = {
    name: 'Groq', isAvailable: () => true,
    generateResponse: async (msgs: any[], tools: any, system?: string) => {
      claimGroqCalls.push({ msgs, tools, system });
      const next = claimGroqScript.shift();
      if (!next) throw new Error('groq busy');
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const ask = (message: string, languageCode = 'en') =>
    OrchestratorService.processMessage({ farmerId: 'guest', message, languageCode, channel: 'APP' } as any);

  script = [{ content: 'मैंने कल सुबह विशेषज्ञ से कॉल की तैयारी कर दी है। कृपया कार्ड देखकर पुष्टि कर दीजिए।' }];
  claimGroqScript = [
    { content: '', toolCalls: [{ name: 'book_expert_call', arguments: { topic: 'गेहूं की पत्तियां पीली', date: 'tomorrow', time: 'morning' } }] },
    { content: 'कल सुबह विशेषज्ञ से फ़ोन पर बात का अनुरोध भर दिया है। कार्ड देखकर हाँ बोलिए।' },
  ];
  const claimed = await ask('मुझे कल सुबह विशेषज्ञ से बात करनी है, गेहूं की पत्तियां पीली हो रही हैं');
  assert(claimed.actions.length === 1 && claimed.actions[0].path === '/consultations',
    'when Gemini claims a card without making one, Groq is asked and makes the real card', claimed.actions);
  assert(claimed.reply.includes('हाँ बोलिए'), 'the reply that goes out belongs to the real card', claimed.reply);

  script = [{ content: 'मैंने कॉल तय कर दी है, कृपया कार्ड पर पुष्टि करें।' }];
  claimGroqScript = [{ content: 'कार्ड देखकर हाँ बोलिए।' }];
  const noCard = await ask('मुझे कल सुबह विशेषज्ञ से बात करनी है');
  assert(noCard.actions.length === 0 && noCard.reply === NO_CARD_MADE.hi,
    'when every AI claims a card it did not make, the farmer is told honestly to say it again', noCard.reply);

  script = [{ content: 'You can get a Soil Health Card free from your agriculture office. Tap the weather tile to see rain.' }];
  const soil = await ask('how do I get a soil health card?');
  assert(/Soil Health Card free/.test(soil.reply), 'a normal answer about a Soil Health Card is left alone', soil.reply);

  script = [
    { content: '', toolCalls: [{ name: 'book_labour', arguments: { taskType: 'WEEDING', labourersRequired: 4 } }] },
    { content: 'From which day do you need them? Then I will fill in the card for you to confirm.' },
  ];
  const askDay = await ask('I need 4 workers for weeding');
  assert(/From which day/.test(askDay.reply) && askDay.actions.length === 0,
    'asking for the missing day before making the card is honest and kept', askDay.reply);
  // ---- Replies written in the farmer's script, nothing else ----
  const { scriptProblem } = await import('../src/services/ai/orchestrator.service.js');
  assert(scriptProblem('నమస్తే అన్నయ్య, వరికి నీళ్ళు పెట్టండి.', 'te') === '' && scriptProblem('DAP ఎరువు ఎకరానికి 50 కిలోలు వేయండి, Wi-Fi ఉంటే వీడియో చూడండి.', 'te') === ''
    && scriptProblem('Water the paddy early in the morning.', 'en') === '' && scriptProblem('गेहूं में DAP डालें।', 'hi') === '',
    'a reply in its own script, with a few English words, is fine');
  assert(scriptProblem('నnamaste annaya. nelalo th ஈரam chusi neellu pettali. ippudu ഏ dase lo undi?', 'te') === 'letters from another script',
    'the live romanized-Telugu reply with Tamil and Malayalam letters is caught');
  assert(scriptProblem('Your paddy needs water ਪਾਣੀ', 'en') === 'letters from another script', 'Punjabi letters in an English reply are caught');
  assert(scriptProblem('వరికి ನೀರು పెట్టండి', 'te') === 'letters from another of our scripts', 'Kannada letters in a Telugu reply are caught');
  assert(scriptProblem('namaste annaya, vari pantaki neellu pettandi', 'te') === 'written in English letters', 'Telugu written in English letters is caught');

  script = [{ content: 'నnamaste annaya. vari pantaki th ஈரam chusi neellu pettali.' }];
  claimGroqScript = [{ content: 'నమస్తే అన్నా. వరి పంటకు నేల తేమ చూసి నీళ్ళు పెట్టండి.' }];
  const garbled = await ask('నమస్కారం, వరి సాగు గురించి చెప్పండి', 'te');
  assert(garbled.reply.startsWith('నమస్తే అన్నా') && !/[\u0B80-\u0BFF]/.test(garbled.reply),
    'a garbled first reply is not passed on: the next AI answers in Telugu script', garbled.reply);

  script = [
    { content: '', toolCalls: [{ name: 'open_app_section', arguments: { section: 'WEATHER' } }] },
    { content: 'vathavaranam chudataniki ஓபன் button nokkandi' },
  ];
  claimGroqScript = [{ content: 'వాతావరణం చూడటానికి కింద ఉన్న ఓపెన్ బటన్ నొక్కండి.' }];
  const composed = await ask('వాతావరణం విభాగం తెరవండి', 'te');
  assert(composed.reply.startsWith('వాతావరణం చూడటానికి') && composed.actions.length === 1,
    'a garbled reply after a tool is rewritten by the next AI, and the Open button stays', { reply: composed.reply, actions: composed.actions });

  script = [{ content: 'నమస్తే ஈரம் అన్నా, వరికి నీళ్ళు పెట్టండి.' }];
  claimGroqScript = [{ content: 'నమస్తే ஈரம் అన్నా, వరికి నీళ్ళు పెట్టండి.' }];
  const lastResort = await ask('నమస్కారం, వరి సాగు గురించి చెప్పండి', 'te');
  assert(!/[\u0B80-\u0BFF]/.test(lastResort.reply) && lastResort.reply.includes('వరికి నీళ్ళు పెట్టండి'),
    'when every AI mixes in letters no farmer here reads, those letters are removed', lastResort.reply);

  (OrchestratorService as any).groqProvider = originalGroq;

  console.log(`\n📊 Orchestrator tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
