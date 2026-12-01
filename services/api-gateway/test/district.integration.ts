/**
 * District operations — LIVE integration tests against a running LOCAL stack.
 *
 *   API_BASE=http://127.0.0.1:4200/api \
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:5432/kissan_local DIRECT_URL=$DATABASE_URL \
 *   npm run test:district:integration
 *
 * Requires: 20261202_district_operations.sql applied, `npm run geo:import`,
 * `npm run seed:dev-staff`, `npm run db:seed:demo -- --assign-local-staff`.
 * Refuses to run unless both the API and the database are on localhost.
 * Every fixture it creates is removed in `finally`.
 *
 * Covers: geography & aliases · demo/production separation · dashboards derived
 * from the DB · all ten roles via direct API calls · cross-district isolation ·
 * the advisory, labour and machinery workflows end to end · invalid transitions.
 */
const API = process.env.API_BASE || '';
const DB = process.env.DATABASE_URL || '';
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(API) || !/@(127\.0\.0\.1|localhost)(:|\/)/.test(DB)) {
  console.error('⛔ Integration tests only run against a localhost API_BASE and a localhost DATABASE_URL.');
  process.exit(1);
}
const PASSWORD = process.env.DEV_STAFF_DEFAULT_PASSWORD || 'Kisan@123'; // dev-staff seed default (scripts/provision-dev-staff.ts)

