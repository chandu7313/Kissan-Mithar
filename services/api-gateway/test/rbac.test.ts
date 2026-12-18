/**
 * Kissan Mithar — RBAC authorization test-suite
 *
 * Runs the real gateway (routes, middleware, policy table, masking, admin &
 * finance services) against an in-memory RBAC repository and a stub upstream
 * microservice. No database or network access beyond 127.0.0.1.
 *
 *   npm run test:rbac
 */
process.env.NODE_ENV = 'test';
// Guarantee the suite can never reach a real database
process.env.DATABASE_URL = 'postgresql://rbac_test:rbac_test@127.0.0.1:1/rbac_test_never_connects';
process.env.DIRECT_URL = process.env.DATABASE_URL;

import http from 'http';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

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

async function listen(handler: http.RequestListener | any) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as any;
  return { server, url: `http://127.0.0.1:${port}` };
}

async function main() {
  const catalog = await import('../src/rbac/catalog.js');
  const { evaluatePolicy, ROUTE_RULES } = await import('../src/rbac/routePolicy.js');
  const { applyFieldPolicies } = await import('../src/rbac/fieldPolicy.js');
  const { setRbacRepository } = await import('../src/rbac/repository.js');
  const { invalidatePrincipal } = await import('../src/rbac/principal.js');
  const { MemoryRbacRepository } = await import('./support/memoryRbacRepository.js');
  const { env } = await import('../src/config/env.js');
  const { createApp } = await import('../src/app.js');

  const {
    RBAC_ROLES,
    ROLE_KEYS,
    ALL_PERMISSION_KEYS,
    FOUNDER_ONLY_PERMISSIONS,
    defaultPermissionsForRole,
    canDelegatePermission,
    navigationFor,
    canOpenTab,
    defaultTabFor,
    isKnownPermission,
  } = catalog;

  // =========================================================================
  section('1. Catalog: every role has an explicit, valid permission set');
  // =========================================================================
  assert(RBAC_ROLES.length === 10 && ROLE_KEYS.length === 10, 'Exactly ten business roles are defined');
  for (const role of RBAC_ROLES) {
    const unknown = role.defaultPermissions.filter((p) => !isKnownPermission(p));
    assert(unknown.length === 0, `${role.key}: all default permissions exist in the catalog`, unknown);
    assert(defaultPermissionsForRole(role.key).length > 0, `${role.key}: explicit non-empty default permissions`);
    assert(canOpenTab(defaultPermissionsForRole(role.key), role.defaultTab), `${role.key}: landing tab '${role.defaultTab}' is permitted`);
  }
  assert(
    defaultPermissionsForRole('SUPER_ADMIN').length === ALL_PERMISSION_KEYS.length,
    'Founder / Super Admin holds every permission'
  );
  for (const role of RBAC_ROLES.filter((r) => r.key !== 'SUPER_ADMIN')) {
    const leaked = defaultPermissionsForRole(role.key).filter((p) => FOUNDER_ONLY_PERMISSIONS.includes(p));
    assert(leaked.length === 0, `${role.key}: holds no founder-only permission`, leaked);
  }

  const ba = defaultPermissionsForRole('BUSINESS_ANALYST');
  const writeActions = /\.(create|edit|delete|approve|reject|assign|publish|manage|configure|update_status|disable|assign_role|settings)$/;
  assert(ba.filter((p) => writeActions.test(p)).length === 0, 'Business Analyst: no create/edit/delete/approve/admin permissions', ba.filter((p) => writeActions.test(p)));
  assert(!ba.some((p) => p.startsWith('pii.')), 'Business Analyst: no personal-data permissions (masked by default)');

  const sys = defaultPermissionsForRole('SYSTEM_ADMIN');
  assert(!sys.some((p) => p.startsWith('finance.')), 'System Admin: no finance permissions');
  assert(!sys.includes('analytics.financial.view') && !sys.includes('pii.financial.view'), 'System Admin: no revenue / bank data');
  assert(!sys.includes('users.assign_role') && !sys.includes('permissions.manage'), 'System Admin: cannot assign roles or manage permissions');
  assert(sys.includes('audit_logs.view') && sys.includes('system.settings') && sys.includes('integrations.manage'), 'System Admin: technical administration');

  const expert = defaultPermissionsForRole('AGRONOMY_EXPERT');
  assert(!expert.some((p) => p.startsWith('finance.') || p.startsWith('users.') || p.startsWith('system.')), 'Agriculture Expert: no finance/user/system permissions');
  assert(['agriculture.create', 'agriculture.approve', 'km360.recommendations.review'].every((p) => expert.includes(p)), 'Agriculture Expert: recommendations & AI review');
  const support = defaultPermissionsForRole('FARMER_SUPPORT');
  assert(support.includes('pii.contact.view') && !support.includes('pii.financial.view'), 'Farmer Support: contact details yes, bank data no');
  assert(!support.includes('procurement.approve') && !support.some((p) => p.startsWith('finance.')), 'Farmer Support: no procurement approval / finance');
  const mkt = defaultPermissionsForRole('MARKETING_MANAGER');
  assert(mkt.includes('marketing.publish') && !mkt.includes('farmers.view') && !mkt.some((p) => p.startsWith('pii.')), 'Marketing: publish, minimal personal data');
  const fin = defaultPermissionsForRole('FINANCE_COMPLIANCE');
  assert(['finance.approve', 'finance.export'].every((p) => fin.includes(p)) && !fin.includes('users.view'), 'Finance: approve/export, no user admin');
  const proc = defaultPermissionsForRole('PROCUREMENT_MANAGER');
  assert(proc.includes('procurement.approve') && !proc.includes('finance.view') && !proc.includes('users.view'), 'Procurement: approvals, no finance admin / users');
  const field = defaultPermissionsForRole('FIELD_COORDINATOR');
  assert(field.includes('field_services.assign') && field.includes('pii.location.view') && !field.some((p) => p.startsWith('finance.')), 'Field Services: assign + location, no finance');

  section('1b. Delegation guard-rails');
  const founderPerms = defaultPermissionsForRole('SUPER_ADMIN');
  assert(canDelegatePermission(founderPerms, 'BUSINESS_ANALYST', 'farmers.export').allowed, 'Founder can grant farmers.export to Business Analyst');
  assert(!canDelegatePermission(founderPerms, 'SUPER_ADMIN', 'farmers.view').allowed, 'Founder role permissions are immutable');
  assert(!canDelegatePermission(founderPerms, 'SYSTEM_ADMIN', 'users.assign_role').allowed, 'Founder-only permission cannot be delegated');
  assert(!canDelegatePermission(sys, 'FARMER_SUPPORT', 'audit_logs.view').allowed, 'System Admin cannot change permissions (no permissions.manage)');
  assert(!canDelegatePermission(['permissions.manage'], 'FARMER_SUPPORT', 'finance.view').allowed, 'Cannot delegate a permission the actor does not hold');

  section('1c. Navigation is generated from permissions');
  const navIds = (role: string) => navigationFor(defaultPermissionsForRole(role)).map((n) => n.id);
  assert(navIds('SUPER_ADMIN').includes('access-control') && navIds('SUPER_ADMIN').includes('finance'), 'Founder sees Finance and Administration', navIds('SUPER_ADMIN'));
  assert(
    ['dashboard', 'farmers', 'requests', 'consultations'].every((id) => navIds('AGRONOMY_EXPERT').includes(id)) &&
      !navIds('AGRONOMY_EXPERT').includes('finance') && !navIds('AGRONOMY_EXPERT').includes('access-control'),
    'Agriculture Expert: Dashboard, Farmers, Agriculture, Consultations — no Finance/Admin',
    navIds('AGRONOMY_EXPERT')
  );
  assert(navIds('PROCUREMENT_MANAGER').includes('agri-bazaar') && !navIds('PROCUREMENT_MANAGER').includes('labour'), 'Procurement: Agri Bazaar, no field services', navIds('PROCUREMENT_MANAGER'));
  assert(!navIds('MARKETING_MANAGER').includes('farmers') && navIds('MARKETING_MANAGER').includes('notifications'), 'Marketing: broadcast, no farmer directory', navIds('MARKETING_MANAGER'));
  assert(!navIds('SYSTEM_ADMIN').includes('finance') && navIds('SYSTEM_ADMIN').includes('system'), 'System Admin: System & Audits, no Finance', navIds('SYSTEM_ADMIN'));
  assert(!navIds('BUSINESS_ANALYST').includes('access-control') && navIds('BUSINESS_ANALYST').includes('reports'), 'Business Analyst: Reports, no administration', navIds('BUSINESS_ANALYST'));
  assert(!canOpenTab(defaultPermissionsForRole('FARMER_SUPPORT'), 'access-control'), 'Direct tab access: Farmer Support cannot open Access Control');
  assert(defaultTabFor('UNKNOWN', []) === null, 'No permissions → no landing tab');

  // =========================================================================
  section('2. Route policy (pure evaluation)');
  // =========================================================================
  const P = (role: string) => ({ kind: 'staff' as const, permissions: new Set(defaultPermissionsForRole(role)) });
  const farmer = { kind: 'farmer' as const, permissions: new Set<string>() };
  const cases: Array<[string, any, string, string, any, boolean]> = [
    ['Business Analyst → DELETE farmer', P('BUSINESS_ANALYST'), 'DELETE', '/farmers/f1', {}, false],
    ['Business Analyst → change procurement status', P('BUSINESS_ANALYST'), 'PATCH', '/agri-bazaar/requests/r1/status', { status: 'UNDER_REVIEW' }, false],
    ['Business Analyst → view analytics', P('BUSINESS_ANALYST'), 'GET', '/analytics/executive-summary', {}, true],
    ['Agriculture Expert → marketing stats', P('AGRONOMY_EXPERT'), 'GET', '/notifications/admin-stats', {}, false],
    ['Agriculture Expert → issue fertilizer plan', P('AGRONOMY_EXPERT'), 'POST', '/fertilizer-requests/x/plan', {}, true],
    ['Marketing → publish broadcast', P('MARKETING_MANAGER'), 'POST', '/notifications/admin-broadcast', {}, true],
    ['Marketing → farmer directory', P('MARKETING_MANAGER'), 'GET', '/farmers', {}, false],
    ['Farmer Support → view farmers', P('FARMER_SUPPORT'), 'GET', '/farmers', {}, true],
    ['Farmer Support → approve procurement (DELIVERED)', P('FARMER_SUPPORT'), 'PATCH', '/agri-bazaar/requests/r1/status', { status: 'DELIVERED' }, false],
    ['Procurement → mark DELIVERED', P('PROCUREMENT_MANAGER'), 'PATCH', '/agri-bazaar/requests/r1/status', { status: 'DELIVERED' }, true],
    ['Procurement → assign labour', P('PROCUREMENT_MANAGER'), 'POST', '/labour-requests/l1/assign', {}, false],
    ['Field Services → assign labour', P('FIELD_COORDINATOR'), 'POST', '/labour-requests/l1/assign', {}, true],
    ['Field Services → edit farmer', P('FIELD_COORDINATOR'), 'PATCH', '/farmers/f1', {}, false],
    ['Finance → farmers', P('FINANCE_COMPLIANCE'), 'GET', '/farmers', {}, false],
    ['Operations → accept partnership', P('OPERATIONS_MANAGER'), 'PATCH', '/admin/collaborations/c1/review-status', { targetStatus: 'ACCEPTED' }, true],
    ['Business Analyst → accept partnership', P('BUSINESS_ANALYST'), 'PATCH', '/admin/collaborations/c1/review-status', { targetStatus: 'ACCEPTED' }, false],
    ['System Admin → read-only farmers', P('SYSTEM_ADMIN'), 'GET', '/farmers', {}, true],
    ['System Admin → edit farmer', P('SYSTEM_ADMIN'), 'PATCH', '/farmers/f1', {}, false],
    ['Staff → unknown endpoint is denied by default', P('SUPER_ADMIN'), 'POST', '/totally-unknown', {}, false],
    ['Farmer → own profile', farmer, 'GET', '/farmers/me', {}, true],
    ['Farmer → farmer directory', farmer, 'GET', '/farmers', {}, false],
    ['Farmer → admin collaborations', farmer, 'GET', '/admin/collaborations', {}, false],
    ['Anonymous → public mandi prices', undefined, 'GET', '/mandi-prices', {}, true],
    ['Anonymous → farmer directory', undefined, 'GET', '/farmers', {}, false],
    ['Farmer → save own farm records', farmer, 'PUT', '/farm-records/me', {}, true],
    ['Farmer → read own farm records', farmer, 'GET', '/farm-records/me', {}, true],
    ['Farmer → farm records summary', farmer, 'GET', '/farm-records/summary', {}, false],
    ["Farmer → another farmer's farm records", farmer, 'GET', '/farm-records/farmers/f2', {}, false],
    ['Anonymous → farm records', undefined, 'PUT', '/farm-records/me', {}, false],
    ['Farmer Support → farm records summary', P('FARMER_SUPPORT'), 'GET', '/farm-records/summary', {}, true],
    ["Farmer Support → a farmer's farm records", P('FARMER_SUPPORT'), 'GET', '/farm-records/farmers/f1', {}, true],
    ['Marketing → farm records (no farmer view)', P('MARKETING_MANAGER'), 'GET', '/farm-records/summary', {}, false],
    ['Finance → farm records list', P('FINANCE_COMPLIANCE'), 'GET', '/farm-records/farmers', {}, false],
    ['Staff → write a farm record book', P('SUPER_ADMIN'), 'PUT', '/farm-records/me', {}, false],
    // The app renews its session and logs out with the refresh token, even after the access token expired.
    ['Anonymous → renew app session', undefined, 'POST', '/auth/refresh', {}, true],
    ['Anonymous → log out with refresh token', undefined, 'POST', '/auth/logout', {}, true],
    ['Farmer → renew app session', farmer, 'POST', '/auth/refresh', {}, true],
    // Onboarding: name and guide voice cost AI credits, so only signed-in farmers may call them.
    ['Anonymous → spoken name', undefined, 'POST', '/ai/name', {}, false],
    ['Farmer → spoken name', farmer, 'POST', '/ai/name', {}, true],
    ['Staff → spoken name', P('SUPER_ADMIN'), 'POST', '/ai/name', {}, false],
    ['Anonymous → guide voice', undefined, 'POST', '/ai/voice/say', {}, false],
    ['Farmer → guide voice', farmer, 'POST', '/ai/voice/say', {}, true],
    ['Anonymous → approved voice clip list', undefined, 'GET', '/ai/voice/manifest', {}, true],
    ['Anonymous → approved voice clip', undefined, 'GET', `/ai/voice/clips/${'a'.repeat(64)}`, {}, true],
    ['Anonymous → voice review list', undefined, 'GET', '/ai/voice/review', {}, false],
    ['Farmer → voice review list', farmer, 'GET', '/ai/voice/review', {}, false],
    ['Farmer → approve a clip', farmer, 'PUT', '/ai/voice/review/otp.prompt.te', {}, false],
    ['Super Admin → voice review list', P('SUPER_ADMIN'), 'GET', '/ai/voice/review', {}, true],
    ['Super Admin → unapproved clip audio', P('SUPER_ADMIN'), 'GET', `/ai/voice/review/clips/${'a'.repeat(64)}`, {}, true],
    ['Super Admin → approve a clip', P('SUPER_ADMIN'), 'PUT', '/ai/voice/review/otp.prompt.te', {}, true],
    ['Operations → approve a clip (not granted by default)', P('OPERATIONS_MANAGER'), 'PUT', '/ai/voice/review/otp.prompt.te', {}, false],
    ['Farmer → own name greeting', farmer, 'POST', '/ai/voice/greeting', {}, true],
    ['Farmer → delete own name greeting', farmer, 'DELETE', '/ai/voice/greeting', {}, true],
    ['Anonymous → name greeting', undefined, 'POST', '/ai/voice/greeting', {}, false],
    ['Staff → name greeting', P('SUPER_ADMIN'), 'POST', '/ai/voice/greeting', {}, false],
    ['Farmer → read own onboarding', farmer, 'GET', '/farmers/me/onboarding', {}, true],
    ['Farmer → save own onboarding', farmer, 'PUT', '/farmers/me/onboarding', {}, true],
    ['Anonymous → save onboarding', undefined, 'PUT', '/farmers/me/onboarding', {}, false],
    ['Farmer → own location', farmer, 'PUT', '/farmers/me/location', {}, true],
    ['Anonymous → own location', undefined, 'PUT', '/farmers/me/location', {}, false],
    ['Staff → location as "me"', P('SUPER_ADMIN'), 'PUT', '/farmers/me/location', {}, false],
    ['Farmer → GPS lookup', farmer, 'POST', '/geo/locate', {}, true],
    ['Anonymous → GPS lookup', undefined, 'POST', '/geo/locate', {}, false],
    ['Farmer → change another farmer\'s location', farmer, 'PUT', '/farmers/f1/location', {}, false],
    ['Business Analyst → change a farmer\'s location', P('BUSINESS_ANALYST'), 'PUT', '/farmers/f1/location', {}, false],
    ['Super Admin → change a farmer\'s location', P('SUPER_ADMIN'), 'PUT', '/farmers/f1/location', {}, true],
    ['Farmer → location history', farmer, 'GET', '/farmers/f1/location-history', {}, false],
    ['Super Admin → location history', P('SUPER_ADMIN'), 'GET', '/farmers/f1/location-history', {}, true],
    ['Staff → save a farmer\'s onboarding as "me"', P('SUPER_ADMIN'), 'PUT', '/farmers/me/onboarding', {}, false],
    // KM 360 chat stays open to guests.
    ['Anonymous → KM 360 chat', undefined, 'POST', '/ai/chat', {}, true],
  ];
  for (const [name, principal, method, path, body, expected] of cases) {
    const d = evaluatePolicy(method, path, principal, body);
    assert(d.allowed === expected, `${name}: ${expected ? 'ALLOW' : 'DENY'}`, d);
  }
  const frRule = evaluatePolicy('GET', '/farm-records/farmers/f1', P('FARMER_SUPPORT'), {}).rule;
  assert(frRule?.audit?.action === 'FARM_RECORDS_VIEWED' && frRule.audit.idGroup === 1, "Viewing one farmer's farm records is audited", frRule);
  const editOnly = { kind: 'staff' as const, permissions: new Set(['procurement.view', 'procurement.edit']) };
  assert(evaluatePolicy('PATCH', '/agri-bazaar/requests/r/status', editOnly, { status: 'SOURCING_IN_PROGRESS' }).allowed, 'procurement.edit can progress sourcing');
  assert(!evaluatePolicy('PATCH', '/agri-bazaar/requests/r/status', editOnly, { status: 'CANCELLED' }).allowed, 'procurement.edit alone cannot cancel (needs procurement.approve)');
  const unreachable = ROUTE_RULES.filter((r) => Array.isArray(r.staff)).flatMap((r) => (r.staff as string[]).filter((p) => !isKnownPermission(p)));
  assert(unreachable.length === 0, 'Every route rule references known permissions', unreachable);

  section('2b. Field-level protection');
  const sample = {
    data: [{ name: 'Ravi', phoneNumber: '+919812345678', email: 'ravi@x.in', bankAccountNumber: '1234', ifscCode: 'SBIN0', gps: { latitude: 17.4, longitude: 78.4, village: 'Kothur' } }],
  };
  const baView: any = applyFieldPolicies(sample, new Set(ba));
  assert(baView.data[0].name === 'Ravi', 'Analyst: farmer name visible');
  assert(baView.data[0].phoneNumber === '••••••5678' && baView.data[0].email.startsWith('r•••@'), 'Analyst: phone & email masked', baView.data[0]);
  assert(!('bankAccountNumber' in baView.data[0]) && !('ifscCode' in baView.data[0]), 'Analyst: bank details removed');
  assert(baView.data[0].gps.village === 'Kothur' && !('latitude' in baView.data[0].gps), 'Analyst: precise GPS removed, village kept');
  const opsView: any = applyFieldPolicies(sample, new Set(defaultPermissionsForRole('OPERATIONS_MANAGER')));
  assert(opsView.data[0].phoneNumber === '+919812345678' && opsView.data[0].gps.latitude === 17.4, 'Operations: contact & location visible');
  assert(!('bankAccountNumber' in opsView.data[0]), 'Operations: bank details still forbidden');
  const founderView: any = applyFieldPolicies(sample, new Set(founderPerms));
  assert(founderView.data[0].bankAccountNumber === '1234', 'Founder: full record');
  assert((sample.data[0] as any).bankAccountNumber === '1234', 'Redaction does not mutate the source object');

  // =========================================================================
  section('3. Gateway HTTP enforcement (in-memory RBAC store + stub upstream)');
  // =========================================================================
  const repo = new MemoryRbacRepository();
  setRbacRepository(repo);
  const seed: Array<[string, string, 'ADMIN' | 'EXPERT']> = [
    ['founder', 'SUPER_ADMIN', 'ADMIN'],
    ['sysadmin', 'SYSTEM_ADMIN', 'ADMIN'],
    ['ops', 'OPERATIONS_MANAGER', 'ADMIN'],
    ['expert', 'AGRONOMY_EXPERT', 'EXPERT'],
    ['expert2', 'AGRONOMY_EXPERT', 'EXPERT'],
    ['procurement', 'PROCUREMENT_MANAGER', 'ADMIN'],
    ['support', 'FARMER_SUPPORT', 'ADMIN'],
    ['fieldmgr', 'FIELD_COORDINATOR', 'ADMIN'],
    ['finance', 'FINANCE_COMPLIANCE', 'ADMIN'],
    ['finance2', 'FINANCE_COMPLIANCE', 'ADMIN'],
    ['marketing', 'MARKETING_MANAGER', 'ADMIN'],
    ['analyst', 'BUSINESS_ANALYST', 'ADMIN'],
  ];
  for (const [id, staffRole, accountType] of seed) repo.addStaff({ id, staffRole, accountType });
  repo.addStaff({ id: 'disabled', staffRole: 'OPERATIONS_MANAGER', accountType: 'ADMIN', isActive: false });
  repo.assignments.set('orchard_request:o-mine', 'expert');
  repo.assignments.set('orchard_request:o-other', 'expert2');
  repo.assignments.set('orchard_request:o-open', null);
  repo.transactions.set('tx1', { id: 'tx1', orderId: 'ord1', orderNumber: 'KM-1', amount: 1200, gateway: 'UPI', status: 'PENDING', transactionRef: 'ref1', rawResponse: { upiId: 'x@upi' }, createdAt: new Date() });

  let lastUpstream: any = null;
  const upstream = await listen((req: http.IncomingMessage, res: http.ServerResponse) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      lastUpstream = { method: req.method, url: req.url, headers: req.headers, body: raw };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: sample.data }));
    });
  });
  env.IDENTITY_SERVICE_URL = upstream.url;
  env.FIELD_SERVICE_URL = upstream.url;
  env.MARKETPLACE_SERVICE_URL = upstream.url;
  env.AI_SERVICE_URL = upstream.url;
  env.NOTIFICATION_SERVICE_URL = upstream.url;
  env.ANALYTICS_SERVICE_URL = upstream.url;
  env.MEDIA_SERVICE_URL = upstream.url;

  const gateway = await listen(createApp());
  const roleOf = (id: string) => repo.staff.get(id)?.staffRole ?? undefined;
  const token = (id: string, opts: { role?: string; staffRole?: string; expiresIn?: string | number; secret?: string } = {}) =>
    jwt.sign(
      { userId: id, role: opts.role ?? (repo.staff.get(id)?.accountType || 'FARMER'), staffRole: opts.staffRole ?? roleOf(id) },
      opts.secret ?? env.JWT_SECRET,
      { expiresIn: (opts.expiresIn ?? '1h') as any }
    );
  const call = async (method: string, path: string, who?: string | null, body?: unknown, extraHeaders: Record<string, string> = {}, rawToken?: string) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...extraHeaders };
    const t = rawToken ?? (who ? token(who) : null);
    if (t) headers.authorization = `Bearer ${t}`;
    const res = await fetch(`${gateway.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON */
    }
    return { status: res.status, json };
  };

  try {
    section('3a. Authentication');
    assert((await call('GET', '/access/me')).status === 401, 'Unauthenticated → /access/me 401');
    assert((await call('GET', '/farmers')).status === 401, 'Unauthenticated → protected proxied API 401');
    assert((await call('GET', '/admin/rbac/roles')).status === 401, 'Unauthenticated → admin API 401');
    assert((await call('GET', '/access/me', null, undefined, {}, token('ops', { expiresIn: -10 }))).status === 401, 'Expired token → 401');
    assert((await call('GET', '/access/me', null, undefined, {}, token('ops', { secret: 'forged-secret-forged-secret-123456' }))).status === 401, 'Forged signature → 401');
    assert((await call('GET', '/access/me', 'disabled')).status === 403, 'Disabled account → 403 even with a valid token');
    assert((await call('GET', '/access/me', null, undefined, {}, token('ghost', { role: 'ADMIN', staffRole: 'SUPER_ADMIN' }))).status === 401, 'Deleted / unknown staff account → 401');

    section('3b. Each role receives exactly its permission profile');
    for (const [id, roleKey] of seed) {
      const me = await call('GET', '/access/me', id);
      const expected = defaultPermissionsForRole(roleKey);
      const got: string[] = me.json?.data?.permissions ?? [];
      assert(me.status === 200 && got.length === expected.length && expected.every((p) => got.includes(p)), `${roleKey} (${id}): /access/me matches the matrix`);
    }

    section('3c. Positive & negative module access per role');
    const matrix: Array<[string, string, string, unknown, number]> = [
      ['founder', 'GET', '/admin/rbac/roles', undefined, 200],
      ['founder', 'GET', '/admin/finance/transactions', undefined, 200],
      ['sysadmin', 'GET', '/admin/rbac/users', undefined, 200],
      ['sysadmin', 'GET', '/admin/rbac/audit', undefined, 200],
      ['sysadmin', 'GET', '/admin/finance/transactions', undefined, 403],
      ['ops', 'GET', '/farmers', undefined, 200],
      ['ops', 'POST', '/labour-requests/l1/assign', {}, 200],
      ['ops', 'GET', '/admin/rbac/users', undefined, 403],
      ['ops', 'GET', '/admin/finance/summary', undefined, 403],
      ['expert', 'GET', '/orchard-requests', undefined, 200],
      ['expert', 'GET', '/admin/finance/transactions', undefined, 403],
      ['procurement', 'PATCH', '/agri-bazaar/requests/r1/status', { status: 'DELIVERED' }, 200],
      ['procurement', 'GET', '/admin/rbac/users', undefined, 403],
      ['support', 'GET', '/farmers', undefined, 200],
      ['support', 'PUT', '/admin/rbac/roles/BUSINESS_ANALYST/permissions', { permissions: ['users.view'] }, 403],
      ['fieldmgr', 'PATCH', '/labour-requests/l1/status', { status: 'ASSIGNED' }, 200],
      ['fieldmgr', 'GET', '/admin/finance/summary', undefined, 403],
      ['finance', 'GET', '/admin/finance/summary', undefined, 200],
      ['finance', 'GET', '/admin/rbac/users', undefined, 403],
      ['marketing', 'POST', '/notifications/admin-broadcast', { title: 'Kharif' }, 200],
      ['marketing', 'GET', '/admin/finance/transactions', undefined, 403],
      ['analyst', 'GET', '/analytics/summary', undefined, 200],
      ['analyst', 'DELETE', '/farmers/f1', undefined, 403],
      ['analyst', 'GET', '/admin/rbac/audit', undefined, 403],
    ];
    for (const [who, method, path, body, expected] of matrix) {
      const r = await call(method, path, who, body);
      assert(r.status === expected, `${roleOf(who)} → ${method} ${path}: ${expected}`, { got: r.status, body: r.json });
    }

    section('3d. Field-level protection through the gateway');
    const baFarmers = await call('GET', '/farmers', 'analyst');
    const row = baFarmers.json?.data?.[0] ?? {};
    assert(baFarmers.status === 200 && row.phoneNumber === '••••••5678' && !('bankAccountNumber' in row) && !('latitude' in (row.gps ?? {})), 'Analyst gets masked / stripped farmer data', row);
    const supportRow = (await call('GET', '/farmers', 'support')).json?.data?.[0] ?? {};
    assert(supportRow.phoneNumber === '+919812345678' && !('bankAccountNumber' in supportRow), 'Farmer Support sees contact but not bank details', supportRow);
    const finTx = (await call('GET', '/admin/finance/transactions', 'finance')).json?.data?.[0] ?? {};
    assert(finTx.rawResponse?.upiId === 'x@upi', 'Finance sees payment payload (pii.financial.view)');
    const founderTx = await call('GET', '/admin/finance/transactions', 'founder');
    assert(founderTx.status === 200, 'Founder can read finance transactions');

    section('3e. Trusted identity propagation (no client-supplied roles)');
    await call('GET', '/farmers', 'analyst', undefined, { 'x-user-staff-role': 'SUPER_ADMIN', 'x-user-permissions': 'farmers.delete,users.assign_role' });
    assert(lastUpstream?.headers['x-user-staff-role'] === 'BUSINESS_ANALYST', 'Spoofed x-user-staff-role header is replaced by the DB role');
    assert(!String(lastUpstream?.headers['x-user-permissions']).includes('users.assign_role'), 'Spoofed x-user-permissions header is ignored');
    const elevatedClaim = await call('GET', '/admin/rbac/roles', null, undefined, {}, token('analyst', { staffRole: 'SUPER_ADMIN' }));
    assert(elevatedClaim.status === 403, 'Token claiming SUPER_ADMIN for an analyst account is ignored (DB role wins)');
    const claimMe = await call('GET', '/access/me', null, undefined, {}, token('analyst', { staffRole: 'SUPER_ADMIN' }));
    assert(claimMe.json?.data?.roleKey === 'BUSINESS_ANALYST' && claimMe.json?.data?.roleChangedSinceLogin === true, 'Role mismatch is reported to the client for re-sync');
    const bodyClaim = await call('DELETE', '/farmers/f1', 'analyst', { role: 'SUPER_ADMIN', permissions: ['farmers.delete'] });
    assert(bodyClaim.status === 403, 'Request-body role / permissions are ignored');

    section('3f. Privilege escalation attempts');
    assert((await call('PATCH', '/admin/rbac/users/sysadmin/role', 'sysadmin', { roleKey: 'SUPER_ADMIN' })).status === 403, 'System Admin → assign self Super Admin: DENY');
    assert((await call('PATCH', '/admin/rbac/users/ops/role', 'ops', { roleKey: 'SUPER_ADMIN' })).status === 403, 'Normal user → assign self Super Admin: DENY');
    const farmerToken = jwt.sign({ userId: 'farmer-1', role: 'FARMER' }, env.JWT_SECRET, { expiresIn: '1h' });
    assert((await call('PATCH', '/admin/rbac/users/farmer-1/role', null, { roleKey: 'SUPER_ADMIN' }, {}, farmerToken)).status === 403, 'Farmer → assign self Super Admin: DENY');
    assert((await call('GET', '/farmers/me', null, undefined, {}, farmerToken)).status === 200, 'Farmer can still reach their own profile');
    assert((await call('PATCH', '/admin/rbac/users/founder/role', 'founder', { roleKey: 'SYSTEM_ADMIN' })).status === 403, 'Founder cannot self-demote');
    assert((await call('PATCH', '/admin/rbac/users/founder/status', 'founder', { isActive: false })).status === 403, 'Founder cannot deactivate own account');
    assert((await call('PATCH', '/admin/rbac/users/founder/status', 'sysadmin', { isActive: false })).status === 403, 'System Admin cannot deactivate the Founder');
    assert((await call('PUT', '/admin/rbac/roles/SUPER_ADMIN/permissions', 'founder', { permissions: [] })).status === 403, 'Founder / Super Admin role is immutable');
    assert((await call('PUT', '/admin/rbac/roles/OPERATIONS_MANAGER/permissions', 'founder', { permissions: [...defaultPermissionsForRole('OPERATIONS_MANAGER'), 'users.assign_role'] })).status === 403, 'Founder-only permission cannot be delegated');
    assert((await call('PATCH', '/admin/rbac/users/expert/role', 'founder', { roleKey: 'FINANCE_COMPLIANCE' })).status === 400, 'Role must match the account type');

    repo.addStaff({ id: 'founder2', staffRole: 'SUPER_ADMIN', accountType: 'ADMIN' });
    assert((await call('PATCH', '/admin/rbac/users/founder2/status', 'founder', { isActive: false })).status === 200, 'Founder can deactivate a second Founder');
    repo.staff.get('founder2')!.isActive = true;
    repo.staff.get('founder')!.isActive = false;
    invalidatePrincipal();
    const lastFounder = await call('PATCH', '/admin/rbac/users/founder2/role', 'founder2', { roleKey: 'OPERATIONS_MANAGER' });
    assert(lastFounder.status === 403, 'Last active Founder cannot self-demote');
    repo.staff.get('founder')!.isActive = true;
    repo.staff.get('founder2')!.isActive = false;
    invalidatePrincipal();
    assert((await call('GET', '/access/me', 'founder2')).status === 403, 'Deactivated Founder cannot act at all');

    // Backstop: even an actor holding role-assignment authority cannot demote or
    // deactivate the LAST active Founder (only `founder` is active now).
    const { RbacAdminService } = await import('../src/services/rbacAdmin.service.js');
    const syntheticActor: any = { kind: 'staff', userId: 'break-glass', roleKey: 'SUPER_ADMIN', permissions: new Set(founderPerms) };
    const noAudit = async () => undefined;
    const lastDemote = await RbacAdminService.changeUserRole(syntheticActor, 'founder', 'OPERATIONS_MANAGER', noAudit).then(() => 200, (e: any) => e.statusCode);
    assert(lastDemote === 409, 'Last active Founder cannot be demoted', lastDemote);
    const lastDisable = await RbacAdminService.setUserActive(syntheticActor, 'founder', false, noAudit).then(() => 200, (e: any) => e.statusCode);
    assert(lastDisable === 409, 'Last active Founder cannot be deactivated', lastDisable);
    const lastDelete = await RbacAdminService.guardLegacyAdminMutation(syntheticActor, 'founder', 'delete').then(() => 200, (e: any) => e.statusCode);
    assert(lastDelete === 409, 'Last active Founder cannot be deleted (legacy /admin/users)', lastDelete);
    assert(repo.staff.get('founder')!.staffRole === 'SUPER_ADMIN' && repo.staff.get('founder')!.isActive, 'Founder account unchanged after blocked attempts');

    section('3g. Role assignment, disable/reactivate, permission changes & refresh');
    const change = await call('PATCH', '/admin/rbac/users/support/role', 'founder', { roleKey: 'BUSINESS_ANALYST' });
    assert(change.status === 200 && change.json?.data?.roleKey === 'BUSINESS_ANALYST', 'Founder changes Farmer Support → Business Analyst');
    assert((await call('PATCH', '/farmers/f1', 'support', { name: 'x' })).status === 403, 'Role change takes effect immediately (edit now denied)');
    await call('PATCH', '/admin/rbac/users/support/role', 'founder', { roleKey: 'FARMER_SUPPORT' });
    assert((await call('PATCH', '/admin/rbac/users/support/status', 'sysadmin', { isActive: false })).status === 200, 'System Admin deactivates a staff account');
    assert((await call('GET', '/access/me', 'support')).status === 403, 'Deactivated user is locked out immediately');
    assert((await call('PATCH', '/admin/rbac/users/support/status', 'sysadmin', { isActive: true })).status === 200, 'System Admin reactivates the account');
    assert((await call('GET', '/access/me', 'support')).status === 200, 'Reactivated user regains access');
    assert((await call('PATCH', '/admin/rbac/users/sysadmin/status', 'sysadmin', { isActive: false })).status === 403, 'System Admin cannot deactivate themselves');

    const revoke = await call('PUT', '/admin/rbac/roles/BUSINESS_ANALYST/permissions', 'founder', {
      permissions: defaultPermissionsForRole('BUSINESS_ANALYST').filter((p) => p !== 'farmers.view'),
    });
    assert(revoke.status === 200 && revoke.json?.data?.removed?.includes('farmers.view'), 'Founder revokes farmers.view from Business Analyst');
    assert((await call('GET', '/farmers', 'analyst')).status === 403, 'Revocation applies on the next request');
    const me = await call('GET', '/access/me', 'analyst');
    assert(!me.json?.data?.navigation?.includes('farmers') && me.json?.data?.permissionSource === 'database', 'Refreshed profile drops the Farmers workspace');
    await call('POST', '/admin/rbac/roles/BUSINESS_ANALYST/reset', 'founder');
    assert((await call('GET', '/farmers', 'analyst')).status === 200, 'Reset restores catalog defaults');

    section('3h. Record-level scope (IDOR)');
    assert((await call('PATCH', '/orchard-requests/o-mine/details', 'expert', {})).status === 200, 'Expert edits an orchard request assigned to them');
    assert((await call('PATCH', '/orchard-requests/o-open/details', 'expert', {})).status === 200, 'Expert picks up an unassigned request');
    assert((await call('PATCH', '/orchard-requests/o-other/details', 'expert', {})).status === 403, 'Expert cannot modify another expert’s request (ID manipulation)');
    assert((await call('PATCH', '/orchard-requests/o-other/details', 'ops', {})).status === 403, 'Operations has no agriculture.edit');
    assert((await call('PATCH', '/orchard-requests/o-other/status', 'founder', { status: 'COMPLETED' })).status === 200, 'Founder (all scope) can approve any orchard plan');

    section('3i. Finance approval workflow & separation of duties');
    const sub = await call('POST', '/admin/finance/transactions/tx1/reconciliations', 'finance', { proposedStatus: 'SUCCESS', note: 'COD collected' });
    assert(sub.status === 201 && sub.json?.data?.status === 'SUBMITTED', 'Finance submits a reconciliation (SUBMITTED)');
    const recId = sub.json?.data?.id;
    assert((await call('POST', '/admin/finance/transactions/tx1/reconciliations', 'finance2', { proposedStatus: 'FAILED' })).status === 409, 'Only one open reconciliation per transaction');
    assert((await call('POST', `/admin/finance/reconciliations/${recId}/approve`, 'finance')).status === 403, 'Submitter cannot approve their own reconciliation (SoD)');
    assert((await call('POST', `/admin/finance/reconciliations/${recId}/approve`, 'analyst')).status === 403, 'Business Analyst cannot approve');
    const approve = await call('POST', `/admin/finance/reconciliations/${recId}/approve`, 'finance2', { note: 'verified' });
    assert(approve.status === 200 && approve.json?.data?.status === 'APPROVED', 'A different finance user approves');
    assert((await call('POST', `/admin/finance/reconciliations/${recId}/reject`, 'founder')).status === 409, 'Decided reconciliation cannot be re-decided');

    section('3j. Audit trail');
    const actions = repo.audit.map((a) => a.action);
    for (const a of ['USER_ROLE_CHANGED', 'USER_DEACTIVATED', 'USER_REACTIVATED', 'ROLE_PERMISSIONS_CHANGED', 'ACCESS_DENIED', 'RECONCILIATION_SUBMITTED', 'RECONCILIATION_APPROVED', 'SOD_VIOLATION_BLOCKED', 'PROCUREMENT_STATUS_CHANGED', 'BROADCAST_PUBLISHED']) {
      assert(actions.includes(a), `Audit records ${a}`);
    }
    const roleAudit = repo.audit.find((a) => a.action === 'USER_ROLE_CHANGED');
    assert(roleAudit?.actorUserId === 'founder' && (roleAudit?.previousValue as any)?.roleKey && (roleAudit?.newValue as any)?.roleKey, 'Audit captures actor, previous and new value');
    assert(!JSON.stringify(repo.audit).match(/eyJhbGci|"password":"[^[]/), 'Audit never stores tokens or passwords');
    assert((await call('DELETE', '/admin/rbac/audit', 'founder')).status === 404, 'No endpoint can delete audit history');
    assert((await call('PATCH', '/admin/rbac/audit', 'founder', {})).status === 404, 'No endpoint can edit audit history');
  } finally {
    gateway.server.close();
    upstream.server.close();
  }

  // =========================================================================
  section('4. Downstream defense in depth');
  // =========================================================================
  // @ts-ignore cross-package import (same pattern as gateway.test.ts)
  const { createApp: createFieldApp } = await import('../../field-service/src/app.js');
  // @ts-ignore
  const { createApp: createIdentityApp } = await import('../../identity-service/src/app.js');
  const fieldApp = await listen(createFieldApp());
  const identityApp = await listen(createIdentityApp());
  try {
    process.env.ENFORCE_GATEWAY_FOR_STAFF = 'true';
    const direct = await fetch(`${fieldApp.url}/api/admin/collaborations/stats`, { headers: { authorization: `Bearer ${token('founder')}` } });
    assert(direct.status === 403, 'Staff token sent directly to a service (bypassing gateway) → 403');
    process.env.ENFORCE_GATEWAY_FOR_STAFF = 'false';

    const ts = String(Date.now());
    const path = '/api/admin/collaborations/stats';
    const sig = crypto.createHmac('sha256', env.INTERNAL_SERVICE_SECRET).update(`api-gateway:${ts}:GET:${path}`).digest('hex');
    const signed = await fetch(`${fieldApp.url}${path}`, {
      headers: {
        'x-service-name': 'api-gateway',
        'x-service-timestamp': ts,
        'x-service-signature': sig,
        'x-user-id': 'marketing',
        'x-user-role': 'ADMIN',
        'x-user-staff-role': 'MARKETING_MANAGER',
        'x-user-permissions': defaultPermissionsForRole('MARKETING_MANAGER').join(','),
      },
    });
    assert(signed.status === 403, 'Field service denies collaborations to Marketing using gateway-resolved permissions');

    const staffVerify = await fetch(`${identityApp.url}/api/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'founder@kissanmithar.in', role: 'ADMIN' }),
    });
    assert(staffVerify.status === 403, 'Identity: /auth/verify can no longer mint a staff session from an email + role');
    const loginVerify = await fetch(`${identityApp.url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'sysadmin@kissanmithar.in', role: 'EXPERT' }),
    });
    assert(loginVerify.status === 403, 'Identity: /auth/login alias is closed for staff too');
    const badExpected = await fetch(`${identityApp.url}/api/auth/login-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.in', password: 'x', expectedRole: 'GOD_MODE' }),
    });
    assert(badExpected.status === 400, 'Identity: unknown expectedRole value is rejected by validation');
  } finally {
    fieldApp.server.close();
    identityApp.server.close();
  }

  console.log(`\n📊 RBAC TESTS: ${passed} passed, ${failed} failed`);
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
