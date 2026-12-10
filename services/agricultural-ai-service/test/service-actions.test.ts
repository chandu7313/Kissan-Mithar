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

  console.log(`\n📊 Service action tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
