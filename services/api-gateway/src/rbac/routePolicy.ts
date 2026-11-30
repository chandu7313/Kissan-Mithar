import { ScopedResourceType } from './repository.js';

/**
 * Gateway route policy — the single authorization table for every request the
 * API gateway proxies to a downstream microservice.
 *
 * Evaluation (first matching rule wins, top-to-bottom):
 *   anonymous caller → allowed only if `anon`; otherwise 401
 *   farmer           → allowed only if `farmer` (ownership enforced downstream)
 *   staff            → must satisfy `staff` (permission list / 'any' / false)
 *                      plus any `escalate` permissions derived from the body
 *   staff + no matching rule → 403  (DEFAULT DENY for staff)
 *
 * Gateway-native routes (/admin/*, /access/*) use explicit requirePermission
 * middleware instead and are not listed here.
 */

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RouteRule {
  id: string;
  methods: Method[] | '*';
  /** Matched against the path after the API prefix, without query string. */
  pattern: RegExp;
  anon: boolean;
  farmer: boolean;
  /** Staff requirement: list = any-of permissions, 'any' = any active staff, false = staff denied. */
  staff: string[] | 'any' | false;
  /** Additional permissions required when the body requests a privileged transition (e.g. approval). */
  escalate?: (body: any) => { anyOf: string[]; reason: string } | null;
  /** Record-level scope enforced for staff (e.g. Agriculture Expert → assigned records only). */
  scope?: { module: string; resourceType: ScopedResourceType; idGroup: number };
  /** Write an access audit record when the upstream call succeeds. */
  audit?: { action: string; module: string; resourceType: string; idGroup?: number };
}

const ID = '([^/]+)';
const r = (s: string) => new RegExp(`^${s}/?$`);

const PUBLIC = { anon: true, farmer: true, staff: 'any' as const };

const statusIn = (body: any, field: string, values: string[]) =>
  typeof body?.[field] === 'string' && values.includes(String(body[field]).toUpperCase());

/** Mirrors routes shared by two mount points (e.g. /fertilizer-requests and /fertilizer-guide). */
const both = (a: string, b: string) => `(?:${a}|${b})`;

const FERT = both('/fertilizer-requests', '/fertilizer-guide');
const DIS = both('/disease-requests', '/disease-help');
const LAB = both('/labour-requests', '/labour-help');
const COLLAB = both('/collaborations', '/partnerships');
const BAZAAR = both('/agri-bazaar', '/crop-buying-selling');

