/**
 * KM 360 chat → ML model routing, with no LLM (the offline path the mobile app uses when no Gemini key is set).
 * Part 1 checks the rule-based reader of farmer messages. Part 2 sends chat turns through the orchestrator
 * to the REAL KM_360 service (ML_SERVICE_URL, default http://127.0.0.1:8000) and checks the reply comes from
 * the model; it is skipped when that service is not running. Prisma is stubbed; no database is used.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:km360-chat
 */
import { readFileSync } from 'node:fs';

process.env.GEMINI_API_KEY = '';
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';
process.env.ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';

async function main() {
  const { detectMlIntent, extractFarmInputs, mergeFarmInputs } = await import('../src/services/ai/farm-inputs.js');
  const { prisma } = await import('../src/config/db.js');
  const { OrchestratorService } = await import('../src/services/ai/orchestrator.service.js');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  // ---- Part 1: reading the farmer's message ----
  assert(detectMlIntent('Which crop should I grow this kharif?') === 'ml_recommend_crop', 'crop question → crop model');
  assert(detectMlIntent('ఏ పంట వేయాలి?') === 'ml_recommend_crop', 'Telugu crop question → crop model');
  assert(detectMlIntent('There are insects on my cotton') === 'ml_predict_disease', 'pest question → disease model');
  assert(detectMlIntent('How much yield will I get from paddy?') === 'ml_predict_yield', 'yield question → yield model');
  assert(detectMlIntent('When should I water my chilli field?') === 'ml_recommend_irrigation', 'watering question → irrigation model');
  assert(detectMlIntent('Which fertilizer for maize?') === 'ml_recommend_fertilizer', 'fertilizer question → fertilizer model');
  assert(detectMlIntent('Please analyse my soil test report') === 'ml_analyze_soil', 'soil report → soil model');
  assert(detectMlIntent('hello, thank you') === undefined, 'small talk → no model');
  assert(detectMlIntent('rainfall 200') === undefined, '"rainfall" alone is not a question for any model');

  const inp = extractFarmInputs('N 90, P: 42, K=43, pH 6.5, temperature 25, humidity 80%, rainfall 200 mm');
  assert(inp.N === 90 && inp.P === 42 && inp.K === 43 && inp.ph === 6.5, 'reads N, P, K and pH', inp);
  assert(inp.temperature === 25 && inp.humidity === 80 && inp.rainfall === 200, 'reads temperature, humidity and rainfall', inp);
  const none = extractFarmInputs('Which crop should I grow in my village?');
  assert(Object.keys(none).length === 0, 'never invents a value the farmer did not type', none);
  assert(extractFarmInputs('3 acres of cotton at flowering, black soil, drip').acres === 3, 'reads acres');
  const words = extractFarmInputs('3 acres of cotton at flowering, black soil, drip');
  assert(words.crop === 'Cotton' && words.stage === 'flowering' && words.soilType === 'Black Cotton' && words.irrigationType === 'Drip', 'reads crop, stage, soil and irrigation', words);
  assert(extractFarmInputs('in 3 days').N === undefined, '"in 3" is not nitrogen');
  // Crop names: read whatever crop the farmer names, even ones no model covers.
  assert(extractFarmInputs('fertilizer for 1 acre of brinjal').crop === 'Brinjal', 'reads brinjal (no model, but must not become the profile crop)');
  assert(extractFarmInputs('which fertilizer for onion').crop === 'Onion', 'reads onion');
  assert(extractFarmInputs('తెలంగాణలో కంది పంట').crop === 'Red Gram', 'reads Telugu red gram');
  assert(extractFarmInputs('chilli on black cotton soil').crop === 'Chilli', '"black cotton soil" is a soil, not the crop cotton');
  assert(extractFarmInputs('chilli on black cotton soil').soilType === 'Black Cotton', '...and is still read as the soil');
  const gram = extractFarmInputs('black gram, 2 acres');
  assert(gram.crop === 'Black Gram' && gram.soilType === undefined, '"black gram" is a crop, not black soil', gram);
  assert(extractFarmInputs('brinjal after cotton').crop === 'Brinjal', 'the first crop named wins');
  assert(extractFarmInputs('మొక్కజొన్న').crop === 'Maize', 'Telugu maize is not read as sorghum');
  assert(extractFarmInputs('the price of rice').crop === 'Paddy' && extractFarmInputs('what is the price').crop === undefined, '"price" is not rice');
  assert(mergeFarmInputs(['N 10 P 20', 'N 90']).N === 90 && mergeFarmInputs(['N 10 P 20', 'N 90']).P === 20, 'later message overrides, earlier values kept');

  // ---- Part 2: through the orchestrator to the real ML service ----
  const mlUp = await fetch(`${process.env.ML_SERVICE_URL}/health`).then((r) => r.ok).catch(() => false);
  if (!mlUp) {
    console.log(`⏭  KM_360 not reachable at ${process.env.ML_SERVICE_URL}; skipping live model checks.`);
  } else {
    const patch = (target: any, name: string, fn: any) =>
      Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });
    const sessions = new Map<string, any>();
    const messages: any[] = [];
    // 'f-cotton-farmer' has cotton in their profile; everyone else has no profile.
    patch(prisma.farmer, 'findUnique', async ({ where }: any) => where.id === 'f-cotton-farmer'
      ? { id: where.id, name: 'Ramesh', phoneNumber: '', languageCode: 'en', primaryCrop: 'Cotton', landAcres: 3, memory: null }
      : null);
    // Prediction audit rows are not under test here.
    patch(prisma.mLModelRegistry, 'findUnique', async () => ({ id: 'model' }));
    patch(prisma.predictionAuditLog, 'create', async () => ({}));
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
      const all = messages.filter((m) => m.sessionId === args.where.sessionId);
      const ordered = [...all].sort((a, b) => (args.orderBy?.createdAt === 'desc' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
      return ordered.slice(0, args.take ?? ordered.length).map((m) => ({ sender: m.sender, text: m.text }));
    });
    // Each farmerId gets a fresh session; the LLM is off, so the rule engine answers.
    const chat = (farmerId: string, message: string, extra: any = {}) =>
      OrchestratorService.processMessage({ farmerId, message, languageCode: 'en', channel: 'APP', ...extra });

    // Crop model: question first, numbers in the next message (same conversation).
    const q = await chat('f-crop', 'Which crop should I grow?');
    assert(q.toolCallsExecuted.includes('ml_recommend_crop'), 'crop question runs the crop model', q.toolCallsExecuted);
    assert(/nitrogen/i.test(q.reply) && /rainfall/i.test(q.reply), 'without soil values it asks for them', q.reply);
    const a = await chat('f-crop', 'N 90 P 42 K 43 pH 6.5 temperature 21 humidity 82 rainfall 203', { sessionId: q.sessionId });
    const card = a.uiCards.find((c: any) => c.title?.includes('Recommended Crop'));
    assert(a.toolCallsExecuted.includes('ml_recommend_crop') && !!card, 'follow-up values reach the crop model', a);
    assert(!!card && a.reply.includes(card.data.primaryCrop), 'reply names the crop the model returned', { reply: a.reply, card: card?.data?.primaryCrop });
    assert(!!card?.data?.modelVersion, 'card carries the model version', card?.data);

    // Soil model
    const soil = await chat('f-soil', 'Analyse my soil test: N 120 P 8 K 150 pH 8.6');
    assert(soil.toolCallsExecuted.includes('ml_analyze_soil') && /Soil test result/.test(soil.reply), 'soil values reach the soil model', soil.reply);

    // Fertilizer model
    const fert = await chat('f-fert', 'Which fertilizer for 2 acres of cotton at vegetative stage?');
    assert(fert.toolCallsExecuted.includes('ml_recommend_fertilizer') && /For 2 acres of Cotton/.test(fert.reply), 'fertilizer question reaches the fertilizer model', fert.reply);

    // A crop the fertilizer model does not cover is refused, not given cotton's doses.
    const tomato = await chat('f-tomato', 'Which fertilizer for 1 acre of tomato at flowering stage?');
    assert(/does not have a fertilizer plan for Tomato/.test(tomato.reply) && tomato.uiCards.length === 0, 'unsupported crop gets no fertilizer plan', tomato.reply);

    // A farmer with cotton in their profile asking about brinjal gets a brinjal answer, not a cotton plan.
    const brinjal = await chat('f-cotton-farmer', 'Which fertilizer for 1 acre of brinjal at flowering stage?');
    assert(/fertilizer plan for Brinjal/.test(brinjal.reply) && !/Cotton/.test(brinjal.reply), 'named crop beats the profile crop', brinjal.reply);
    // Naming no crop uses the profile crop, and the reply says so.
    const fromProfile = await chat('f-cotton-farmer', 'Which fertilizer at vegetative stage?');
    assert(/Cotton \(the crop in your profile\)/.test(fromProfile.reply), 'profile crop is used openly when no crop is named', fromProfile.reply);
    assert(/For 3 acres/.test(fromProfile.reply), 'profile acreage is used when none is given', fromProfile.reply);

    // Yield model asks for what it needs rather than assuming it.
    const yieldQ = await chat('f-yield', 'How much yield will I get from paddy?');
    assert(yieldQ.toolCallsExecuted.includes('ml_predict_yield') && /field area/.test(yieldQ.reply), 'yield question asks for missing inputs', yieldQ.reply);

    // Disease: text alone is declined by the model; a photo goes to the vision model.
    const pest = await chat('f-pest', 'There are insects on my cotton leaves');
    assert(pest.toolCallsExecuted.includes('ml_predict_disease'), 'pest question runs the disease model', pest.toolCallsExecuted);
    assert(!pest.uiCards.some((c: any) => c.title?.includes('Diagnostic Report')), 'no diagnosis is named from text alone', pest.uiCards);
    const photo = readFileSync(new URL('./fixtures/leaf.jpg', import.meta.url)).toString('base64');
    const withPhoto = await chat('f-photo', 'Please check this leaf', { imageBase64: photo });
    assert(withPhoto.toolCallsExecuted.join() === 'ml_predict_disease', 'a photo always goes to the disease model', withPhoto.toolCallsExecuted);
    assert(withPhoto.reply.trim().length > 0, 'the photo turn gets a reply from the model', withPhoto.reply);
    const saved = messages.find((m) => m.sessionId && m.contentType === 'IMAGE');
    assert(!!saved && !JSON.stringify(saved).includes(photo.slice(0, 200)), 'photo turn is saved as IMAGE without storing the photo bytes');

    // Small talk does not trigger any model.
    if (process.env.SHOW_REPLIES) for (const r of [q, a, soil, fert, yieldQ, pest, withPhoto]) console.log('   ↳', r.reply);
    const hi = await chat('f-hi', 'hello');
    assert(hi.toolCallsExecuted.length === 0, 'greeting runs no model', hi.toolCallsExecuted);
  }

  console.log(`\n📊 KM 360 chat → ML tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
