/**
 * /api/weather must never answer for a default city, and the ML audit tables must only ever receive
 * values the model really returned. Prisma and the ML service are stubbed; no network or database.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:weather-audit
 */
process.env.GEMINI_API_KEY = '';
process.env.ML_SERVICE_URL = 'http://ml.test';

import http from 'http';

async function main() {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/db.js');
  const { WeatherService } = await import('../src/services/weather.service.js');
  const { MLService } = await import('../src/services/ml.service.js');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  const patch = (target: any, name: string, fn: any) =>
    Object.defineProperty(target, name, { value: fn, configurable: true, writable: true });

  // ---- weather route ----
  const asked: Array<[number, number]> = [];
  patch(WeatherService, 'getWeather', async (lat: number, lng: number) => { asked.push([lat, lng]); return { source: 'live', current: { tempC: 30 } }; });
  const server = http.createServer(createApp());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const get = async (q: string) => { const res = await fetch(`${base}/api/weather${q}`); return { status: res.status, body: await res.json().catch(() => ({})) as any }; };

  let r = await get('');
  assert(r.status === 400 && asked.length === 0, 'no coordinates: 400, and no weather is fetched for a default city', r);
  r = await get('?lat=17.38');
  assert(r.status === 400 && asked.length === 0, 'only latitude: 400', r);
  r = await get('?lat=abc&lng=78.4');
  assert(r.status === 400, 'non-numeric latitude: 400', r);
  r = await get('?lat=95&lng=78.4');
  assert(r.status === 400, 'latitude out of range: 400', r);
  r = await get('?lat=17.385&lng=78.486');
  assert(r.status === 200 && asked.length === 1 && asked[0][0] === 17.385 && asked[0][1] === 78.486, 'lat & lng: answered for exactly those coordinates', { r, asked });
  r = await get('?latitude=16.2&lon=77.8');
  assert(r.status === 200 && asked[1][0] === 16.2 && asked[1][1] === 77.8, 'alternative parameter names (latitude / lon) still work');
  server.close();

  // ---- audit log ----
  const registryCreates: any[] = [];
  const audits: any[] = [];
  patch(prisma.mLModelRegistry, 'findUnique', async () => null);
  patch(prisma.mLModelRegistry, 'create', async ({ data }: any) => { registryCreates.push(data); return { id: `model-${registryCreates.length}` }; });
  patch(prisma.predictionAuditLog, 'create', async ({ data }: any) => { audits.push(data); return data; });

  const realFetch = globalThis.fetch;
  const replyWith = (body: any) => { globalThis.fetch = (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as any; };
  const settle = () => new Promise((r) => setTimeout(r, 80));

  replyWith({ status: 'success', model_version: 'v1.2.0', recommended_crops: [{ crop: 'Cotton', confidence: 0.77 }], alternative_crops: [], confidence: 0.77, warnings: [] });
  await MLService.recommendCrop({ N: 90, P: 40, K: 40, ph: 6.5, temperature: 27, humidity: 70, rainfall: 120, farmerId: 'f1' } as any);
  await settle();
  let a = audits.at(-1);
  assert(a?.confidence === 0.77 && a.inputFeatures._confidenceReported === true, 'a confidence the model returned is logged as is', a);

  replyWith({ status: 'success', model_version: 'v1.0.0', estimated_yield_per_acre_quintals: 24, total_estimated_production_quintals: 72, district: 'Warangal' });
  await MLService.predictYield({ crop: 'Paddy', land_acres: 3 } as any);
  await settle();
  a = audits.at(-1);
  assert(a?.confidence === 0 && a.inputFeatures._confidenceReported === false, 'a model that returns no confidence is logged as 0 flagged "not reported" (no invented 0.95)', a);

  replyWith({ status: 'success', model_version: 'v1.0.0', irrigation_needed: true, water_requirement: {}, rainfall_warnings: [] });
  await MLService.recommendIrrigation({ crop: 'Cotton' } as any);
  await settle();
  a = audits.at(-1);
  assert(a?.confidence === 0 && a.inputFeatures._confidenceReported === false, 'irrigation audit has no invented 0.98 confidence', a);

  assert(registryCreates.length > 0 && registryCreates.every((d) => d.accuracyMetric === 0), 'model registry rows are created with accuracy 0 ("not measured"), never a synthetic-data score', registryCreates.map((d) => d.accuracyMetric));
  globalThis.fetch = realFetch;

  console.log(`\n📊 Weather & audit tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
