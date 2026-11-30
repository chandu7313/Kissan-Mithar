/**
 * District operations — offline tests (no database, no network).
 *   - Official geography master file integrity (shared/geo/jogulamba-gadwal.json)
 *   - District-scope & data-environment helpers
 *   - Gateway route policy for every new endpoint × all ten business roles
 *   - Principal district-scope resolution (founder company-wide, staff assigned, unassigned → none)
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://district_test:district_test@127.0.0.1:1/never_connects';
process.env.DIRECT_URL = process.env.DATABASE_URL;

import fs from 'fs';
import path from 'path';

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
    console.log(`  ❌ ${name}`, detail !== undefined ? JSON.stringify(detail).slice(0, 400) : '');
  }
};
const section = (t: string) => console.log(`\n▶ ${t}`);

async function main() {
  const catalog = await import('../src/rbac/catalog.js');
  const { evaluatePolicy } = await import('../src/rbac/routePolicy.js');
  const { setRbacRepository } = await import('../src/rbac/repository.js');
  const { resolvePrincipal, invalidatePrincipal } = await import('../src/rbac/principal.js');
  const { MemoryRbacRepository } = await import('./support/memoryRbacRepository.js');

  // ---------------------------------------------------------------- geography master
  section('Official geography master (Jogulamba Gadwal)');
  const geo = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../shared/geo/jogulamba-gadwal.json'), 'utf8'));
  const mandals: any[] = geo.mandals;
  const villages = mandals.flatMap((m) => m.villages.map((v: any) => ({ ...v, mandal: m.name })));
  const EXPECTED = ['Alampur', 'Dharoor', 'Gadwal', 'Ghattu', 'Ieeza', 'Itikyal', 'Kaloor Thimmanon Doddi', 'Maldakal', 'Manopad', 'Rajoli', 'Waddepally', 'Undavelli', 'Yerravalli'];
  assert(geo.district.name === 'Jogulamba Gadwal' && geo.district.headquarters === 'Gadwal', 'district name & headquarters');
  assert(geo.district.areaSqKm === 2575.5 && geo.district.publishedRevenueMandals === 13 && geo.district.publishedGramPanchayats === 255, 'published district figures');
  assert(mandals.length === 13 && EXPECTED.every((n) => mandals.some((m) => m.name === n)), 'exactly the 13 canonical mandals', mandals.map((m) => m.name));
  assert(new Set(mandals.map((m) => m.code)).size === 13, 'mandal codes unique');
  assert(villages.length === 203, '203 official villages imported', villages.length);
  assert(new Set(villages.map((v) => v.officialCode)).size === villages.length, 'no duplicate official village codes');
  assert(villages.every((v) => /^\d{6}$/.test(v.officialCode)), 'village codes are 6-digit official codes');
  assert(new Set(villages.map((v) => `${v.mandal}|${v.name.toLowerCase()}`)).size === villages.length, 'no duplicate village names within a mandal');
  const yerr = mandals.find((m) => m.name === 'Yerravalli');
  assert(yerr.villages.length === 0 && yerr.villageListStatus === 'NOT_PUBLISHED_ON_PORTAL', 'Yerravalli has no invented villages');
  assert(geo.discrepancies.length >= 3 && geo.discrepancies.some((d: any) => /12/.test(d.summary)), 'source discrepancies recorded (12 vs 13 mandals)');
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliasOwner = new Map<string, string>();
  let aliasClash = false;
  for (const m of mandals) for (const a of [{ alias: m.name }, ...m.aliases]) {
    const k = norm(a.alias);
    if (aliasOwner.has(k) && aliasOwner.get(k) !== m.code) aliasClash = true;
    aliasOwner.set(k, m.code);
  }
  assert(!aliasClash, 'aliases resolve to exactly one mandal');
  for (const [alias, code] of [['Aiza', 'TG-JGW-IEEZA'], ['KT Doddi', 'TG-JGW-KTDODDI'], ['Dharur', 'TG-JGW-DHAROOR'], ['Undavelly', 'TG-JGW-UNDAVELLI'], ['Yarravally', 'TG-JGW-YERRAVALLI'], ['Itikyala', 'TG-JGW-ITIKYAL'], ['Waddepalle', 'TG-JGW-WADDEPALLY']]) {
    assert(aliasOwner.get(norm(alias)) === code, `alias "${alias}" → ${code}`);
  }
  assert(mandals.every((m) => m.aliases.every((a: any) => a.source)), 'every alias records its source');

  // ---------------------------------------------------------------- helpers
  section('District scope & data environment helpers');
  assert(catalog.parseDistrictScope('*') === '*', 'parse "*" → company-wide');
  assert(JSON.stringify(catalog.parseDistrictScope('TG-JGW,TG-X')) === '["TG-JGW","TG-X"]', 'parse list');
  assert(JSON.stringify(catalog.parseDistrictScope('-')) === '[]' && JSON.stringify(catalog.parseDistrictScope(undefined)) === '[]', 'missing / "-" header → no districts (fail closed)');
  assert(catalog.serializeDistrictScope([]) === '-' && catalog.serializeDistrictScope('*') === '*', 'serialize never produces an empty header');
  assert(catalog.canAccessDistrict(['TG-JGW'], 'TG-JGW') && !catalog.canAccessDistrict(['TG-JGW'], 'TG-OTHER'), 'assigned district only');
  assert(catalog.canAccessDistrict([], null), 'legacy unattributed record stays visible');
  assert(catalog.parseDataEnvironment('demo') === 'DEMO' && catalog.parseDataEnvironment('nonsense') === 'PRODUCTION' && catalog.parseDataEnvironment(undefined) === 'PRODUCTION', 'environment defaults to PRODUCTION');
  assert(catalog.isCompanyWideRole('SUPER_ADMIN') && !catalog.isCompanyWideRole('OPERATIONS_MANAGER') && !catalog.isCompanyWideRole('SYSTEM_ADMIN'), 'only the Founder is company-wide');
  assert(catalog.getPermission('districts.manage')?.founderOnly === true, 'districts.manage is founder-only');
  assert(!catalog.defaultPermissionsForRole('SYSTEM_ADMIN').includes('districts.view'), 'System Admin gets no district business data');

  // ---------------------------------------------------------------- route policy × roles
  section('Gateway route policy — new endpoints × ten roles');
  const perms = (role: string) => new Set(catalog.defaultPermissionsForRole(role));
  const staff = (role: string) => ({ kind: 'staff' as const, permissions: perms(role) });
  const can = (role: string, method: string, p: string, body?: unknown) => evaluatePolicy(method, p, staff(role), body).allowed;
  type Row = [string, string, string[], unknown?];
  const MATRIX: Row[] = [
    ['GET', '/districts', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'PROCUREMENT_MANAGER', 'FARMER_SUPPORT', 'FIELD_COORDINATOR', 'FINANCE_COMPLIANCE', 'BUSINESS_ANALYST']],
    ['POST', '/districts', ['SUPER_ADMIN']],
    ['PATCH', '/districts/TG-JGW/status', ['SUPER_ADMIN']],
    ['PUT', '/districts/TG-JGW/services/PROCUREMENT', ['SUPER_ADMIN']],
    ['POST', '/districts/TG-JGW/staff', ['SUPER_ADMIN']],
    ['GET', '/district-ops/farmers', ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'PROCUREMENT_MANAGER', 'FARMER_SUPPORT', 'FIELD_COORDINATOR', 'BUSINESS_ANALYST']],
    ['POST', '/district-ops/farms', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT']],
    ['GET', '/district-ops/soil-tests', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'BUSINESS_ANALYST']],
    ['PATCH', '/district-ops/soil-tests/x/review', ['SUPER_ADMIN', 'AGRONOMY_EXPERT']],
    ['GET', '/district-ops/advisory-cases', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'FARMER_SUPPORT', 'FIELD_COORDINATOR', 'BUSINESS_ANALYST']],
    ['POST', '/district-ops/advisory-cases', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT']],
    ['PATCH', '/district-ops/advisory-cases/x/assign', ['SUPER_ADMIN', 'OPERATIONS_MANAGER']],
    ['PATCH', '/district-ops/advisory-cases/x/status', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT']],
    ['PATCH', '/district-ops/advisory-cases/x/review', ['SUPER_ADMIN', 'AGRONOMY_EXPERT']],
    ['PATCH', '/district-ops/recommendations/x/approval', ['SUPER_ADMIN', 'AGRONOMY_EXPERT'], { approvalStatus: 'APPROVED' }],
    ['GET', '/district-ops/field-visits', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'FARMER_SUPPORT', 'FIELD_COORDINATOR', 'BUSINESS_ANALYST']],
    ['PATCH', '/district-ops/field-visits/x/assign', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FIELD_COORDINATOR']],
    ['GET', '/district-ops/support-tickets', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT', 'BUSINESS_ANALYST']],
    ['PATCH', '/district-ops/support-tickets/x/status', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT'], { status: 'ESCALATED' }],
    ['PATCH', '/district-ops/support-tickets/x/status', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT'], { status: 'IN_PROGRESS' }],
    ['GET', '/district-ops/machinery-bookings', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FARMER_SUPPORT', 'FIELD_COORDINATOR', 'BUSINESS_ANALYST']],
    ['PATCH', '/district-ops/labour-requests/x/assign-team', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FIELD_COORDINATOR']],
    ['GET', '/district-ops/procurement', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'PROCUREMENT_MANAGER', 'FARMER_SUPPORT', 'BUSINESS_ANALYST']],
    ['PATCH', '/district-ops/procurement/listings/x/stage', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'PROCUREMENT_MANAGER'], { stage: 'COMPLETED' }],
    ['GET', '/district-ops/products', ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'PROCUREMENT_MANAGER', 'BUSINESS_ANALYST']],
  ];
  for (const [method, p, allowed, body] of MATRIX) {
    const wrong = catalog.ROLE_KEYS.filter((role) => can(role, method, p, body) !== allowed.includes(role));
    assert(!wrong.length, `${method} ${p}${body ? ' ' + JSON.stringify(body) : ''}`, { mismatchedRoles: wrong });
  }
  const writes: Array<[string, string, unknown?]> = [
    ['POST', '/district-ops/advisory-cases'], ['PATCH', '/district-ops/advisory-cases/x/status'], ['POST', '/district-ops/field-visits'],
    ['PATCH', '/district-ops/machinery-bookings/x/status'], ['PATCH', '/district-ops/procurement/listings/x/stage', { stage: 'TEAM_REVIEW' }], ['POST', '/districts'],
  ];
  assert(writes.every(([m, p, b]) => !can('BUSINESS_ANALYST', m, p, b)), 'Business Analyst is read-only on every district write');
  assert(['MARKETING_MANAGER', 'SYSTEM_ADMIN', 'FINANCE_COMPLIANCE'].every((r) => !can(r, 'GET', '/district-ops/advisory-cases')), 'Marketing / System Admin / Finance cannot read advisory cases');
  assert(evaluatePolicy('GET', '/district-ops/farmers', { kind: 'farmer', permissions: new Set() }, {}).allowed === false, 'farmers cannot call staff district endpoints');
  assert(evaluatePolicy('GET', '/district-ops/farmers', undefined, {}).status === 401, 'anonymous → 401');
  assert(can('AGRONOMY_EXPERT', 'PATCH', '/district-ops/advisory-cases/x/review', { diagnosisStatus: 'EXPERT_CONFIRMED' }), 'expert may confirm a diagnosis (approve permission)');
  assert(can('FIELD_COORDINATOR', 'PATCH', '/district-ops/procurement/listings/x/stage', { stage: 'TEAM_REVIEW' }) === false, 'field coordinator cannot move procurement');

  // ---------------------------------------------------------------- principal district scope
  section('Principal district scope (resolved from the database, never the client)');
  const repo = new MemoryRbacRepository();
  setRbacRepository(repo);
  repo.addStaff({ id: 'F1', staffRole: 'SUPER_ADMIN', accountType: 'ADMIN' });
  repo.addStaff({ id: 'OPS1', staffRole: 'OPERATIONS_MANAGER', accountType: 'ADMIN' });
  repo.addStaff({ id: 'OPS2', staffRole: 'OPERATIONS_MANAGER', accountType: 'ADMIN' });
  repo.addStaff({ id: 'EXP1', staffRole: 'AGRONOMY_EXPERT', accountType: 'EXPERT' });
  repo.districtAssignments.set('OPS1', ['TG-JGW']);
  repo.districtAssignments.set('EXP1', ['TG-JGW', 'TG-WNP']);
  invalidatePrincipal();
  const f = await resolvePrincipal({ userId: 'F1', role: 'ADMIN' } as any);
  const o1 = await resolvePrincipal({ userId: 'OPS1', role: 'ADMIN' } as any);
  const o2 = await resolvePrincipal({ userId: 'OPS2', role: 'ADMIN' } as any);
  const e1 = await resolvePrincipal({ userId: 'EXP1', role: 'EXPERT' } as any);
  const farmerP = await resolvePrincipal({ userId: 'farmer-1', role: 'FARMER' } as any);
  assert(f.districtScope === '*', 'Founder → company-wide');
  assert(JSON.stringify(o1.districtScope) === '["TG-JGW"]', 'Gadwal operations manager → Gadwal only');
  assert(Array.isArray(o2.districtScope) && o2.districtScope.length === 0, 'unassigned staff → no districts');
  assert(JSON.stringify(e1.districtScope) === '["TG-JGW","TG-WNP"]', 'multi-district expert');
  assert(Array.isArray(farmerP.districtScope) && farmerP.districtScope.length === 0, 'farmer principal has no staff district scope');
  const spoof = await resolvePrincipal({ userId: 'OPS2', role: 'ADMIN', staffRole: 'SUPER_ADMIN', districts: '*' } as any);
  assert(Array.isArray(spoof.districtScope) && spoof.districtScope.length === 0, 'token claims cannot widen district scope');

  console.log(`\n📊 DISTRICT TESTS: ${passed} passed, ${failed} failed`);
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
