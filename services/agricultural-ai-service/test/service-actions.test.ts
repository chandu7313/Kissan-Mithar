/**
 * KM 360 as one front door: every service request is prepared from what the farmer said, matches the
 * service's own API, invents nothing, and is never sent without the farmer's confirmation.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:service-actions
 */
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:1';
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';

async function main() {
  const { agentTools } = await import('../src/services/ai/tools/registry.js');
  const { parseDay, indiaDate, indiaDateTime, APP_SECTIONS } = await import('../src/services/ai/tools/service-actions.js');

  const ctx: any = {
    farmerId: 'f1', name: 'Ramesh', phoneNumber: '', languageCode: 'te',
    village: 'Aiza', district: 'Jogulamba Gadwal', state: 'Telangana', landAcres: 3, primaryCrop: 'Cotton',
  };
  const run = (name: string, args: any, context: any = ctx) =>
    agentTools.find((t) => t.name === name)!.execute(args, context) as Promise<any>;

  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const needsInput = (r: any) => r.status === 'needs_input' && !r.action;
  const notSentYet = (r: any) => /NOT sent yet/.test(r.summary) && /Never say it is booked/.test(r.summary) && /కార్డు/.test(r.farmerMessage); // ctx is a Telugu farmer

  // ---- Dates are India dates and never in the past ----
  const noon = Date.parse('2026-12-09T06:30:00Z'); // 12:00 in India
  assert(parseDay('today', noon) === '2026-12-09' && parseDay('tomorrow', noon) === '2026-12-10', 'today / tomorrow are India dates');
  assert(parseDay('2026-12-08', noon) === undefined && parseDay('2027-06-01', noon) === undefined, 'a past day or one more than 90 days ahead is refused');
  assert(parseDay('next week', noon) === undefined, 'a vague day is not guessed');
  assert(indiaDateTime('2026-12-09', '10:00', noon) === undefined, 'a time already gone today is refused');
  assert(indiaDateTime('2026-12-09', 'evening', noon) === '2026-12-09T11:30:00.000Z', 'evening is 5 pm India time');
  assert(indiaDate(0, Date.parse('2026-12-09T20:00:00Z')) === '2026-12-10', 'after 6:30 pm UTC it is already tomorrow in India');

  // ---- Expert call ----
  let r = await run('book_expert_call', { topic: 'cotton leaves turning red' });
  assert(needsInput(r) && /day for the call/.test(r.summary), 'expert call asks for the day');
  r = await run('book_expert_call', { topic: 'cotton leaves turning red', date: 'tomorrow', time: 'morning' });
  let a = r.action;
  assert(a?.kind === 'submit' && a.path === '/consultations' && a.body.mode === 'VOICE' && a.body.language === 'Telugu',
    'expert call prepares a phone call in the farmer\'s language', a);
  assert(!Number.isNaN(Date.parse(a?.body.scheduledAt)) && a.body.category.length >= 2, 'expert call has a real time and a category (API requires both)');
  assert(notSentYet(r), 'expert call is not sent until the farmer confirms');

  // ---- Disease help carries the chat photo ----
  r = await run('request_disease_help', { symptoms: 'white powder on leaves' }, { ...ctx, primaryCrop: undefined });
  assert(needsInput(r), 'disease help asks which crop when the profile has none');
  r = await run('request_disease_help', { cropType: 'Chilli', symptoms: 'leaves curling up', affectedPart: 'leaf' });
  a = r.action;
  assert(a?.path === '/disease-requests' && a.attachPhoto === true && a.body.cropType === 'Chilli' && a.body.affectedPart === 'LEAF',
    'disease help request goes to the experts with the chat photo', a);
  assert(!/diagnos|disease is|spray/i.test(JSON.stringify(a.body)), 'disease help request names no disease or chemical');

  // ---- Fertilizer plan uses the profile, invents no doses ----
  r = await run('request_fertilizer_plan', {});
  a = r.action;
  assert(a?.path === '/fertilizer-requests' && a.body.cropType === 'Cotton' && a.body.landAcres === 3, 'fertilizer plan uses the crop and acres in the profile', a);
  assert(!/kg|dose|urea/i.test(JSON.stringify(a.body)), 'fertilizer plan request contains no invented dose');

  // ---- Selling a crop: never a made-up price ----
  r = await run('sell_crop', { productName: 'Cotton', quantity: 20 });
  assert(needsInput(r) && /unit/.test(r.summary), 'crop listing asks for the unit');
  r = await run('sell_crop', { productName: 'Cotton', quantity: 20, unit: 'quintal' });
  a = r.action;
  assert(a?.path === '/agri-bazaar/listings' && a.body.maxQuantity === 20 && a.body.quantityUnit === 'quintal' && a.body.price === undefined,
    'crop listing has the farmer\'s quantity and no price of its own', a);
  assert(a.body.district === 'Jogulamba Gadwal' && a.body.locationType === 'MANUAL', 'crop listing carries the farm location (API requires one)');
  r = await run('sell_crop', { productName: 'Cotton', quantity: 20, unit: 'quintal', pricePerUnit: 7200 });
  assert(r.action?.body.price === 7200 && r.action.body.priceUnit === 'per quintal', 'the farmer\'s own price is used with a valid price unit');
  r = await run('sell_crop', { productName: 'Cotton', quantity: 20, unit: 'quintal' }, { ...ctx, village: '', district: '', state: '' });
  assert(needsInput(r) && /village or district/.test(r.summary), 'crop listing without any location asks for it');

  // ---- Opening app sections ----
  r = await run('open_app_section', { section: 'weather' });
  assert(r.action?.kind === 'open' && r.action.route === '/weather', 'opens the weather section');
  r = await run('open_app_section', { section: 'BANK_LOAN' });
  assert(needsInput(r), 'an unknown section is not opened');
  assert(Object.values(APP_SECTIONS).every((p) => p.startsWith('/')), 'every section is an app route');

  // ---- Every request goes only to a known service endpoint ----
  const allowed = ['/labour-requests', '/consultations', '/disease-requests', '/fertilizer-requests', '/agri-bazaar/listings'];
  const names = ['book_labour', 'book_expert_call', 'request_disease_help', 'request_fertilizer_plan', 'sell_crop', 'open_app_section'];
  assert(names.every((n) => agentTools.some((t) => t.name === n)), 'KM 360 has a tool for every service');
  const samples = [
    await run('book_labour', { taskType: 'HARVESTING', labourersRequired: 6, startDate: 'tomorrow' }),
    await run('book_expert_call', { topic: 'paddy', date: 'tomorrow', time: '16:00' }),
    await run('request_disease_help', { cropType: 'Paddy', symptoms: 'brown spots' }),
    await run('request_fertilizer_plan', { cropType: 'Paddy' }),
    await run('sell_crop', { productName: 'Paddy', quantity: 50, unit: 'bag' }),
  ];
  assert(samples.every((s) => allowed.includes(s.action?.path)), 'requests only go to the five service endpoints', samples.map((s) => s.action?.path));

  // ---- With no AI free, the card message is in the farmer's own language ----
  r = await run('book_labour', { taskType: 'WEEDING', labourersRequired: 4, startDate: 'tomorrow' }, { ...ctx, languageCode: 'kn' });
  assert(/ಕಾರ್ಡ್/.test(r.farmerMessage), 'the offline card message is in Kannada for a Kannada farmer', r.farmerMessage);
  r = await run('open_app_section', { section: 'WEATHER' }, { ...ctx, languageCode: 'hi' });
  assert(/खोलें/.test(r.farmerMessage), 'the offline Open message is in Hindi for a Hindi farmer', r.farmerMessage);

  // ---- The offline engine keeps what the farmer already said ----
  const { labourArgsFrom } = await import('../src/services/ai/providers/mock.provider.js');
  const parsed = labourArgsFrom('I need 4 workers for weeding tomorrow on my cotton field');
  assert(parsed.labourersRequired === 4 && parsed.taskType === 'WEEDING' && parsed.startDate === 'tomorrow', 'offline: count, task and day are taken from the message', parsed);
  const partial = labourArgsFrom('repu kalupu ki 6 coolies kavali');
  assert(partial.labourersRequired === 6 && partial.taskType === 'WEEDING' && partial.startDate === 'tomorrow', 'offline: Telugu in English letters works too', partial);
  assert(Object.keys(labourArgsFrom('I need some workers')).length === 0, 'offline: nothing is guessed when the farmer gave no details');

  // ---- With no AI free, the "I need a few details" question is in the farmer's language ----
  const { NEED_DETAILS } = await import('../src/services/ai/tools/service-actions.js');
  for (const [name, args] of [['book_labour', {}], ['book_expert_call', {}], ['request_disease_help', {}], ['request_fertilizer_plan', {}],
    ['sell_crop', {}], ['open_app_section', {}]] as const) {
    for (const lang of ['te', 'hi', 'kn']) {
      r = await run(name, args, { ...ctx, languageCode: lang, village: '', district: '', primaryCrop: '' });
      assert(needsInput(r) && r.farmerMessage.startsWith(NEED_DETAILS[lang].start) && !/[a-z]{3,}/i.test(r.farmerMessage),
        `${name}: the missing details are asked in ${lang}, with no English left`, r.farmerMessage);
    }
  }
  r = await run('book_labour', {}, { ...ctx, languageCode: 'en' });
  assert(r.farmerMessage.startsWith('I need a few details first: type of work'), 'an English farmer still gets the English question', r.farmerMessage);

  // ---- The offline engine understands labour requests in Telugu, Hindi and Kannada script ----
  const { asksForLabour, MockAgronomicProvider, OFFLINE_TEXT } = await import('../src/services/ai/providers/mock.provider.js');
  const te = labourArgsFrom('రేపు కలుపుకి 4 మంది కూలీలు కావాలి');
  assert(asksForLabour('రేపు కలుపుకి 4 మంది కూలీలు కావాలి') && te.labourersRequired === 4 && te.taskType === 'WEEDING' && te.startDate === 'tomorrow', 'offline: Telugu script labour request', te);
  const hi = labourArgsFrom('कल निराई के लिए 5 मजदूर चाहिए');
  assert(asksForLabour('कल निराई के लिए 5 मजदूर चाहिए') && hi.labourersRequired === 5 && hi.taskType === 'WEEDING' && hi.startDate === 'tomorrow', 'offline: Hindi script labour request', hi);
  const kn = labourArgsFrom('ನಾಳೆ ಕೊಯ್ಲಿಗೆ 6 ಜನ ಕೂಲಿ ಬೇಕು');
  assert(asksForLabour('ನಾಳೆ ಕೊಯ್ಲಿಗೆ 6 ಜನ ಕೂಲಿ ಬೇಕು') && kn.labourersRequired === 6 && kn.taskType === 'HARVESTING' && kn.startDate === 'tomorrow', 'offline: Kannada script labour request', kn);
  assert(labourArgsFrom('पानी निकल गया, आजकल बहुत गर्मी है').startDate === undefined, 'offline: कल / आज inside other Hindi words are not a day');

  // ---- The offline engine follows the conversation (the farmer's own chat, 10 Dec 2026) ----
  const offline = new MockAgronomicProvider();
  const tools: any[] = [{ name: 'book_labour' }, { name: 'get_mandi_prices' }, { name: 'get_weather_forecast' }];
  const ask = async (lang: string, ...turns: string[]) => {
    const messages = turns.map((content, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content })) as any[];
    return offline.generateResponse(messages, tools, '', { languageCode: lang });
  };
  const needEn = (await run('book_labour', {}, { ...ctx, languageCode: 'en' })).farmerMessage;
  let o = await ask('en', 'can you show me the labours', needEn, 'weeding');
  assert(o.toolCalls?.[0]?.name === 'book_labour' && o.toolCalls[0].arguments.taskType === 'WEEDING',
    'offline: "weeding" after the labour question carries on with the labour request', o);
  const stillNeed = (await run('book_labour', { taskType: 'WEEDING' }, { ...ctx, languageCode: 'en' })).farmerMessage;
  o = await ask('en', 'can you show me the labours', needEn, 'weeding', stillNeed, '4 workers tomorrow');
  assert(JSON.stringify(o.toolCalls?.[0]?.arguments) === JSON.stringify({ taskType: 'WEEDING', labourersRequired: 4, startDate: 'tomorrow' }),
    'offline: details from every answer are kept together', o.toolCalls?.[0]?.arguments);
  const needTe = (await run('book_labour', {}, ctx)).farmerMessage;
  o = await ask('te', 'కూలీలు కావాలి', needTe, 'కలుపు తీయడానికి');
  assert(o.toolCalls?.[0]?.arguments.taskType === 'WEEDING', 'offline: the same works in Telugu', o);
  o = await ask('en', 'I need workers', 'I have filled in your request. Please check the card, then say yes or tap Confirm to send it.', 'tomorrow');
  assert(!o.toolCalls?.length, 'offline: once the card is made, a later "tomorrow" does not start another request', o);

  o = await ask('en', 'paddy');
  assert(o.content === OFFLINE_TEXT.en.aboutCrop('paddy'), 'offline: a crop on its own gets asked what about it', o.content);
  o = await ask('te', 'వరి');
  assert(o.content === OFFLINE_TEXT.te.aboutCrop('వరి'), 'offline: ... in Telugu too', o.content);
  o = await ask('en', 'hello', OFFLINE_TEXT.en.greeting, 'hmm ok');
  assert(o.content === OFFLINE_TEXT.en.notUnderstood, 'offline: never the same greeting twice in a row', o.content);
  o = await ask('en', 'paddy', OFFLINE_TEXT.en.aboutCrop('paddy'), 'paddy');
  assert(o.content === OFFLINE_TEXT.en.notUnderstood, 'offline: never the same crop question twice in a row', o.content);
  o = await ask('en', 'hello');
  assert(o.content === OFFLINE_TEXT.en.greeting, 'offline: the first hello still gets the greeting', o.content);

  console.log(`\n📊 Service action tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