let passed = 0;
let failed = 0;
const failures: string[] = [];
const assert = (cond: unknown, name: string, detail?: unknown) => {
  if (cond) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  ❌ ${name}`, detail !== undefined ? JSON.stringify(detail).slice(0, 500) : '');
  }
};
const section = (t: string) => console.log(`\n▶ ${t}`);

type Env = 'PRODUCTION' | 'DEMO' | 'TEST';
async function call(token: string | null, method: string, path: string, body?: unknown, env: Env = 'DEMO') {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-data-environment': env, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, body: json, data: json?.data };
}

const ACCOUNTS: Record<string, string> = {
  SUPER_ADMIN: 'founder@kissanmithar.in',
  SYSTEM_ADMIN: 'sysadmin@kissanmithar.in',
  OPERATIONS_MANAGER: 'operations@kissanmithar.in',
  AGRONOMY_EXPERT: 'sunil.rao@gmail.com',
  PROCUREMENT_MANAGER: 'procurement@kissanmithar.in',
  FARMER_SUPPORT: 'support@kissanmithar.in',
  FIELD_COORDINATOR: 'fieldops@kissanmithar.in',
  FINANCE_COMPLIANCE: 'finance@kissanmithar.in',
  MARKETING_MANAGER: 'marketing@kissanmithar.in',
  BUSINESS_ANALYST: 'analyst@kissanmithar.in',
};

async function main() {
  const { prisma } = await import('../src/config/db.js');
  const p: any = prisma;
  const T: Record<string, string> = {};
  const ids: Record<string, string> = {};

  section('Login — all ten business roles');
  for (const [role, email] of Object.entries(ACCOUNTS)) {
    const r = await call(null, 'POST', '/auth/login-password', { email, password: PASSWORD, role: role === 'AGRONOMY_EXPERT' ? 'EXPERT' : 'ADMIN' });
    T[role] = r.data?.token;
    assert(r.status === 200 && T[role], `${role} signs in`, r.status);
  }
  const me = (await call(T.AGRONOMY_EXPERT, 'GET', '/access/me')).data;
  const expertId = me?.userId;

  try {
    // ------------------------------------------------------------ geography
    section('Geography master data');
    const districts = (await call(T.SUPER_ADMIN, 'GET', '/geo/districts')).data ?? [];
    const jgw = districts.find((d: any) => d.id === 'TG-JGW');
    assert(jgw?.operationalStatus === 'ACTIVE_PILOT' && jgw.mandalCount === 13 && jgw.villageCount === 203, 'Gadwal: ACTIVE_PILOT, 13 mandals, 203 villages', jgw);
    const mandals = (await call(T.OPERATIONS_MANAGER, 'GET', '/geo/mandals?districtId=TG-JGW')).data ?? [];
    assert(mandals.length === 13 && mandals.reduce((s: number, m: any) => s + m.villageCount, 0) === 203, 'mandal ↔ village relationships');
    for (const [q, id] of [['Aiza', 'TG-JGW-IEEZA'], ['KT Doddi', 'TG-JGW-KTDODDI'], ['Dharur', 'TG-JGW-DHAROOR'], ['yarravally', 'TG-JGW-YERRAVALLI']]) {
      const r = (await call(T.OPERATIONS_MANAGER, 'GET', `/geo/resolve?q=${encodeURIComponent(q)}&type=MANDAL`)).data;
      assert(r?.status === 'RESOLVED' && r.matches[0]?.id === id, `alias "${q}" resolves to ${id}`, r);
    }
    const vils = (await call(T.OPERATIONS_MANAGER, 'GET', '/geo/villages?mandalId=TG-JGW-GADWAL')).data ?? [];
    assert(vils.length === 19 && vils.every((v: any) => /^\d{6}$/.test(v.officialCode) && v.mandalId === 'TG-JGW-GADWAL'), 'Gadwal mandal villages carry official codes');
    const sp = await call(T.OPERATIONS_MANAGER, 'GET', '/geo/villages?mandalId=TG-JGW-YERRAVALLI');
    assert(sp.status === 200 && sp.data.length === 0, 'no villages invented for Yerravalli');

    // ------------------------------------------------------------ demo vs production
    section('Demo / production separation');
    const demoFarmers = await call(T.SUPER_ADMIN, 'GET', '/district-ops/farmers?districtId=TG-JGW&pageSize=1', undefined, 'DEMO');
    const prodFarmers = await call(T.SUPER_ADMIN, 'GET', '/district-ops/farmers?districtId=TG-JGW&pageSize=1', undefined, 'PRODUCTION');
    assert(demoFarmers.body?.meta?.total === 60, 'DEMO view: 60 synthetic Gadwal farmers', demoFarmers.body?.meta);
    assert(prodFarmers.body?.meta?.total === (await p.farmer.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'PRODUCTION', profileType: 'FARMER' } })), 'PRODUCTION view excludes demo farmers');
    const dirProd = await call(T.OPERATIONS_MANAGER, 'GET', '/farmers?limit=100&search=DEMO-FARMER', undefined, 'PRODUCTION');
    assert(dirProd.status === 200 && JSON.stringify(dirProd.body).indexOf('DEMO-FARMER') === -1, 'farmer directory (production) never lists demo farmers');
    const prods = await call(null, 'GET', '/commerce/products?limit=200', undefined, 'DEMO');
    assert(prods.status === 200 && !JSON.stringify(prods.body).includes('DEMO-PRD-'), 'public catalogue ignores the header and never shows demo products');
    // Executive KPIs follow the selected view and never mix environments.
    const execFarmerTotal = (r: any) => r.data?.farmers?.total ?? r.data?.farmers?.totalFarmers ?? r.data?.totalFarmers;
    const execDemo = await call(T.SUPER_ADMIN, 'GET', '/analytics/executive-summary', undefined, 'DEMO');
    const execProd = await call(T.SUPER_ADMIN, 'GET', '/analytics/executive-summary', undefined, 'PRODUCTION');
    const prodTotal = await p.farmer.count({ where: { dataEnvironment: 'PRODUCTION' } });
    const demoTotal = await p.farmer.count({ where: { dataEnvironment: 'DEMO' } });
    assert(execProd.status === 200 && execFarmerTotal(execProd) === prodTotal, 'executive KPIs (production view) count production farmers only', { got: execFarmerTotal(execProd), prodTotal });
    assert(execDemo.status === 200 && execFarmerTotal(execDemo) === demoTotal, 'executive KPIs (demo view) count demo farmers only', { got: execFarmerTotal(execDemo), demoTotal });
    // (the PRODUCTION side of "Joined in 30 days" is checked under "Production view isolation")
    const trendsDemo = await call(T.SUPER_ADMIN, 'GET', '/analytics/trends?months=6', undefined, 'DEMO');
    const demoNew30 = await p.farmer.count({ where: { dataEnvironment: 'DEMO', createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    assert(trendsDemo.data?.deltas?.farmers?.current === demoNew30, '"Joined in 30 days" (demo view) counts demo farmers', { api: trendsDemo.data?.deltas?.farmers, demoNew30 });

    // Older portal pages query without naming an environment; the services' request-scoped
    // default must keep demo rows out of the PRODUCTION view and show them in the DEMO view.
    section('Production view isolation on pre-existing portal pages');
    const DEMO_MARK = /DEMO-(FARMER|LABREQ|MACHINERY|LABOUR)-|Demo (Farmer|Expert|Buyer) \d/;
    const legacy: Array<[string, string, boolean]> = [
      // [label, path, demo rows expected in the DEMO view]
      ['farmer directory', '/farmers?limit=200', true],
      ['farmer filter facets', '/farmers/facets', false],
      ['experts directory', '/experts?limit=200', true],
      ['labour requests', '/labour-requests?limit=200', true],
      ['machinery fleet', '/machinery?limit=200', true],
      ['labour teams', '/labour-groups?limit=200', true],
    ];
    for (const [label, path, demoExpected] of legacy) {
      const prod = await call(T.SUPER_ADMIN, 'GET', path, undefined, 'PRODUCTION');
      assert(prod.status === 200 && !DEMO_MARK.test(JSON.stringify(prod.body)), `PRODUCTION view: ${label} has no demo rows`, prod.status);
      if (demoExpected) {
        const demo = await call(T.SUPER_ADMIN, 'GET', path, undefined, 'DEMO');
        assert(demo.status === 200 && DEMO_MARK.test(JSON.stringify(demo.body)), `DEMO view: ${label} shows demo rows`, demo.status);
      }
    }
    const since30 = new Date(Date.now() - 30 * 86_400_000);
    const trends = (await call(T.SUPER_ADMIN, 'GET', '/analytics/trends?months=6', undefined, 'PRODUCTION')).data;
    const prodNew30 = await p.farmer.count({ where: { dataEnvironment: 'PRODUCTION', createdAt: { gte: since30 } } });
    assert(trends?.deltas?.farmers?.current === prodNew30, '"Joined in 30 days" counts production farmers only', { api: trends?.deltas?.farmers?.current, prodNew30 });

    section('Dashboards are database aggregates');
    const ov = (await call(T.SUPER_ADMIN, 'GET', '/analytics/district-overview?districtId=TG-JGW', undefined, 'DEMO')).data;
    const counts = {
      farms: await p.farm.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'DEMO' } }),
      cycles: await p.cropCycle.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'DEMO' } }),
      teams: await p.labourGroup.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'DEMO' } }),
      soil: await p.soilTest.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'DEMO' } }),
    };
    assert(ov?.kpis?.farmers === 60 && ov.kpis.farms === counts.farms && ov.kpis.cropCycles === counts.cycles && ov.kpis.labourTeams === counts.teams && ov.kpis.soilReports === counts.soil,
      'founder overview equals database counts', { kpis: ov?.kpis, counts });
    assert(ov?.meta?.isSynthetic === true, 'overview flags synthetic data');
    const ovProd = (await call(T.SUPER_ADMIN, 'GET', '/analytics/district-overview?districtId=TG-JGW', undefined, 'PRODUCTION')).data;
    assert(ovProd?.kpis?.farms === (await p.farm.count({ where: { districtId: 'TG-JGW', dataEnvironment: 'PRODUCTION' } })), 'production overview excludes demo farms');
    const mandalSum = ov.mandalActivity.reduce((s: number, m: any) => s + m.farmers, 0);
    assert(mandalSum === 60, 'mandal-wise activity sums to the district total');
    const ovMandal = (await call(T.SUPER_ADMIN, 'GET', '/analytics/district-overview?districtId=TG-JGW&mandalId=TG-JGW-GADWAL', undefined, 'DEMO')).data;
    assert(ovMandal.kpis.farmers === ov.mandalActivity.find((m: any) => m.mandalId === 'TG-JGW-GADWAL').farmers, 'mandal filter narrows KPIs');
    const finOv = (await call(T.FINANCE_COMPLIANCE, 'GET', '/analytics/district-overview', undefined, 'DEMO')).data;
    const sysOv = (await call(T.SYSTEM_ADMIN, 'GET', '/analytics/district-overview', undefined, 'DEMO'));
    assert(finOv?.finance && finOv.finance.byPaymentStatus.length > 0, 'Finance sees synthetic finance block');
    assert(sysOv.status === 200 && sysOv.data.finance === null, 'System Admin overview carries no financial data');
    const txProd = await call(T.FINANCE_COMPLIANCE, 'GET', '/admin/finance/transactions?limit=200', undefined, 'PRODUCTION');
    const txDemo = await call(T.FINANCE_COMPLIANCE, 'GET', '/admin/finance/transactions?limit=200', undefined, 'DEMO');
    assert(txProd.status === 200 && !JSON.stringify(txProd.body).includes('DEMO-TXN-'), 'production finance ledger excludes demo transactions');
    assert(txDemo.status === 200 && txDemo.data.length === 12 && txDemo.data.every((t: any) => t.dataEnvironment === 'DEMO'), 'demo finance view shows only synthetic transactions', txDemo.data?.length);
    const recon = await call(T.FINANCE_COMPLIANCE, 'POST', `/admin/finance/transactions/${txDemo.data?.[0]?.id}/reconciliations`, { proposedStatus: 'SUCCESS' }, 'DEMO');
    assert(recon.status === 422, 'demo transactions cannot be reconciled');

    // ------------------------------------------------------------ role matrix (direct API calls)
    section('Role-based access — direct API calls');
    const expect = async (role: string, method: string, path: string, want: number | number[], body?: unknown, env: Env = 'DEMO') => {
      const r = await call(T[role], method, path, body, env);
      const ok = Array.isArray(want) ? want.includes(r.status) : r.status === want;
      assert(ok, `${role} ${method} ${path} → ${Array.isArray(want) ? want.join('/') : want}`, { got: r.status, err: r.body?.error?.message });
      return r;
    };
    await expect('SUPER_ADMIN', 'GET', '/districts', 200);
    await expect('SYSTEM_ADMIN', 'GET', '/districts', 403);
    await expect('SYSTEM_ADMIN', 'GET', '/district-ops/advisory-cases', 403);
    await expect('SYSTEM_ADMIN', 'GET', '/admin/finance/transactions', [403, 404]);
    await expect('OPERATIONS_MANAGER', 'POST', '/districts', 403, { code: 'TG-NOPE', name: 'Nope', stateId: 'TG', sourceReference: 'https://example.org' });
    await expect('OPERATIONS_MANAGER', 'PUT', '/districts/TG-JGW/services/PROCUREMENT', 403, { status: 'ENABLED' });
    await expect('OPERATIONS_MANAGER', 'GET', '/district-ops/advisory-cases', 200);
    await expect('PROCUREMENT_MANAGER', 'GET', '/district-ops/procurement', 200);
    await expect('PROCUREMENT_MANAGER', 'GET', '/district-ops/support-tickets', 403);
    await expect('PROCUREMENT_MANAGER', 'GET', '/district-ops/field-visits', 403);
    await expect('FARMER_SUPPORT', 'GET', '/district-ops/support-tickets', 200);
    await expect('FARMER_SUPPORT', 'GET', '/district-ops/soil-tests', 403);
    await expect('FIELD_COORDINATOR', 'GET', '/district-ops/machinery-bookings', 200);
    await expect('FIELD_COORDINATOR', 'GET', '/district-ops/soil-tests', 403);
    await expect('FINANCE_COMPLIANCE', 'GET', '/district-ops/farmers', 403);
    await expect('MARKETING_MANAGER', 'GET', '/district-ops/farmers', 403);
    await expect('MARKETING_MANAGER', 'GET', '/district-ops/procurement', 403);
    await expect('BUSINESS_ANALYST', 'GET', '/district-ops/advisory-cases', 200);
    const anyCase = (await call(T.SUPER_ADMIN, 'GET', '/district-ops/advisory-cases?status=NEW&pageSize=1')).data?.[0];
    await expect('BUSINESS_ANALYST', 'PATCH', `/district-ops/advisory-cases/${anyCase?.id}/status`, 403, { status: 'PENDING' });
    await expect('BUSINESS_ANALYST', 'POST', '/district-ops/support-tickets', 403, { farmerId: 'x', category: 'INQUIRY', subject: 'Test ticket' });

    // Agriculture Expert: assigned or unassigned work only
    const expList = (await call(T.AGRONOMY_EXPERT, 'GET', '/district-ops/advisory-cases?pageSize=200')).data ?? [];
    assert(expList.length > 0 && expList.every((c: any) => c.assignedExpertId === null || c.assignedExpertId === expertId), 'expert sees only own or unassigned advisory cases', expList.length);
    const foreign = await p.advisoryCase.findFirst({ where: { dataEnvironment: 'DEMO', status: 'ASSIGNED', AND: [{ assignedExpertId: { not: null } }, { assignedExpertId: { not: expertId } }] } });
    if (foreign) {
      await expect('AGRONOMY_EXPERT', 'GET', `/district-ops/advisory-cases/${foreign.id}`, 404);
      await expect('AGRONOMY_EXPERT', 'PATCH', `/district-ops/advisory-cases/${foreign.id}/status`, 403, { status: 'UNDER_REVIEW' });
    }
    const contact = await call(T.FARMER_SUPPORT, 'GET', '/district-ops/support-tickets?pageSize=1');
    const tk = contact.data?.[0];
    if (tk) await expect('FARMER_SUPPORT', 'POST', `/district-ops/support-tickets/${tk.id}/notes`, 422, { note: 'Called the farmer', channel: 'VOICE_CALL' });

    // ------------------------------------------------------------ cross-district isolation
    section('District isolation (second district, TEST environment)');
    await p.geoDistrict.upsert({
      where: { id: 'TG-ITEST' }, update: {},
      create: { id: 'TG-ITEST', code: 'TG-ITEST', name: 'Integration Test District', stateId: 'TG', operationalStatus: 'PLANNED', sourceReference: 'integration-test' },
    });
    await p.geoMandal.upsert({ where: { id: 'TG-ITEST-M1' }, update: {}, create: { id: 'TG-ITEST-M1', code: 'TG-ITEST-M1', name: 'Test Mandal', slug: 'test-mandal', districtId: 'TG-ITEST' } });
    await p.geoVillage.upsert({ where: { id: 'VIL-ITEST-1' }, update: {}, create: { id: 'VIL-ITEST-1', name: 'Test Village', mandalId: 'TG-ITEST-M1', districtId: 'TG-ITEST', codeScheme: 'TEST' } });
    await p.farmer.upsert({
      where: { id: 'itest-farmer-other' }, update: {},
      create: { id: 'itest-farmer-other', firebaseUid: 'itest:other', phoneNumber: 'ITEST-OTHER', name: 'Integration Test Farmer (other district)', districtId: 'TG-ITEST', mandalId: 'TG-ITEST-M1', villageId: 'VIL-ITEST-1', dataEnvironment: 'TEST' },
    });
    await expect('OPERATIONS_MANAGER', 'GET', '/district-ops/farmers?districtId=TG-ITEST', 403, undefined, 'TEST');
    await expect('OPERATIONS_MANAGER', 'GET', '/district-ops/farmers/itest-farmer-other/overview', 404, undefined, 'TEST');
    const opsTest = await call(T.OPERATIONS_MANAGER, 'GET', '/district-ops/farmers', undefined, 'TEST');
    assert(opsTest.status === 200 && !opsTest.data.some((f: any) => f.id === 'itest-farmer-other'), 'Gadwal operations manager never lists the other district');
    await expect('SUPER_ADMIN', 'GET', '/district-ops/farmers/itest-farmer-other/overview', 200, undefined, 'TEST');
    await expect('OPERATIONS_MANAGER', 'GET', '/districts/TG-ITEST', 404);
    await expect('OPERATIONS_MANAGER', 'GET', '/analytics/district-overview?districtId=TG-ITEST', 403, undefined, 'TEST');
    const opsDistricts = (await call(T.OPERATIONS_MANAGER, 'GET', '/districts')).data ?? [];
    assert(opsDistricts.length === 1 && opsDistricts[0].id === 'TG-JGW', 'district list is scoped to assignments');
    const act = await call(T.SUPER_ADMIN, 'PATCH', '/districts/TG-ITEST/status', { operationalStatus: 'ONBOARDING' });
    const act2 = await call(T.SUPER_ADMIN, 'PATCH', '/districts/TG-ITEST/status', { operationalStatus: 'ACTIVE_PILOT' });
    assert(act.status === 200 && act2.status === 422, 'district cannot be activated without staff assignments', { a: act.status, b: act2.status, msg: act2.body?.error?.message });

    // ------------------------------------------------------------ workflow 1: advisory
    section('Workflow: registration → farm → crop cycle → soil → advisory → assignment → visit → recommendation → follow-up');
    const phone = `99999${String(Date.now()).slice(-5)}`;
    const reg = await call(T.SUPER_ADMIN, 'POST', '/farmers', { name: 'Integration Test Farmer', phoneNumber: phone, district: 'Jogulamba Gadwal', state: 'Telangana', languageCode: 'te' }, 'PRODUCTION');
    ids.farmer = reg.data?.id;
    assert(reg.status === 201 && ids.farmer, 'farmer registered', reg.body?.error);
    const P = (role: string, method: string, path: string, body?: unknown) => call(T[role], method, path, body, 'PRODUCTION');
    const farm = await P('OPERATIONS_MANAGER', 'POST', '/district-ops/farms', { farmerId: ids.farmer, name: 'Test plot', villageId: 'VIL-576221', areaAcres: 3.5, irrigationType: 'BOREWELL', soilType: 'RED_LOAM' });
    assert(farm.status === 201 && farm.data.districtId === 'TG-JGW' && farm.data.mandalId === 'TG-JGW-GADWAL' && farm.data.dataEnvironment === 'PRODUCTION', 'farm created with derived mandal & district', farm.body);
    const badCycle = await P('OPERATIONS_MANAGER', 'POST', '/district-ops/crop-cycles', { farmId: farm.data?.id, cropId: 'CROP-COTTON', season: 'KHARIF', year: 2026, sowingDate: '2026-07-10', expectedHarvestDate: '2026-06-01', areaAcres: 2 });
    assert(badCycle.status === 400, 'contradictory crop dates rejected');
    const tooBig = await P('OPERATIONS_MANAGER', 'POST', '/district-ops/crop-cycles', { farmId: farm.data?.id, cropId: 'CROP-COTTON', season: 'KHARIF', year: 2026, areaAcres: 9 });
    assert(tooBig.status === 422, 'crop area larger than farm rejected');
    const cycle = await P('OPERATIONS_MANAGER', 'POST', '/district-ops/crop-cycles', { farmId: farm.data?.id, cropId: 'CROP-COTTON', season: 'KHARIF', year: 2026, sowingDate: '2026-07-01', expectedHarvestDate: '2027-01-10', areaAcres: 3, growthStage: 'FRUITING', status: 'ACTIVE' });
    assert(cycle.status === 201, 'crop cycle created', cycle.body?.error);
    const soil = await P('AGRONOMY_EXPERT', 'POST', '/district-ops/soil-tests', { farmId: farm.data?.id, sampleId: `ITEST-${Date.now()}`, testedAt: '2026-11-20', sampledAt: '2026-11-15', ph: 7.8, nitrogenKgHa: 210 });
    assert(soil.status === 201 && soil.data.labVerified === false, 'soil test recorded, not lab-verified', soil.body?.error);
    const soilDup = await P('AGRONOMY_EXPERT', 'POST', '/district-ops/soil-tests', { farmId: farm.data?.id, sampleId: soil.data?.sampleId });
    assert(soilDup.status === 409, 'duplicate soil sample rejected');
    const adv = await P('FARMER_SUPPORT', 'POST', '/district-ops/advisory-cases', { farmerId: ids.farmer, farmId: farm.data?.id, cropCycleId: cycle.data?.id, category: 'PEST_MANAGEMENT', subject: 'Integration test pest query', priority: 'HIGH' });
    assert(adv.status === 201 && adv.data.status === 'NEW', 'advisory request created', adv.body?.error);
    const advDup = await P('FARMER_SUPPORT', 'POST', '/district-ops/advisory-cases', { farmerId: ids.farmer, farmId: farm.data?.id, category: 'PEST_MANAGEMENT', subject: 'Integration test pest query' });
    assert(advDup.status === 409, 'duplicate submission rejected');
    const earlyResolve = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/status`, { status: 'RESOLVED' });
    assert(earlyResolve.status === 409, 'invalid transition NEW → RESOLVED rejected');
    const assign = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/assign`, { expertId });
    assert(assign.status === 200 && assign.data.status === 'ASSIGNED', 'expert assigned', assign.body?.error);
    const demoExpert = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/assign`, { expertId: 'demo-expert-001' });
    assert(demoExpert.status === 422, 'a demo expert can never be assigned to a production case');
    const visit = await P('OPERATIONS_MANAGER', 'POST', '/district-ops/field-visits', { farmerId: ids.farmer, farmId: farm.data?.id, advisoryCaseId: adv.data?.id, purpose: 'Inspect suspected pest damage', scheduledDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10), assignedExpertId: expertId });
    assert(visit.status === 201 && visit.data.status === 'ASSIGNED', 'field visit scheduled & assigned', visit.body?.error);
    await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/field-visits/${visit.data?.id}`, { status: 'IN_PROGRESS' });
    const noObs = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/field-visits/${visit.data?.id}`, { status: 'COMPLETED' });
    assert(noObs.status === 422, 'visit cannot complete without date & observations');
    const done = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/field-visits/${visit.data?.id}`, { status: 'COMPLETED', actualVisitDate: new Date().toISOString().slice(0, 10), observations: 'Test observations', awaitingExpertFollowUp: true });
    assert(done.status === 200 && done.data.status === 'COMPLETED', 'visit completed with report', done.body?.error);
    const review = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/review`, { expertReview: 'Observed during the field visit (test).', recommendedAction: 'Monitor and re-inspect in a week (test).', followUpDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) });
    assert(review.status === 200 && review.data.status === 'UNDER_REVIEW', 'expert review recorded → UNDER_REVIEW', review.body?.error);
    const confirmNoRef = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/review`, { expertReview: 'Confirmed (test).', recommendedAction: 'Test action.', diagnosisStatus: 'EXPERT_CONFIRMED' });
    assert(confirmNoRef.status === 422, 'confirmed diagnosis requires a supporting reference');
    const doseNoRef = await P('AGRONOMY_EXPERT', 'POST', '/district-ops/recommendations', { farmerId: ids.farmer, advisoryCaseId: adv.data?.id, recommendationType: 'FERTILIZER', recommendationText: 'Test recommendation text', doseText: '10 kg/acre' });
    assert(doseNoRef.status === 422, 'a dose without a source is rejected');
    const reco = await P('AGRONOMY_EXPERT', 'POST', '/district-ops/recommendations', { farmerId: ids.farmer, farmId: farm.data?.id, soilTestId: soil.data?.id, advisoryCaseId: adv.data?.id, recommendationType: 'PEST', recommendationText: 'Integration test recommendation (no dose).', referenceSource: 'Integration test reference' });
    assert(reco.status === 201 && reco.data.approvalStatus === 'DRAFT', 'recommendation drafted', reco.body?.error);
    await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/recommendations/${reco.data?.id}/approval`, { approvalStatus: 'PENDING_APPROVAL' });
    const selfApprove = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/recommendations/${reco.data?.id}/approval`, { approvalStatus: 'APPROVED' });
    assert(selfApprove.status === 403, 'author cannot approve own recommendation (separation of duties)');
    const opsApprove = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/recommendations/${reco.data?.id}/approval`, { approvalStatus: 'APPROVED' });
    assert(opsApprove.status === 403, 'operations manager lacks agriculture.approve');
    const founderApprove = await P('SUPER_ADMIN', 'PATCH', `/district-ops/recommendations/${reco.data?.id}/approval`, { approvalStatus: 'APPROVED' });
    assert(founderApprove.status === 200 && founderApprove.data.approvedById, 'recommendation approved by a second person');
    const resolve = await P('AGRONOMY_EXPERT', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/status`, { status: 'RESOLVED' });
    const close = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/status`, { status: 'CLOSED' });
    const reopen = await P('OPERATIONS_MANAGER', 'PATCH', `/district-ops/advisory-cases/${adv.data?.id}/status`, { status: 'UNDER_REVIEW' });
    assert(resolve.status === 200 && close.status === 200 && reopen.status === 409, 'follow-up: RESOLVED → CLOSED; CLOSED is final');
    const ov360 = (await P('OPERATIONS_MANAGER', 'GET', `/district-ops/farmers/${ids.farmer}/overview`)).data;
    assert(ov360?.farms?.length === 1 && ov360.farms[0].cropCycles.length === 1 && ov360.farms[0].soilTests.length === 1 && ov360.advisoryCases.length === 1 && ov360.fieldVisits.length === 1 && ov360.recommendations.length === 1,
      'farmer 360 links farm, cycle, soil, advisory, visit and recommendation');
    const hist = (await P('OPERATIONS_MANAGER', 'GET', `/district-ops/activity?entityType=advisory_case&entityId=${adv.data?.id}`)).data ?? [];
    assert(hist.length >= 5, 'advisory history captured', hist.length);

    // ------------------------------------------------------------ workflow 2: labour
    section('Workflow: labour request → team assignment → confirmation → completion');
    const team = await P('FIELD_COORDINATOR', 'POST', '/labour-groups', { name: 'Integration Test Team', district: 'Jogulamba Gadwal', workersCount: 6, wageType: 'Daily Wage', leaderName: 'Test Leader', leaderPhone: `98888${String(Date.now()).slice(-5)}` });
    ids.team = team.data?.id;
    assert(team.status === 201, 'labour team registered', team.body?.error);
    const lr = await P('FARMER_SUPPORT', 'POST', '/labour-requests', { farmerId: ids.farmer, taskType: 'HARVESTING', cropType: 'Cotton', labourersRequired: 4, durationDays: 2 });
    assert(lr.status === 201 && lr.data.farmerId === ids.farmer && lr.data.districtId === 'TG-JGW', 'labour request created for the farmer (not the staff member) with district', { s: lr.status, f: lr.data?.farmerId, d: lr.data?.districtId });
    const lrNoFarmer = await P('FARMER_SUPPORT', 'POST', '/labour-requests', { taskType: 'HARVESTING' });
    assert(lrNoFarmer.status === 400, 'staff must name the farmer');
    const early = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/labour-requests/${lr.data?.id}/status`, { status: 'IN_PROGRESS' });
    assert(early.status === 409, 'cannot start before a team is assigned');
    const at = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/labour-requests/${lr.data?.id}/assign-team`, { labourGroupId: ids.team });
    assert(at.status === 200 && at.data.status === 'LABOURERS_ASSIGNED' && at.data.assignedGroupId === ids.team, 'team assigned', at.body?.error);
    const conf = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/labour-requests/${lr.data?.id}/status`, { status: 'IN_PROGRESS' });
    const comp = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/labour-requests/${lr.data?.id}/status`, { status: 'COMPLETED' });
    assert(conf.status === 200 && comp.status === 200 && comp.data.status === 'COMPLETED', 'confirmed → in progress → completed');
    const demoTeam = await p.labourGroup.findFirst({ where: { dataEnvironment: 'DEMO' } });
    const lr2 = await P('FARMER_SUPPORT', 'POST', '/labour-requests', { farmerId: ids.farmer, taskType: 'WEEDING', labourersRequired: 2 });
    const crossEnv = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/labour-requests/${lr2.data?.id}/assign-team`, { labourGroupId: demoTeam.id });
    assert(crossEnv.status === 422, 'a demo labour team can never serve a production request');

    // ------------------------------------------------------------ workflow 3: machinery
    section('Workflow: machinery request → assignment → booking status → completion');
    const mach = await P('FIELD_COORDINATOR', 'POST', '/machinery', { name: 'Integration Test Tractor', category: 'Tractor', district: 'Jogulamba Gadwal', rate: 900, rateUnit: 'per Hour', ownerName: 'Test Owner', ownerPhone: `97777${String(Date.now()).slice(-5)}` });
    ids.machine = mach.data?.id;
    assert(mach.status === 201, 'machinery listing registered', mach.body?.error);
    const bk = await P('FARMER_SUPPORT', 'POST', '/district-ops/machinery-bookings', { farmerId: ids.farmer, farmId: farm.data?.id, machineCategory: 'Tractor', serviceRequired: 'Land preparation (test)', requestedDate: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), durationValue: 4, durationUnit: 'HOURS' });
    assert(bk.status === 201 && bk.data.status === 'REQUESTED', 'machinery booking requested', bk.body?.error);
    const wrongCat = await p.machineryAsset.findFirst({ where: { dataEnvironment: 'PRODUCTION', NOT: { category: 'Tractor' } } });
    if (wrongCat) assert((await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/assign`, { machineryId: wrongCat.id })).status === 422, 'wrong machine category rejected');
    const am = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/assign`, { machineryId: ids.machine });
    assert(am.status === 200 && am.data.status === 'ASSIGNED' && am.data.expectedCost === 3600, 'machine assigned, cost = 4 h × ₹900', am.data);
    const s1 = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/status`, { status: 'CONFIRMED' });
    const s2 = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/status`, { status: 'IN_PROGRESS' });
    const s3 = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/status`, { status: 'COMPLETED' });
    const s4 = await P('FIELD_COORDINATOR', 'PATCH', `/district-ops/machinery-bookings/${bk.data?.id}/status`, { status: 'CANCELLED', cancelReason: 'x' });
    assert(s1.status === 200 && s2.status === 200 && s3.status === 200 && s3.data.completedAt && s4.status === 409, 'CONFIRMED → IN_PROGRESS → COMPLETED; completed is final');
    const dupBk = await P('FARMER_SUPPORT', 'POST', '/district-ops/machinery-bookings', { farmerId: ids.farmer, farmId: farm.data?.id, machineCategory: 'Rotavator', serviceRequired: 'Rotavation (test)', requestedDate: '2020-01-01' });
    assert(dupBk.status === 422, 'past booking date rejected');

    // ------------------------------------------------------------ procurement & demo safety
    section('Procurement workflow & demo safety');
    const listing = await p.agriProductListing.findFirst({ where: { dataEnvironment: 'DEMO', procurementStage: 'SUBMITTED' } });
    if (listing) {
      const skip = await call(T.PROCUREMENT_MANAGER, 'PATCH', `/district-ops/procurement/listings/${listing.id}/stage`, { stage: 'PRICE_DISCUSSION' });
      assert(skip.status === 409, 'procurement stages cannot be skipped');
      const fsApprove = await call(T.FARMER_SUPPORT, 'PATCH', `/district-ops/procurement/listings/${listing.id}/stage`, { stage: 'TEAM_REVIEW' });
      assert(fsApprove.status === 403, 'farmer support cannot move procurement');
      const wrongEnv = await call(T.PROCUREMENT_MANAGER, 'PATCH', `/district-ops/procurement/listings/${listing.id}/stage`, { stage: 'TEAM_REVIEW' }, 'PRODUCTION');
      assert(wrongEnv.status === 404, 'demo listing invisible from the production view');
    }
    const syntheticLab = await p.soilTest.findFirst({ where: { dataEnvironment: 'DEMO', reviewStatus: 'PENDING_REVIEW' } });
    if (syntheticLab) {
      const r = await call(T.AGRONOMY_EXPERT, 'PATCH', `/district-ops/soil-tests/${syntheticLab.id}/review`, { reviewStatus: 'REVIEWED', labVerified: true });
      assert(r.status === 422, 'synthetic soil report can never be marked lab-verified');
    }
    const demoCase = await p.advisoryCase.findFirst({ where: { dataEnvironment: 'DEMO', assignedExpertId: expertId, status: { in: ['ASSIGNED', 'UNDER_REVIEW'] } } });
    if (demoCase) {
      const r = await call(T.AGRONOMY_EXPERT, 'PATCH', `/district-ops/advisory-cases/${demoCase.id}/review`, { expertReview: 'x'.repeat(12), recommendedAction: 'xxxxxx', supportingReference: 'ref', diagnosisStatus: 'EXPERT_CONFIRMED' });
      assert(r.status === 422, 'demo cases cannot carry a confirmed diagnosis');
    }
  } finally {
    // ------------------------------------------------------------ cleanup (only what this test created)
    if (ids.farmer) await p.farmer.delete({ where: { id: ids.farmer } }).catch(() => undefined);
    if (ids.team) await p.labourGroup.delete({ where: { id: ids.team } }).catch(() => undefined);
    if (ids.machine) await p.machineryAsset.delete({ where: { id: ids.machine } }).catch(() => undefined);
    await p.farmer.deleteMany({ where: { id: 'itest-farmer-other' } });
    await p.geoVillage.deleteMany({ where: { id: 'VIL-ITEST-1' } });
    await p.geoMandal.deleteMany({ where: { id: 'TG-ITEST-M1' } });
    await p.districtServiceConfig.deleteMany({ where: { districtId: 'TG-ITEST' } });
    await p.geoDistrict.deleteMany({ where: { id: 'TG-ITEST' } });
    await p.$disconnect();
  }

  console.log(`\n📊 DISTRICT INTEGRATION TESTS: ${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