export const ROUTE_RULES: RouteRule[] = [
  // ---------------------------------------------------------------- identity
  { id: 'auth.audit-logs', methods: ['GET'], pattern: r('/auth/audit-logs'), anon: false, farmer: false, staff: ['audit_logs.view'] },
  { id: 'auth.dev-accounts', methods: ['GET'], pattern: r('/auth/dev-accounts'), ...PUBLIC },
  { id: 'auth.public', methods: '*', pattern: /^\/auth(\/|$)/, ...PUBLIC },

  { id: 'farmers.me', methods: ['GET', 'PATCH'], pattern: r('/farmers/me'), anon: false, farmer: true, staff: false },
  { id: 'farmers.list', methods: ['GET'], pattern: r('/farmers'), anon: false, farmer: false, staff: ['farmers.view'] },
  { id: 'farmers.get', methods: ['GET'], pattern: r(`/farmers/${ID}`), anon: false, farmer: false, staff: ['farmers.view'] },
  {
    id: 'farmers.edit', methods: ['PATCH', 'PUT'], pattern: r(`/farmers/${ID}`), anon: false, farmer: false, staff: ['farmers.edit'],
    audit: { action: 'FARMER_UPDATED', module: 'farmers', resourceType: 'farmer', idGroup: 1 },
  },
  {
    id: 'farmers.delete', methods: ['DELETE'], pattern: r(`/farmers/${ID}`), anon: false, farmer: false, staff: ['farmers.delete'],
    audit: { action: 'FARMER_DELETED', module: 'farmers', resourceType: 'farmer', idGroup: 1 },
  },
  { id: 'devices', methods: '*', pattern: /^\/devices(\/|$)/, anon: false, farmer: true, staff: 'any' },

  // ---------------------------------------------------------------- media
  { id: 'uploads.sign', methods: ['POST'], pattern: r('/uploads/sign'), anon: false, farmer: true, staff: 'any' },
  { id: 'uploads.audio', methods: ['POST'], pattern: r('/uploads/audio'), ...PUBLIC },

  // ---------------------------------------------------------------- notifications / marketing
  { id: 'notifications.admin-stats', methods: ['GET'], pattern: r('/notifications/admin-stats'), anon: false, farmer: false, staff: ['marketing.view'] },
  {
    id: 'notifications.broadcast', methods: ['POST'], pattern: r('/notifications/admin-broadcast'), anon: false, farmer: false, staff: ['marketing.publish'],
    audit: { action: 'BROADCAST_PUBLISHED', module: 'marketing', resourceType: 'broadcast' },
  },
  { id: 'notifications.inbox', methods: ['GET', 'PATCH'], pattern: /^\/notifications(\/|$)/, anon: false, farmer: true, staff: ['notifications.view'] },

  // ---------------------------------------------------------------- experts & consultations
  { id: 'experts.list', methods: ['GET'], pattern: r('/experts'), anon: false, farmer: false, staff: ['experts.view', 'consultations.assign', 'service_requests.assign'] },
  {
    id: 'experts.create', methods: ['POST'], pattern: r('/experts'), anon: false, farmer: false, staff: ['experts.create'],
    audit: { action: 'EXPERT_CREATED', module: 'experts', resourceType: 'expert' },
  },
  { id: 'consultations.book', methods: ['POST'], pattern: r('/consultations'), anon: false, farmer: true, staff: ['consultations.create'] },
  { id: 'consultations.list', methods: ['GET'], pattern: r('/consultations'), anon: false, farmer: true, staff: ['consultations.view'] },
  { id: 'consultations.get', methods: ['GET'], pattern: r(`/consultations/${ID}`), anon: false, farmer: true, staff: ['consultations.view'] },
  {
    id: 'consultations.update', methods: ['PATCH'], pattern: r(`/consultations/${ID}`), anon: false, farmer: false,
    staff: ['consultations.edit', 'consultations.assign'],
    escalate: (b) => (b && 'expertId' in b ? { anyOf: ['consultations.assign'], reason: 'Re-assigning a consultation' } : null),
    scope: { module: 'consultations', resourceType: 'consultation', idGroup: 1 },
    audit: { action: 'CONSULTATION_UPDATED', module: 'consultations', resourceType: 'consultation', idGroup: 1 },
  },

  // ---------------------------------------------------------------- field services (labour & machinery)
  { id: 'labour.catalog', methods: ['GET'], pattern: r(`${LAB}/catalog`), ...PUBLIC },
  { id: 'labour.create', methods: ['POST'], pattern: r(LAB), anon: true, farmer: true, staff: ['field_services.create'] },
  { id: 'labour.list', methods: ['GET'], pattern: r(LAB), anon: false, farmer: true, staff: ['field_services.view'] },
  { id: 'labour.mine', methods: ['GET'], pattern: r(`${LAB}/my-requests`), anon: false, farmer: true, staff: false },
  { id: 'labour.get', methods: ['GET'], pattern: r(`${LAB}/${ID}`), anon: false, farmer: true, staff: ['field_services.view'] },
  {
    id: 'labour.status', methods: ['PATCH'], pattern: r(`${LAB}/${ID}/status`), anon: false, farmer: false, staff: ['field_services.update_status'],
    audit: { action: 'FIELD_REQUEST_STATUS_CHANGED', module: 'field_services', resourceType: 'labour_request', idGroup: 1 },
  },
  {
    id: 'labour.assign', methods: ['POST'], pattern: r(`${LAB}/${ID}/assign`), anon: false, farmer: false, staff: ['field_services.assign'],
    audit: { action: 'FIELD_REQUEST_ASSIGNED', module: 'field_services', resourceType: 'labour_request', idGroup: 1 },
  },
  {
    id: 'labour.allocations', methods: ['POST'], pattern: r(`${LAB}/${ID}/allocations`), anon: false, farmer: false, staff: ['field_services.assign'],
    audit: { action: 'FIELD_ALLOCATION_ADDED', module: 'field_services', resourceType: 'labour_request', idGroup: 1 },
  },
  {
    id: 'labour.allocation.edit', methods: ['PATCH', 'DELETE'], pattern: r(`${LAB}/${ID}/allocations/${ID}`), anon: false, farmer: false,
    staff: ['field_services.assign'],
    audit: { action: 'FIELD_ALLOCATION_CHANGED', module: 'field_services', resourceType: 'labour_request', idGroup: 1 },
  },
  {
    id: 'labour.delete', methods: ['DELETE'], pattern: r(`${LAB}/${ID}`), anon: false, farmer: true, staff: ['field_services.delete'],
    audit: { action: 'FIELD_REQUEST_DELETED', module: 'field_services', resourceType: 'labour_request', idGroup: 1 },
  },

  // ---------------------------------------------------------------- partnerships
  { id: 'collab.submit', methods: ['POST'], pattern: r(COLLAB), ...PUBLIC },
  { id: 'collab.admin.export', methods: ['GET'], pattern: r('/admin/collaborations/export'), anon: false, farmer: false, staff: ['collaborations.export'] },
  { id: 'collab.admin.read', methods: ['GET'], pattern: /^\/admin\/collaborations(\/|$)/, anon: false, farmer: false, staff: ['collaborations.view'] },
  {
    id: 'collab.admin.assign', methods: ['PATCH'], pattern: r(`/admin/collaborations/${ID}/assign`), anon: false, farmer: false, staff: ['collaborations.assign'],
    audit: { action: 'COLLABORATION_REVIEWER_ASSIGNED', module: 'collaborations', resourceType: 'collaboration', idGroup: 1 },
  },
  {
    id: 'collab.admin.verify', methods: ['PATCH'], pattern: r(`/admin/collaborations/${ID}/verify`), anon: false, farmer: false, staff: ['collaborations.edit'],
    audit: { action: 'COLLABORATION_VERIFIED', module: 'collaborations', resourceType: 'collaboration', idGroup: 1 },
  },
  {
    id: 'collab.admin.review', methods: ['PATCH'], pattern: r(`/admin/collaborations/${ID}/review-status`), anon: false, farmer: false,
    staff: ['collaborations.edit'],
    escalate: (b) =>
      statusIn(b, 'targetStatus', ['ACCEPTED', 'REJECTED'])
        ? { anyOf: ['collaborations.approve'], reason: 'Accepting / rejecting a partnership' }
        : null,
    audit: { action: 'COLLABORATION_REVIEW_STATUS_CHANGED', module: 'collaborations', resourceType: 'collaboration', idGroup: 1 },
  },
  { id: 'collab.admin.notes', methods: ['POST'], pattern: r(`/admin/collaborations/${ID}/notes`), anon: false, farmer: false, staff: ['collaborations.edit'] },

  // ---------------------------------------------------------------- marketplace: pricing & commerce
  { id: 'mandi.read', methods: ['GET'], pattern: /^\/mandi-prices(\/|$)/, ...PUBLIC },
  {
    id: 'mandi.publish', methods: ['POST'], pattern: r('/mandi-prices'), anon: false, farmer: false, staff: ['pricing.edit'],
    audit: { action: 'MANDI_PRICE_PUBLISHED', module: 'pricing', resourceType: 'mandi_price' },
  },
  { id: 'commerce.products', methods: ['GET'], pattern: r('/commerce/products'), ...PUBLIC },
  { id: 'commerce.orders', methods: ['GET'], pattern: r('/commerce/orders'), anon: true, farmer: true, staff: ['orders.view'] },
  { id: 'commerce.cart', methods: ['GET', 'POST'], pattern: /^\/commerce\/(cart|cart\/items|checkout)\/?$/, anon: true, farmer: true, staff: false },

  // ---------------------------------------------------------------- marketplace: Agri Bazaar & procurement
  { id: 'bazaar.listing.create', methods: ['POST'], pattern: r(`${BAZAAR}/listings`), anon: true, farmer: true, staff: ['agri_bazaar.create'] },
  { id: 'bazaar.listing.read', methods: ['GET'], pattern: new RegExp(`^${BAZAAR}/listings(/[^/]+)?/?$`), anon: true, farmer: true, staff: ['agri_bazaar.view'] },
  {
    id: 'bazaar.listing.edit', methods: ['PUT', 'PATCH'], pattern: r(`${BAZAAR}/listings/${ID}`), anon: true, farmer: true, staff: ['agri_bazaar.edit'],
    audit: { action: 'LISTING_UPDATED', module: 'agri_bazaar', resourceType: 'listing', idGroup: 1 },
  },
  {
    id: 'bazaar.listing.delete', methods: ['DELETE'], pattern: r(`${BAZAAR}/listings/${ID}`), anon: true, farmer: true, staff: ['agri_bazaar.delete'],
    audit: { action: 'LISTING_DELETED', module: 'agri_bazaar', resourceType: 'listing', idGroup: 1 },
  },
  { id: 'bazaar.request.create', methods: ['POST'], pattern: r(`${BAZAAR}/requests`), anon: true, farmer: true, staff: ['procurement.create'] },
  { id: 'bazaar.request.matches', methods: ['GET'], pattern: r(`${BAZAAR}/requests/${ID}/matches`), anon: false, farmer: false, staff: ['procurement.view'] },
  {
    id: 'bazaar.request.read', methods: ['GET'], pattern: new RegExp(`^${BAZAAR}/requests(/[^/]+(/history)?)?/?$`), anon: true, farmer: true,
    staff: ['procurement.view'],
  },
  {
    id: 'bazaar.request.status', methods: ['PATCH'], pattern: r(`${BAZAAR}/requests/${ID}/status`), anon: false, farmer: false,
    staff: ['procurement.edit'],
    escalate: (b) =>
      statusIn(b, 'status', ['PROCUREMENT_IN_PROGRESS', 'DELIVERED', 'CANCELLED'])
        ? { anyOf: ['procurement.approve'], reason: 'Approving, completing or cancelling procurement' }
        : null,
    audit: { action: 'PROCUREMENT_STATUS_CHANGED', module: 'procurement', resourceType: 'procurement_request', idGroup: 1 },
  },
  {
    id: 'bazaar.request.match', methods: ['POST'], pattern: r(`${BAZAAR}/requests/${ID}/match`), anon: false, farmer: false, staff: ['procurement.assign'],
    audit: { action: 'SUPPLIER_MATCHED', module: 'procurement', resourceType: 'procurement_request', idGroup: 1 },
  },
  {
    id: 'bazaar.match.update', methods: ['PATCH'], pattern: r(`${BAZAAR}/matches/${ID}`), anon: false, farmer: false, staff: ['procurement.assign'],
    audit: { action: 'SUPPLIER_MATCH_UPDATED', module: 'procurement', resourceType: 'procurement_match', idGroup: 1 },
  },
  {
    id: 'bazaar.request.edit', methods: ['PUT', 'PATCH'], pattern: r(`${BAZAAR}/requests/${ID}`), anon: true, farmer: true, staff: ['procurement.edit'],
    audit: { action: 'PROCUREMENT_REQUEST_UPDATED', module: 'procurement', resourceType: 'procurement_request', idGroup: 1 },
  },
  {
    id: 'bazaar.request.cancel', methods: ['DELETE'], pattern: r(`${BAZAAR}/requests/${ID}`), anon: true, farmer: true, staff: ['procurement.approve'],
    audit: { action: 'PROCUREMENT_REQUEST_CANCELLED', module: 'procurement', resourceType: 'procurement_request', idGroup: 1 },
  },

  // ---------------------------------------------------------------- KM 360 / AI
  { id: 'ai', methods: '*', pattern: /^\/ai(\/|$)/, anon: true, farmer: true, staff: ['km360.view'] },
  { id: 'weather', methods: ['GET'], pattern: /^\/weather(\/|$)/, ...PUBLIC },
  { id: 'advisories.read', methods: ['GET'], pattern: r('/advisories'), ...PUBLIC },
  { id: 'advisories.recommend', methods: ['POST'], pattern: r('/advisories/crop-recommend'), ...PUBLIC },
  {
    id: 'advisories.create', methods: ['POST'], pattern: r('/advisories'), anon: false, farmer: false, staff: ['agriculture.create'],
    audit: { action: 'ADVISORY_PUBLISHED', module: 'agriculture', resourceType: 'advisory' },
  },

  // ---------------------------------------------------------------- agriculture: orchard surveys
  { id: 'orchard.create', methods: ['POST'], pattern: r('/orchard-requests'), anon: false, farmer: true, staff: false },
  { id: 'orchard.mine', methods: ['GET'], pattern: r('/orchard-requests/my-requests'), anon: false, farmer: true, staff: false },
  { id: 'orchard.read', methods: ['GET'], pattern: new RegExp(`^/orchard-requests(/[^/]+)?/?$`), anon: false, farmer: true, staff: ['agriculture.view'] },
  {
    id: 'orchard.status', methods: ['PATCH'], pattern: r(`/orchard-requests/${ID}/status`), anon: false, farmer: false, staff: ['agriculture.edit'],
    escalate: (b) =>
      statusIn(b, 'status', ['PLAN_READY', 'COMPLETED'])
        ? { anyOf: ['agriculture.approve'], reason: 'Approving an orchard plan' }
        : statusIn(b, 'status', ['EXPERT_ASSIGNED']) || (b && 'expertId' in b)
          ? { anyOf: ['service_requests.assign', 'agriculture.approve'], reason: 'Assigning an expert' }
          : null,
    scope: { module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
    audit: { action: 'ORCHARD_STATUS_CHANGED', module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
  },
  {
    id: 'orchard.details', methods: ['PATCH'], pattern: r(`/orchard-requests/${ID}/details`), anon: false, farmer: false, staff: ['agriculture.edit'],
    scope: { module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
    audit: { action: 'ORCHARD_DETAILS_UPDATED', module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
  },
  {
    id: 'orchard.report', methods: ['POST'], pattern: r(`/orchard-requests/${ID}/report`), anon: false, farmer: false, staff: ['agriculture.create'],
    scope: { module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
    audit: { action: 'ORCHARD_REPORT_CREATED', module: 'agriculture', resourceType: 'orchard_request', idGroup: 1 },
  },

  // ---------------------------------------------------------------- services desk: fertilizer & disease
  ...(
    [
      { base: FERT, type: 'fertilizer_request' as const, plan: 'plan' },
      { base: DIS, type: 'disease_request' as const, plan: 'treatment' },
    ].flatMap(({ base, type, plan }): RouteRule[] => [
      { id: `${type}.catalog`, methods: ['GET'], pattern: r(`${base}/catalog`), ...PUBLIC },
      { id: `${type}.create`, methods: ['POST'], pattern: r(base), anon: true, farmer: true, staff: ['service_requests.create'] },
      { id: `${type}.mine`, methods: ['GET'], pattern: r(`${base}/my-requests`), anon: false, farmer: true, staff: false },
      {
        id: `${type}.read`, methods: ['GET'], pattern: new RegExp(`^${base}(/[^/]+)?/?$`), anon: false, farmer: true,
        staff: ['service_requests.view', 'agriculture.view'],
      },
      {
        id: `${type}.status`, methods: ['PATCH'], pattern: r(`${base}/${ID}/status`), anon: false, farmer: false,
        staff: ['service_requests.update_status', 'agriculture.edit'],
        scope: { module: 'service_requests', resourceType: type, idGroup: 1 },
        audit: { action: 'SERVICE_REQUEST_STATUS_CHANGED', module: 'service_requests', resourceType: type, idGroup: 1 },
      },
      {
        id: `${type}.assign`, methods: ['POST'], pattern: r(`${base}/${ID}/assign`), anon: false, farmer: false, staff: ['service_requests.assign'],
        audit: { action: 'SERVICE_REQUEST_ASSIGNED', module: 'service_requests', resourceType: type, idGroup: 1 },
      },
      {
        id: `${type}.${plan}`, methods: ['POST'], pattern: r(`${base}/${ID}/${plan}`), anon: false, farmer: false, staff: ['agriculture.create'],
        scope: { module: 'agriculture', resourceType: type, idGroup: 1 },
        audit: { action: 'RECOMMENDATION_ISSUED', module: 'agriculture', resourceType: type, idGroup: 1 },
      },
      {
        id: `${type}.delete`, methods: ['DELETE'], pattern: r(`${base}/${ID}`), anon: false, farmer: true, staff: ['service_requests.delete'],
        audit: { action: 'SERVICE_REQUEST_DELETED', module: 'service_requests', resourceType: type, idGroup: 1 },
      },
    ])
  ),

  // ---------------------------------------------------------------- analytics
  { id: 'analytics', methods: ['GET'], pattern: /^\/analytics(\/|$)/, anon: false, farmer: false, staff: ['analytics.view', 'dashboard.view'] },
];

export interface PolicyDecision {
  allowed: boolean;
  status?: 401 | 403;
  reason?: string;
  rule?: RouteRule;
  match?: RegExpMatchArray;
  module?: string;
}

export function findRule(method: string, path: string): { rule: RouteRule; match: RegExpMatchArray } | null {
  const m = method.toUpperCase() as Method;
  for (const rule of ROUTE_RULES) {
    if (rule.methods !== '*' && !rule.methods.includes(m)) continue;
    const match = path.match(rule.pattern);
    if (match) return { rule, match };
  }
  return null;
}

const moduleOf = (perms: string[] | 'any' | false) =>
  Array.isArray(perms) && perms.length ? perms[0].split('.')[0] : 'gateway';

/**
 * Pure policy evaluation (no I/O) — record-level scopes are checked separately
 * by the middleware because they need a database lookup.
 */
export function evaluatePolicy(
  method: string,
  path: string,
  principal: { kind: 'farmer' | 'staff'; permissions: Set<string> } | undefined,
  body: unknown
): PolicyDecision {
  if (method.toUpperCase() === 'OPTIONS' || method.toUpperCase() === 'HEAD') return { allowed: true };
  const found = findRule(method, path);

  if (!principal) {
    if (!found) return { allowed: true }; // unknown public path: downstream auth decides (404/401)
    return found.rule.anon
      ? { allowed: true, rule: found.rule, match: found.match }
      : { allowed: false, status: 401, reason: 'Authentication required', rule: found.rule };
  }

  if (principal.kind === 'farmer') {
    if (!found) return { allowed: true };
    return found.rule.farmer
      ? { allowed: true, rule: found.rule, match: found.match }
      : { allowed: false, status: 403, reason: `Farmers may not call ${found.rule.id}`, rule: found.rule };
  }

  // Staff: default deny
  if (!found) return { allowed: false, status: 403, reason: `No policy grants staff access to ${method} ${path}` };
  const { rule, match } = found;
  const mod = moduleOf(rule.staff);
  if (rule.staff === false) return { allowed: false, status: 403, reason: `${rule.id} is not available to staff`, rule, module: mod };
  if (Array.isArray(rule.staff) && !rule.staff.some((p) => principal.permissions.has(p))) {
    return { allowed: false, status: 403, reason: `${rule.id} requires one of: ${rule.staff.join(', ')}`, rule, module: mod };
  }
  if (rule.escalate) {
    const extra = rule.escalate(body ?? {});
    if (extra && !extra.anyOf.some((p) => principal.permissions.has(p))) {
      return {
        allowed: false,
        status: 403,
        reason: `${extra.reason} requires one of: ${extra.anyOf.join(', ')}`,
        rule,
        module: extra.anyOf[0].split('.')[0],
      };
    }
  }
  return { allowed: true, rule, match, module: mod };
}
