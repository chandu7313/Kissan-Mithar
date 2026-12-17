/**
 * Honesty tests for the assistant tools: they must never invent inputs or outputs.
 * No network or database is used: peer services are unset/unreachable and weather is stubbed.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:tools
 */
process.env.MARKETPLACE_SERVICE_URL = '';
process.env.FIELD_SERVICE_URL = '';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:1'; // connection refused
process.env.GEMINI_API_KEY = '';

async function main() {
  const { agentTools } = await import('../src/services/ai/tools/registry.js');
  const { WeatherService } = await import('../src/services/weather.service.js');
  const { MLService, MLServiceUnavailableError } = await import('../src/services/ml.service.js');

  const ctx: any = { farmerId: 'guest', name: 'Farmer', phoneNumber: '', languageCode: 'en' };
  const run = (name: string, args: any, context: any = ctx) =>
    agentTools.find((t) => t.name === name)!.execute(args, context) as Promise<any>;

  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const noCards = (r: any) => !r.uiCards || r.uiCards.length === 0;
  const needsInput = (r: any) => r.rawResult?.status === 'needs_input';

  const realGet = WeatherService.getWeather.bind(WeatherService);
  const realGeo = WeatherService.geocode.bind(WeatherService);
  const liveWeather = (over: any = {}): any => ({
    source: 'live',
    current: { tempC: 28.4, humidity: 71, conditionText: 'Light rain', ...over.current },
    forecast: [{ rainProbability: 80, rainfallMm: 6.5 }, { rainProbability: 40, rainfallMm: 2.0 }],
    rainfallHistory: [0, 0, 0, 0, 0, 1.5, 3.0].map((m) => ({ day: 'x', rainfallMm: m })),
    ...over,
  });

  // ---- Products & mandi: no placeholder data ----
  let r = await run('search_products', { query: 'DAP' });
  assert(noCards(r) && /No products/.test(r.summary), 'search_products returns no cards when the catalogue has nothing');
  assert(!/Blitox|IFFCO|Trichoderma|₹/.test(JSON.stringify(r)), 'search_products does not contain placeholder products or prices');

  r = await run('get_mandi_prices', {});
  assert(needsInput(r), 'get_mandi_prices asks which crop when none is known');
  r = await run('get_mandi_prices', { commodity: 'Cotton' });
  assert(noCards(r) && /No current mandi price/.test(r.summary), 'get_mandi_prices returns no card and no price when data is missing');
  assert(!/Gadwal|Khammam|2320|7200/.test(JSON.stringify(r)), 'get_mandi_prices contains no sample markets or prices');

  // ---- Labour: a filled-in request for the farmer to confirm; nothing invented, nothing sent ----
  r = await run('book_labour', {});
  assert(needsInput(r) && !r.action, 'book_labour asks for task, head-count and start day');
  r = await run('book_labour', { taskType: 'WEEDING', labourersRequired: 4 });
  assert(needsInput(r) && /day work should start/.test(r.summary), 'book_labour asks for the start day before preparing anything');
  r = await run('book_labour', { taskType: 'weeding', labourersRequired: 4, startDate: 'tomorrow' }, { ...ctx, village: 'Aiza', district: 'Jogulamba Gadwal', primaryCrop: 'Cotton' });
  const lab = r.action;
  assert(lab?.kind === 'submit' && lab.path === '/labour-requests' && lab.body.taskType === 'WEEDING' && lab.body.labourersRequired === 4,
    'book_labour prepares the real labour request', lab);
  assert(lab?.body.dailyWage === undefined && lab?.body.totalBudget === undefined, 'book_labour invents no wage');
  assert(/NOT sent yet/.test(r.summary) && /Never say it is booked/.test(r.summary), 'book_labour tells the model the request is not sent until confirmed');
  assert(!/call you|callback|connecting/i.test(JSON.stringify(r)), 'book_labour makes no callback promise');
  r = await run('book_labour', { taskType: 'WEEDING', labourersRequired: 4, startDate: '2020-01-01' });
  assert(needsInput(r), 'book_labour refuses a day in the past');

  // ---- Machinery: reports availability only, never promises a booking or callback ----
  const FieldClient = (await import('../src/config/clients.js')).FieldClient;
  let askedDistrict: string | undefined;
  const realCheck = FieldClient.checkMachinery;
  FieldClient.checkMachinery = async (_t: string, _v?: string, district?: string) => { askedDistrict = district; return { status: 'UNAVAILABLE', availableUnits: 0, message: 'No Tractor is currently listed as available near Aiza.' }; };
  r = await run('book_machinery', { machineryType: 'Tractor' }, { ...ctx, village: 'Aiza', district: 'Jogulamba Gadwal' });
  assert(askedDistrict === 'Jogulamba Gadwal', 'book_machinery asks the fleet registry about the farmer\'s own district');
  assert(r.status === 'no_data' && r.rawResult?.found === 0, 'book_machinery with nothing available is no_data, found 0', r.status);
  assert(!r.uiCards?.[0]?.actions && !/follow up|call you|callback request can be raised/i.test(JSON.stringify(r)), 'book_machinery offers no booking/callback button and promises no follow-up', r);
  FieldClient.checkMachinery = async () => ({ status: 'AVAILABLE', availableUnits: 2, hourlyRate: 800, rateUnit: 'hour', operatorLocation: 'Aiza, Gadwal' });
  r = await run('book_machinery', { machineryType: 'Tractor' }, ctx);
  assert(/₹800/.test(r.summary) && /Do not say a booking/.test(r.summary) && !r.uiCards?.[0]?.actions, 'book_machinery reports the real rate but says booking cannot be done in chat');
  assert(!r.action, 'book_machinery opens no machinery screen (it lists sample providers, not registered ones)');
  assert(r.status === 'ok' && r.rawResult?.found === 2, 'book_machinery reports how many the registry found, for the claims check', r.rawResult);
  FieldClient.checkMachinery = realCheck;

  // ---- Tool results carry a status and a farmer-facing message for the offline path ----
  r = await run('get_mandi_prices', {});
  assert(r.status === 'needs_input' && /which crop/.test(r.farmerMessage), 'needs_input results include a plain farmer message');
  r = await run('get_mandi_prices', { commodity: 'Cotton' });
  assert(r.status === 'no_data' && /cotton/i.test(r.farmerMessage), 'no_data results include a plain farmer message');

  // ---- ML tools: gate on real inputs ----
  r = await run('ml_recommend_crop', { N: 90, P: 40, K: 40, ph: 6.5 });
  assert(needsInput(r) && /temperature/.test(r.summary) && /rainfall/.test(r.summary), 'ml_recommend_crop asks for temperature/humidity/rainfall instead of inventing them');
  r = await run('ml_recommend_crop', { N: 90, P: 40, K: 40, ph: 6.5, temperature: 27, humidity: 70, rainfall: 120 });
  assert(r.rawResult?.status === 'unavailable' && noCards(r), 'ml_recommend_crop says unavailable (no baseline crop) when the ML service is down');

  r = await run('ml_analyze_soil', { N: 200, P: 20 });
  assert(needsInput(r), 'ml_analyze_soil asks for missing K and pH');
  r = await run('ml_analyze_soil', { N: 200, P: 20, K: 150, ph: 7.2 });
  assert(r.rawResult?.status === 'unavailable' && noCards(r), 'ml_analyze_soil says unavailable when the ML service is down');

  r = await run('ml_recommend_fertilizer', { crop_name: 'Cotton' });
  assert(needsInput(r) && /acres/.test(r.summary) && /growth stage/.test(r.summary), 'ml_recommend_fertilizer asks for area and growth stage');
  r = await run('ml_recommend_fertilizer', { crop_name: 'Cotton', crop_growth_stage: 'Basal' }, { ...ctx, landAcres: 2.5 });
  assert(r.rawResult?.status === 'unavailable', 'ml_recommend_fertilizer uses the profile acreage and then reports unavailable (no fake DAP plan)');

  r = await run('ml_predict_yield', { crop: 'Paddy', land_acres: 3 });
  assert(needsInput(r) && /district/.test(r.summary) && /rainfall/.test(r.summary), 'ml_predict_yield asks for district, irrigation, soil, rainfall, fertilizer');
  r = await run('ml_predict_yield', { crop: 'Paddy', land_acres: 3, district: 'Gadwal', irrigation_type: 'Borewell', soil_type: 'Red', seasonal_rainfall_mm: 600, fertilizer_applied_kg_per_acre: 90 });
  assert(r.rawResult?.status === 'unavailable' && noCards(r), 'ml_predict_yield says unavailable (no benchmark yield) when the ML service is down');

  // ---- Irrigation: rain forecast must come from the farmer or live weather ----
  WeatherService.geocode = async () => null;
  r = await run('ml_recommend_irrigation', { crop: 'Cotton', growth_stage: 'Flowering', soil_type: 'Black' });
  assert(needsInput(r) && /48 hours/.test(r.summary), 'ml_recommend_irrigation will not assume zero rain when no forecast is available');

  WeatherService.geocode = async () => ({ name: 'Gadwal', region: 'Jogulamba Gadwal', lat: 16.2, lon: 77.8 });
  WeatherService.getWeather = async () => liveWeather();
  r = await run('ml_recommend_irrigation', { crop: 'Cotton', growth_stage: 'Flowering', soil_type: 'Black' }, { ...ctx, district: 'Gadwal' });
  assert(r.rawResult?.status === 'unavailable', 'ml_recommend_irrigation proceeds with live rain forecast, then reports ML unavailable');

  // ---- Weather ----
  r = await run('get_weather_forecast', {});
  assert(needsInput(r), 'get_weather_forecast asks for a location instead of assuming Gadwal');

  WeatherService.geocode = async () => null;
  r = await run('get_weather_forecast', { location: 'Nowhereville' });
  assert(noCards(r) && /could not be retrieved/.test(r.summary), 'get_weather_forecast returns no card for an unknown place');

  WeatherService.geocode = async () => ({ name: 'Gadwal', region: 'Jogulamba Gadwal', lat: 16.2, lon: 77.8 });
  WeatherService.getWeather = async () => liveWeather({ source: 'simulated' });
  r = await run('get_weather_forecast', { location: 'Gadwal' });
  assert(noCards(r), 'get_weather_forecast never presents simulated weather as a forecast');

  WeatherService.getWeather = async () => liveWeather();
  r = await run('get_weather_forecast', { location: 'Gadwal' });
  const w = r.uiCards?.[0]?.data;
  assert(w?.temp === 28.4 && w.humidity === 71 && w.rainfallProbability === 80 && /Delay/.test(w.sprayAdvisory), 'get_weather_forecast card shows the live values', w);

  WeatherService.getWeather = realGet;
  WeatherService.geocode = realGeo;

  // ---- Disease: ML down => no diagnosis ----
  r = await run('ml_predict_disease', { crop_name: 'Cotton', farmer_symptoms: 'leaf curl' });
  assert(noCards(r) && /No diagnosis could be made/.test(r.summary), 'ml_predict_disease makes no diagnosis when the ML service is unreachable');
  assert(!/Mancozeb|Suspected Leaf Spot/.test(JSON.stringify(r)), 'ml_predict_disease no longer returns the old canned Mancozeb fallback');

  // ---- ML client throws instead of fabricating ----
  for (const [label, call] of [
    ['recommendCrop', () => MLService.recommendCrop({ N: 1, P: 1, K: 1, ph: 7, temperature: 25, humidity: 60, rainfall: 100 } as any)],
    ['analyzeSoil', () => MLService.analyzeSoil({ N: 1, P: 1, K: 1, ph: 7 } as any)],
    ['recommendFertilizer', () => MLService.recommendFertilizer({ crop_name: 'Cotton', land_acres: 1 } as any)],
    ['predictYield', () => MLService.predictYield({ crop: 'Paddy', land_acres: 1 } as any)],
    ['recommendIrrigation', () => MLService.recommendIrrigation({ crop: 'Cotton' } as any)],
  ] as Array<[string, () => Promise<any>]>) {
    let threw = false;
    try { await call(); } catch (e) { threw = e instanceof MLServiceUnavailableError; }
    assert(threw, `MLService.${label} throws MLServiceUnavailableError instead of returning a fallback prediction`);
  }

  // ---- Fertilizer: a crop the model does not cover gets no borrowed doses ----
  const realFert = MLService.recommendFertilizer;
  (MLService as any).recommendFertilizer = async () => ({
    status: 'unsupported_crop', model_version: 'v1.0.0', soil_test_supplied: false, soil_summary: {},
    potential_deficiencies: [], nutrient_recommendations: [], schedule: [], fertilizer_options: [],
    expert_review_required: true, supported_crops: ['cotton', 'paddy'], warnings: [],
  });
  r = await run('ml_recommend_fertilizer', { crop_name: 'Tomato', crop_growth_stage: 'Flowering', land_acres: 1 });
  assert(r.status === 'no_data' && noCards(r), 'ml_recommend_fertilizer reports an unsupported crop with no card', r);
  assert(/does not have a fertilizer plan for Tomato/.test(r.farmerMessage) && /cotton, paddy/.test(r.farmerMessage), 'unsupported crop message names the crop and what is covered', r.farmerMessage);
  assert(!/kg/.test(r.farmerMessage), 'unsupported crop message gives no quantities', r.farmerMessage);
  // Profile crop: used only when the farmer named none, and then said out loud.
  r = await run('ml_recommend_fertilizer', { crop_growth_stage: 'Flowering', land_acres: 1 }, { ...ctx, primaryCrop: 'Tomato' });
  assert(/Tomato \(the crop in your profile\)/.test(r.farmerMessage), 'profile crop is named as the profile crop', r.farmerMessage);
  r = await run('ml_recommend_fertilizer', { crop_name: 'Brinjal', crop_growth_stage: 'Flowering', land_acres: 1 }, { ...ctx, primaryCrop: 'Tomato' });
  assert(/Brinjal/.test(r.farmerMessage) && !/profile|Tomato/.test(r.farmerMessage), 'a named crop is used as named', r.farmerMessage);
  (MLService as any).recommendFertilizer = realFert;

  console.log(`\n📊 Tool honesty tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
