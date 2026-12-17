/**
 * Kissan Mithar — Central RBAC Catalog (single source of truth)
 * =============================================================
 *
 * CANONICAL FILE: shared/rbac/catalog.ts
 * Copies are generated into every service (src/rbac/catalog.ts) and the web
 * portal (web/src/rbac/catalog.ts) by `node scripts/sync-rbac.mjs`.
 * Never edit a generated copy — edit this file and re-run the sync script.
 * CI runs `node scripts/sync-rbac.mjs --check` to reject drifted copies.
 *
 * Model:  User → Role → Permission (module.action) → Field policy / Data scope
 *
 * - Permissions are `module.action` identifiers. DENY unless explicitly granted.
 * - Each of the ten business roles has an explicit default permission set.
 * - The database (rbac_roles / rbac_role_permissions) may override the
 *   defaults per role; this catalog defines what exists, the defaults, and the
 *   delegation guard-rails (founder-only permissions, immutable Super Admin).
 * - This file must stay dependency-free so it compiles in Node and the browser.
 */

// ---------------------------------------------------------------------------
// 1. Actions & modules
// ---------------------------------------------------------------------------

export const RBAC_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'assign',
  'publish',
  'export',
  'manage',
  'configure',
] as const;

export type RbacAction = (typeof RBAC_ACTIONS)[number];

export interface PermissionDefinition {
  key: string;
  module: string;
  action: string;
  label: string;
  description: string;
  /** Can only ever be held by the Founder / Super Admin role. */
  founderOnly?: boolean;
  /** Grants access to personal / financial fields (shown with a warning in the UI). */
  sensitive?: boolean;
}

export interface ModuleDefinition {
  key: string;
  label: string;
  group: 'Business' | 'Operations' | 'Intelligence' | 'Data Protection' | 'Administration';
  description: string;
}

export const RBAC_MODULES: ModuleDefinition[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'Business', description: 'Executive and operational dashboards' },
  { key: 'districts', label: 'Districts', group: 'Operations', description: 'District master data, rollout status, service switches and district staff' },
  { key: 'farmers', label: 'Farmers', group: 'Business', description: 'Farmer directory, profiles and dossiers' },
  { key: 'service_requests', label: 'Service Requests', group: 'Operations', description: 'Services desk: fertilizer, disease, orchard and support requests' },
  { key: 'agriculture', label: 'Agriculture', group: 'Operations', description: 'Crop planning, soil analysis, fertilizer & disease prescriptions, advisories' },
  { key: 'consultations', label: 'Expert Consultations', group: 'Operations', description: 'Tele-agronomy consultations' },
  { key: 'experts', label: 'Experts Directory', group: 'Operations', description: 'Agronomist directory and availability' },
  { key: 'km360', label: 'KM 360', group: 'Intelligence', description: 'AI assistant conversations, recommendations and knowledge base' },
  { key: 'voice', label: 'Voice Guide', group: 'Intelligence', description: "The app's spoken instructions: native-speaker review and approval" },
  { key: 'agri_bazaar', label: 'Agri Bazaar', group: 'Business', description: 'Produce listings and marketplace moderation' },
  { key: 'procurement', label: 'Procurement', group: 'Business', description: 'Buyer requests, sourcing, supplier matching and procurement approvals' },
  { key: 'products', label: 'Product Catalogue', group: 'Business', description: 'Agri-input product catalogue' },
  { key: 'orders', label: 'Orders', group: 'Business', description: 'Commerce orders and fulfilment' },
  { key: 'pricing', label: 'Pricing', group: 'Business', description: 'Mandi prices and pricing data' },
  { key: 'field_services', label: 'Field Services', group: 'Operations', description: 'Labour and machinery requests, assignments and availability' },
  { key: 'field_visits', label: 'Field Visits', group: 'Operations', description: 'Planned and completed farm visits by field staff and experts' },
  { key: 'support', label: 'Farmer Support', group: 'Operations', description: 'Farmer support tickets, escalations and communication history' },
  { key: 'collaborations', label: 'Partnerships', group: 'Business', description: 'B2B collaboration and partnership requests' },
  { key: 'finance', label: 'Finance & Compliance', group: 'Business', description: 'Revenue, payments, transactions, reconciliation and compliance' },
  { key: 'marketing', label: 'Marketing', group: 'Business', description: 'Campaigns, broadcasts, announcements and content' },
  { key: 'notifications', label: 'Notifications', group: 'Business', description: 'Staff notification inbox' },
  { key: 'analytics', label: 'Analytics', group: 'Intelligence', description: 'Platform analytics and KPIs' },
  { key: 'reports', label: 'Reports', group: 'Intelligence', description: 'Reports and exports' },
  { key: 'pii', label: 'Personal Data', group: 'Data Protection', description: 'Field-level access to personal and financial information' },
  { key: 'users', label: 'Users', group: 'Administration', description: 'Staff account administration' },
  { key: 'roles', label: 'Roles', group: 'Administration', description: 'Business roles' },
  { key: 'permissions', label: 'Permissions', group: 'Administration', description: 'Role permission assignments' },
  { key: 'audit_logs', label: 'Audit Logs', group: 'Administration', description: 'Authentication and access audit trail' },
  { key: 'system', label: 'System', group: 'Administration', description: 'System health and technical settings' },
  { key: 'integrations', label: 'Integrations', group: 'Administration', description: 'Third-party integrations and API configuration' },
  { key: 'business_config', label: 'Business Configuration', group: 'Administration', description: 'Founder-only business configuration' },
];

const P = (
  key: string,
  label: string,
  description: string,
  flags: { founderOnly?: boolean; sensitive?: boolean } = {}
): PermissionDefinition => {
  const [module, ...rest] = key.split('.');
  return { key, module, action: rest.join('.'), label, description, ...flags };
};

export const RBAC_PERMISSIONS: PermissionDefinition[] = [
  P('dashboard.view', 'View dashboard', 'Open the dashboard and KPI overview'),

  P('districts.view', 'View districts', 'View districts, mandals, villages, service switches and rollout progress'),
  P('districts.manage', 'Manage districts', 'Add / edit / activate districts, configure services and assign district staff', { founderOnly: true }),

  P('farmers.view', 'View farmers', 'Browse farmer directory and profiles'),
  P('farmers.create', 'Create farmers', 'Register farmers on their behalf'),
  P('farmers.edit', 'Edit farmers', 'Update farmer profiles'),
  P('farmers.delete', 'Delete farmers', 'Delete farmer records'),
  P('farmers.export', 'Export farmers', 'Export farmer lists'),

  P('service_requests.view', 'View service requests', 'View the services desk queues'),
  P('service_requests.create', 'Create service requests', 'Raise requests on behalf of farmers'),
  P('service_requests.edit', 'Edit service requests', 'Edit request details and notes'),
  P('service_requests.assign', 'Assign service requests', 'Assign experts / owners to requests'),
  P('service_requests.update_status', 'Update request status', 'Move requests through their workflow'),
  P('service_requests.delete', 'Delete service requests', 'Delete service requests'),

  P('agriculture.view', 'View agriculture', 'View orchard surveys, soil, fertilizer and disease cases'),
  P('agriculture.create', 'Create recommendations', 'Create prescriptions, reports and advisories'),
  P('agriculture.edit', 'Edit recommendations', 'Edit agricultural recommendations'),
  P('agriculture.approve', 'Approve recommendations', 'Validate and approve agricultural recommendations'),

  P('consultations.view', 'View consultations', 'View consultation schedule'),
  P('consultations.create', 'Book consultations', 'Book consultations for farmers'),
  P('consultations.edit', 'Update consultations', 'Update consultation outcomes'),
  P('consultations.assign', 'Assign consultations', 'Assign experts to consultations'),

  P('experts.view', 'View experts', 'View the agronomist directory'),
  P('experts.create', 'Onboard experts', 'Add agronomists to the directory'),
  P('experts.edit', 'Edit experts', 'Edit agronomist profiles'),

  P('km360.view', 'View KM 360', 'Open the KM 360 AI workspace'),
  P('km360.conversations.view', 'View AI conversations', 'Read farmer ↔ AI conversations'),
  P('km360.recommendations.review', 'Review AI recommendations', 'Validate or correct AI recommendations'),
  P('km360.knowledge.manage', 'Manage knowledge base', 'Curate RAG knowledge documents'),
  P('km360.configuration.manage', 'Configure KM 360', 'Configure AI models and orchestration'),

  P('voice.review', 'Review voice clips', 'Listen to the app\'s spoken instructions and approve them or mark them for fixing'),

  P('agri_bazaar.view', 'View Agri Bazaar', 'View listings and marketplace activity'),
  P('agri_bazaar.create', 'Create listings', 'Create listings on behalf of sellers'),
  P('agri_bazaar.edit', 'Edit listings', 'Moderate and edit listings'),
  P('agri_bazaar.delete', 'Delete listings', 'Remove listings'),
  P('agri_bazaar.approve', 'Approve listings', 'Approve / reject marketplace items'),

  P('procurement.view', 'View procurement', 'View buyer requests and sourcing'),
  P('procurement.create', 'Create procurement', 'Create procurement requests'),
  P('procurement.edit', 'Edit procurement', 'Update sourcing progress and notes'),
  P('procurement.assign', 'Match suppliers', 'Match suppliers to buyer requests'),
  P('procurement.approve', 'Approve procurement', 'Approve, complete or cancel procurement requests'),

  P('products.view', 'View products', 'View the product catalogue'),
  P('products.create', 'Create products', 'Add catalogue products'),
  P('products.edit', 'Edit products', 'Edit catalogue products and stock'),
  P('products.delete', 'Delete products', 'Remove catalogue products'),

  P('orders.view', 'View orders', 'View commerce orders'),
  P('orders.edit', 'Update orders', 'Update fulfilment status'),
  P('orders.export', 'Export orders', 'Export order reports'),

  P('pricing.view', 'View pricing', 'View mandi prices'),
  P('pricing.edit', 'Publish prices', 'Publish mandi price updates'),

  P('field_services.view', 'View field services', 'View labour and machinery requests'),
  P('field_services.create', 'Create field requests', 'Create labour / machinery requests'),
  P('field_services.edit', 'Edit field requests', 'Edit labour / machinery allocations'),
  P('field_services.assign', 'Assign field resources', 'Assign labour teams and machinery'),
  P('field_services.update_status', 'Update field status', 'Move field requests through their workflow'),
  P('field_services.delete', 'Delete field requests', 'Delete labour / machinery requests and allocations'),

  P('field_visits.view', 'View field visits', 'View the field visit schedule and visit reports'),
  P('field_visits.create', 'Plan field visits', 'Schedule visits to farms'),
  P('field_visits.edit', 'Update field visits', 'Record observations, reschedule and complete visits'),
  P('field_visits.assign', 'Assign field visits', 'Assign staff and experts to visits'),

  P('support.view', 'View support tickets', 'View farmer support tickets and communication history'),
  P('support.create', 'Create support tickets', 'Log farmer inquiries and complaints'),
  P('support.edit', 'Work support tickets', 'Update, resolve and close support tickets'),
  P('support.assign', 'Assign / escalate tickets', 'Assign tickets to staff and escalate them'),

  P('collaborations.view', 'View partnerships', 'View collaboration requests'),
  P('collaborations.edit', 'Edit partnerships', 'Verify, annotate and progress collaboration requests'),
  P('collaborations.assign', 'Assign reviewers', 'Assign partnership reviewers'),
  P('collaborations.approve', 'Decide partnerships', 'Accept / reject collaboration requests'),
  P('collaborations.export', 'Export partnerships', 'Export partnership data'),

  P('finance.view', 'View finance', 'View revenue, payments and transactions'),
  P('finance.create', 'Create finance records', 'Submit reconciliations and finance records'),
  P('finance.edit', 'Edit finance records', 'Edit draft finance records'),
  P('finance.approve', 'Approve finance', 'Approve / reject reconciliations (separation of duties enforced)'),
  P('finance.export', 'Export finance', 'Export financial reports'),

  P('marketing.view', 'View marketing', 'View campaigns and broadcast statistics'),
  P('marketing.create', 'Create campaigns', 'Draft campaigns and content'),
  P('marketing.edit', 'Edit campaigns', 'Edit campaigns and content'),
  P('marketing.publish', 'Publish campaigns', 'Send broadcasts and publish content'),

  P('notifications.view', 'View notifications', 'Staff notification inbox'),

  P('analytics.view', 'View analytics', 'View operational and business analytics'),
  P('analytics.export', 'Export analytics', 'Export analytics datasets'),
  P('analytics.financial.view', 'View revenue analytics', 'View revenue and financial KPIs', { sensitive: true }),

  P('reports.view', 'View reports', 'Open reports and report builder'),
  P('reports.export', 'Export reports', 'Download / export reports'),

  P('pii.contact.view', 'View contact details', 'Unmasked phone numbers and email addresses', { sensitive: true }),
  P('pii.location.view', 'View precise location', 'GPS coordinates and full addresses', { sensitive: true }),
  P('pii.financial.view', 'View bank & payment data', 'Bank accounts, IFSC, UPI and payment gateway payloads', { sensitive: true }),

  P('users.view', 'View users', 'View staff accounts'),
  P('users.create', 'Create users', 'Create staff accounts'),
  P('users.edit', 'Edit users', 'Edit staff profile details and reset passwords'),
  P('users.disable', 'Disable users', 'Deactivate / reactivate staff accounts'),
  P('users.assign_role', 'Assign roles', 'Assign or change a staff member’s business role', { founderOnly: true }),

  P('roles.view', 'View roles', 'View roles and their permissions'),
  P('roles.manage', 'Manage roles', 'Manage role definitions', { founderOnly: true }),
  P('permissions.manage', 'Manage permissions', 'Grant / revoke role permissions', { founderOnly: true }),

  P('audit_logs.view', 'View audit logs', 'View authentication and access audit trails'),
  P('system.health.view', 'View system health', 'Infrastructure telemetry'),
  P('system.settings', 'System settings', 'Technical system configuration'),
  P('integrations.manage', 'Manage integrations', 'Configure third-party integrations and API keys'),
  P('business_config.manage', 'Business configuration', 'Founder-only business configuration', { founderOnly: true }),
];

export const ALL_PERMISSION_KEYS: string[] = RBAC_PERMISSIONS.map((p) => p.key);
const PERMISSION_INDEX = new Map(RBAC_PERMISSIONS.map((p) => [p.key, p]));

export const FOUNDER_ONLY_PERMISSIONS: string[] = RBAC_PERMISSIONS.filter((p) => p.founderOnly).map((p) => p.key);

export const isKnownPermission = (key: string): boolean => PERMISSION_INDEX.has(key);
export const getPermission = (key: string): PermissionDefinition | undefined => PERMISSION_INDEX.get(key);

// ---------------------------------------------------------------------------
// 2. Roles
// ---------------------------------------------------------------------------

/**
 * Role keys intentionally match the existing `staffRole` values already stored
 * in the `admins` / `experts` tables, so no data migration of user rows is needed.
 */
export const ROLE_KEYS = [
  'SUPER_ADMIN',
  'SYSTEM_ADMIN',
  'OPERATIONS_MANAGER',
  'AGRONOMY_EXPERT',
  'PROCUREMENT_MANAGER',
  'FARMER_SUPPORT',
  'FIELD_COORDINATOR',
  'FINANCE_COMPLIANCE',
  'MARKETING_MANAGER',
  'BUSINESS_ANALYST',
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export interface RoleDefinition {
  key: RoleKey;
  name: string;
  description: string;
  /** Which staff table holds accounts with this role. */
  accountType: 'ADMIN' | 'EXPERT';
  /** Landing workspace after login (must be a navigation id the role can open). */
  defaultTab: string;
  /** Rank used for display ordering; NOT used for authorization decisions. */
  rank: number;
  /** Super Admin permissions are always "all" and cannot be edited. */
  immutable?: boolean;
  defaultPermissions: string[];
}

const ops = {
  serviceDesk: [
    'service_requests.view',
    'service_requests.create',
    'service_requests.edit',
    'service_requests.assign',
    'service_requests.update_status',
  ],
  fieldManage: [
    'field_services.view',
    'field_services.create',
    'field_services.edit',
    'field_services.assign',
    'field_services.update_status',
  ],
};

export const RBAC_ROLES: RoleDefinition[] = [
  {
    key: 'SUPER_ADMIN',
    name: 'Founder / Super Admin',
    description: 'Highest business authority. Full access to every business and technical module.',
    accountType: 'ADMIN',
    defaultTab: 'dashboard',
    rank: 100,
    immutable: true,
    defaultPermissions: [...ALL_PERMISSION_KEYS],
  },
  {
    key: 'SYSTEM_ADMIN',
    name: 'System Admin',
    description: 'Technical administration: accounts, security, audit, system health and integrations. No financial or business-owner authority.',
    accountType: 'ADMIN',
    defaultTab: 'system',
    rank: 90,
    defaultPermissions: [
      'dashboard.view',
      'users.view',
      'users.edit',
      'users.disable',
      'roles.view',
      'audit_logs.view',
      'system.health.view',
      'system.settings',
      'integrations.manage',
      'km360.view',
      'km360.configuration.manage',
      // Limited, explicitly scoped operational read access (PII stays masked)
      'farmers.view',
      'experts.view',
      'notifications.view',
    ],
  },
  {
    key: 'OPERATIONS_MANAGER',
    name: 'Operations Manager',
    description: 'Runs day-to-day operations: farmers, services desk, consultations, field services, procurement and Agri Bazaar.',
    accountType: 'ADMIN',
    defaultTab: 'services',
    rank: 70,
    defaultPermissions: [
      'dashboard.view',
      'districts.view',
      'farmers.view',
      'farmers.create',
      'farmers.edit',
      'farmers.export',
      'pii.contact.view',
      'pii.location.view',
      ...ops.serviceDesk,
      'field_visits.view',
      'field_visits.create',
      'field_visits.edit',
      'field_visits.assign',
      'support.view',
      'support.create',
      'support.edit',
      'support.assign',
      'agriculture.view',
      'consultations.view',
      'consultations.create',
      'consultations.edit',
      'consultations.assign',
      'experts.view',
      ...ops.fieldManage,
      'procurement.view',
      'procurement.create',
      'procurement.edit',
      'procurement.assign',
      'procurement.approve',
      'agri_bazaar.view',
      'agri_bazaar.edit',
      'agri_bazaar.approve',
      'products.view',
      'orders.view',
      'pricing.view',
      'collaborations.view',
      'collaborations.edit',
      'collaborations.assign',
      'collaborations.approve',
      'km360.view',
      'analytics.view',
      'reports.view',
      'reports.export',
      'notifications.view',
    ],
  },
  {
    key: 'AGRONOMY_EXPERT',
    name: 'Agriculture Expert',
    description: 'Crop planning, soil analysis, fertilizer & disease prescriptions, consultations and AI recommendation review.',
    accountType: 'EXPERT',
    defaultTab: 'consultations',
    rank: 60,
    defaultPermissions: [
      'dashboard.view',
      'farmers.view',
      'pii.contact.view',
      'pii.location.view',
      'service_requests.view',
      'service_requests.update_status',
      'agriculture.view',
      'agriculture.create',
      'agriculture.edit',
      'agriculture.approve',
      'consultations.view',
      'consultations.edit',
      'experts.view',
      'districts.view',
      'field_visits.view',
      'field_visits.create',
      'field_visits.edit',
      'km360.view',
      'km360.conversations.view',
      'km360.recommendations.review',
      'notifications.view',
    ],
  },
  {
    key: 'PROCUREMENT_MANAGER',
    name: 'Procurement Manager',
    description: 'Buyer & seller requests, Agri Bazaar, catalogue, orders, pricing and procurement approvals.',
    accountType: 'ADMIN',
    defaultTab: 'agri-bazaar',
    rank: 60,
    defaultPermissions: [
      'dashboard.view',
      'districts.view',
      'farmers.view',
      'pii.contact.view',
      'agri_bazaar.view',
      'agri_bazaar.create',
      'agri_bazaar.edit',
      'agri_bazaar.delete',
      'agri_bazaar.approve',
      'procurement.view',
      'procurement.create',
      'procurement.edit',
      'procurement.assign',
      'procurement.approve',
      'products.view',
      'products.create',
      'products.edit',
      'orders.view',
      'orders.edit',
      'orders.export',
      'pricing.view',
      'pricing.edit',
      'analytics.view',
      'reports.view',
      'reports.export',
      'notifications.view',
    ],
  },
  {
    key: 'FARMER_SUPPORT',
    name: 'Farmer Support',
    description: 'Farmer profiles, support cases and service requests. Contact details yes; bank or financial records never.',
    accountType: 'ADMIN',
    defaultTab: 'farmers',
    rank: 50,
    defaultPermissions: [
      'dashboard.view',
      'farmers.view',
      'farmers.create',
      'farmers.edit',
      'pii.contact.view',
      'service_requests.view',
      'service_requests.create',
      'service_requests.edit',
      'consultations.view',
      'consultations.create',
      'field_services.view',
      'field_services.create',
      'districts.view',
      'field_visits.view',
      'support.view',
      'support.create',
      'support.edit',
      'support.assign',
      'procurement.view',
      'agri_bazaar.view',
      'km360.view',
      'km360.conversations.view',
      'notifications.view',
    ],
  },
  {
    key: 'FIELD_COORDINATOR',
    name: 'Field Services Manager',
    description: 'Labour teams, machinery, assignments, availability and field service analytics.',
    accountType: 'ADMIN',
    defaultTab: 'labour',
    rank: 55,
    defaultPermissions: [
      'dashboard.view',
      'farmers.view',
      'pii.contact.view',
      'pii.location.view',
      ...ops.fieldManage,
      'service_requests.view',
      'districts.view',
      'field_visits.view',
      'field_visits.create',
      'field_visits.edit',
      'field_visits.assign',
      'analytics.view',
      'reports.view',
      'notifications.view',
    ],
  },
  {
    key: 'FINANCE_COMPLIANCE',
    name: 'Finance & Compliance',
    description: 'Revenue, payments, transactions, reconciliation, GST/compliance and financial reporting.',
    accountType: 'ADMIN',
    defaultTab: 'finance',
    rank: 65,
    defaultPermissions: [
      'dashboard.view',
      'districts.view',
      'finance.view',
      'finance.create',
      'finance.edit',
      'finance.approve',
      'finance.export',
      'pii.financial.view',
      'orders.view',
      'orders.export',
      'analytics.view',
      'analytics.financial.view',
      'analytics.export',
      'reports.view',
      'reports.export',
      'notifications.view',
    ],
  },
  {
    key: 'MARKETING_MANAGER',
    name: 'Marketing & Communications',
    description: 'Campaigns, broadcasts, announcements and marketing analytics with minimal personal data.',
    accountType: 'ADMIN',
    defaultTab: 'notifications',
    rank: 50,
    defaultPermissions: [
      'dashboard.view',
      'marketing.view',
      'marketing.create',
      'marketing.edit',
      'marketing.publish',
      'analytics.view',
      'notifications.view',
    ],
  },
  {
    key: 'BUSINESS_ANALYST',
    name: 'Business Analyst',
    description: 'Read-only analytics and reporting. No create/edit/delete/approve. Personal data masked.',
    accountType: 'ADMIN',
    defaultTab: 'reports',
    rank: 40,
    defaultPermissions: [
      'dashboard.view',
      'analytics.view',
      'analytics.export',
      'analytics.financial.view',
      'reports.view',
      'reports.export',
      'farmers.view',
      'districts.view',
      'service_requests.view',
      'agriculture.view',
      'consultations.view',
      'field_services.view',
      'field_visits.view',
      'support.view',
      'procurement.view',
      'agri_bazaar.view',
      'orders.view',
      'collaborations.view',
      'collaborations.export',
      'km360.view',
      'notifications.view',
    ],
  },
];

const ROLE_INDEX = new Map<string, RoleDefinition>(RBAC_ROLES.map((r) => [r.key, r]));

export const isRoleKey = (key: unknown): key is RoleKey => typeof key === 'string' && ROLE_INDEX.has(key);
export const getRole = (key: string | null | undefined): RoleDefinition | undefined =>
  key ? ROLE_INDEX.get(key) : undefined;

/** Roles whose matrix may contain a founder-only permission. */
export const SUPER_ADMIN_ROLE: RoleKey = 'SUPER_ADMIN';

// ---------------------------------------------------------------------------
// 3. Permission evaluation helpers (pure)
// ---------------------------------------------------------------------------

/**
 * Normalises a raw permission list for a role:
 *  - Super Admin → always every permission (immutable)
 *  - unknown keys dropped
 *  - founder-only keys stripped from every non-founder role (cannot be delegated)
 */
export function sanitizeRolePermissions(roleKey: string, permissions: Iterable<string>): string[] {
  if (roleKey === SUPER_ADMIN_ROLE) return [...ALL_PERMISSION_KEYS];
  const out = new Set<string>();
  for (const p of permissions) {
    const def = PERMISSION_INDEX.get(p);
    if (!def) continue;
    if (def.founderOnly) continue;
    out.add(p);
  }
  return [...out].sort();
}

export function defaultPermissionsForRole(roleKey: string | null | undefined): string[] {
  const role = getRole(roleKey);
  if (!role) return [];
  return sanitizeRolePermissions(role.key, role.defaultPermissions);
}

export function hasPermission(granted: Iterable<string> | null | undefined, required: string): boolean {
  if (!granted) return false;
  const set = granted instanceof Set ? (granted as Set<string>) : new Set(granted);
  return set.has(required);
}

export function hasAllPermissions(granted: Iterable<string> | null | undefined, required: string[]): boolean {
  if (!granted) return false;
  const set = granted instanceof Set ? (granted as Set<string>) : new Set(granted);
  return required.every((r) => set.has(r));
}

export function hasAnyPermission(granted: Iterable<string> | null | undefined, required: string[]): boolean {
  if (!granted) return false;
  const set = granted instanceof Set ? (granted as Set<string>) : new Set(granted);
  return required.some((r) => set.has(r));
}

export interface DelegationCheck {
  allowed: boolean;
  reason?: string;
}

/**
 * Can `actorPermissions` grant/revoke `permission` on `targetRole`?
 * Rules:
 *  1. Actor must hold `permissions.manage`.
 *  2. The Super Admin role is immutable.
 *  3. Founder-only permissions are never delegable to another role.
 *  4. Actors can only delegate permissions they themselves hold (no escalation).
 */
export function canDelegatePermission(
  actorPermissions: Iterable<string>,
  targetRole: string,
  permission: string
): DelegationCheck {
  const actor = new Set(actorPermissions);
  if (!actor.has('permissions.manage')) return { allowed: false, reason: 'Missing permissions.manage' };
  if (targetRole === SUPER_ADMIN_ROLE) return { allowed: false, reason: 'Founder / Super Admin permissions are immutable' };
  const def = PERMISSION_INDEX.get(permission);
  if (!def) return { allowed: false, reason: `Unknown permission '${permission}'` };
  if (def.founderOnly) return { allowed: false, reason: `'${permission}' is founder-only and cannot be delegated` };
  if (!actor.has(permission)) return { allowed: false, reason: `You cannot delegate '${permission}' because you do not hold it` };
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// 4. Field-level data protection policy
// ---------------------------------------------------------------------------

/**
 * Applied by the API gateway to every JSON response returned to a staff
 * principal. Keys are matched case-insensitively at any depth.
 *  - contact  → masked unless `pii.contact.view`
 *  - location → removed unless `pii.location.view`
 *  - financial→ removed unless `pii.financial.view` (bank details are FORBIDDEN by default)
 */
export const FIELD_POLICIES = {
  contact: {
    permission: 'pii.contact.view',
    mode: 'mask' as const,
    keys: [
      'phoneNumber',
      'mobileNumber',
      'phone',
      'mobile',
      'contactNumber',
      'contactPhone',
      'alternatePhone',
      'whatsappNumber',
      'buyerPhone',
      'sellerPhone',
      'email',
      'contactEmail',
      'buyerEmail',
      'sellerEmail',
    ],
  },
  location: {
    permission: 'pii.location.view',
    mode: 'remove' as const,
    keys: [
      'latitude',
      'longitude',
      'lat',
      'lng',
      'lon',
      'accuracy',
      'address',
      'fullAddress',
      'streetAddress',
      'shippingAddress',
      'deliveryAddress',
      'boundary',
      'boundaryPoints',
      'gpsBoundary',
      'farmLocationGps',
      'coordinates',
    ],
  },
  financial: {
    permission: 'pii.financial.view',
    mode: 'remove' as const,
    keys: [
      'bankAccount',
      'bankAccountNumber',
      'accountNumber',
      'ifsc',
      'ifscCode',
      'upiId',
      'upi',
      'panNumber',
      'aadhaar',
      'aadhaarNumber',
      'cardNumber',
      'paymentCredentials',
      'rawResponse',
      'passwordHash',
    ],
  },
};

export function maskValue(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return value === null ? null : '••••';
  if (value.includes('@')) {
    const [user, domain] = value.split('@');
    return `${user.slice(0, 1)}•••@${domain}`;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 4) return `••••••${digits.slice(-4)}`;
  return '••••';
}

// ---------------------------------------------------------------------------
// 5. Portal navigation (consumed by the web sidebar & route guard)
// ---------------------------------------------------------------------------

export interface NavDefinition {
  id: string;
  label: string;
  /** Any one of these permissions unlocks the workspace. */
  anyOf: string[];
  section: 'Workspace' | 'Administration';
}

export const PORTAL_NAVIGATION: NavDefinition[] = [
  { id: 'dashboard', label: 'Dashboard', anyOf: ['dashboard.view'], section: 'Workspace' },
  { id: 'farmers', label: 'Farmers', anyOf: ['farmers.view'], section: 'Workspace' },
  { id: 'farm-records', label: 'Farm Records', anyOf: ['farmers.view'], section: 'Workspace' },
  {
    id: 'district-ops',
    label: 'District Operations',
    anyOf: ['farmers.view', 'agriculture.view', 'field_visits.view', 'support.view', 'field_services.view'],
    section: 'Workspace',
  },
  { id: 'services', label: 'Services Desk', anyOf: ['service_requests.view'], section: 'Workspace' },
  { id: 'requests', label: 'Orchard Surveys', anyOf: ['agriculture.view'], section: 'Workspace' },
  { id: 'consultations', label: 'Expert Consultations', anyOf: ['consultations.view'], section: 'Workspace' },
  { id: 'labour', label: 'Farm Labour', anyOf: ['field_services.view'], section: 'Workspace' },
  { id: 'machinery', label: 'Farm Machinery', anyOf: ['field_services.view'], section: 'Workspace' },
  { id: 'agri-bazaar', label: 'Agri Bazaar & Procurement', anyOf: ['agri_bazaar.view', 'procurement.view'], section: 'Workspace' },
  { id: 'collaborations', label: 'Partnerships', anyOf: ['collaborations.view'], section: 'Workspace' },
  { id: 'finance', label: 'Finance & Compliance', anyOf: ['finance.view'], section: 'Workspace' },
  { id: 'notifications', label: 'Marketing & Broadcast', anyOf: ['marketing.view'], section: 'Workspace' },
  { id: 'reports', label: 'Analytics & Reports', anyOf: ['reports.view', 'analytics.view'], section: 'Workspace' },
  { id: 'experts', label: 'Experts Directory', anyOf: ['experts.view'], section: 'Workspace' },
  { id: 'districts', label: 'Districts & Rollout', anyOf: ['districts.manage', 'districts.view'], section: 'Administration' },
  { id: 'access-control', label: 'Users, Roles & Access', anyOf: ['users.view', 'roles.view'], section: 'Administration' },
  { id: 'staff', label: 'Admin Accounts', anyOf: ['users.assign_role'], section: 'Administration' },
  { id: 'voice-clips', label: 'Voice Clips', anyOf: ['voice.review'], section: 'Administration' },
  { id: 'system', label: 'System & Audits', anyOf: ['system.health.view', 'audit_logs.view'], section: 'Administration' },
];

export function navigationFor(permissions: Iterable<string>): NavDefinition[] {
  const set = new Set(permissions);
  return PORTAL_NAVIGATION.filter((n) => n.anyOf.some((p) => set.has(p)));
}

export function canOpenTab(permissions: Iterable<string>, tabId: string): boolean {
  const nav = PORTAL_NAVIGATION.find((n) => n.id === tabId);
  if (!nav) return false;
  const set = new Set(permissions);
  return nav.anyOf.some((p) => set.has(p));
}

export function defaultTabFor(roleKey: string | null | undefined, permissions: Iterable<string>): string | null {
  const perms = [...permissions];
  const role = getRole(roleKey);
  if (role && canOpenTab(perms, role.defaultTab)) return role.defaultTab;
  const first = navigationFor(perms)[0];
  return first ? first.id : null;
}

// ---------------------------------------------------------------------------
// 6. Record-level data scopes
// ---------------------------------------------------------------------------

/**
 * 'all'      → any record in the module (subject to permissions)
 * 'assigned' → only records assigned to the principal, or not yet assigned
 *              (so a request can be picked up). Applies to state-changing
 *              operations on agricultural / service records.
 * Roles not listed default to 'all'.
 */
export type DataScope = 'all' | 'assigned';

export const ROLE_DATA_SCOPES: Partial<Record<RoleKey, Partial<Record<string, DataScope>>>> = {
  AGRONOMY_EXPERT: {
    agriculture: 'assigned',
    service_requests: 'assigned',
    consultations: 'assigned',
    field_visits: 'assigned',
  },
};

export function dataScopeFor(roleKey: string | null | undefined, module: string): DataScope {
  if (!roleKey) return 'all';
  return ROLE_DATA_SCOPES[roleKey as RoleKey]?.[module] ?? 'all';
}

// ---------------------------------------------------------------------------
// 7. Approval workflow vocabulary
// ---------------------------------------------------------------------------

export const APPROVAL_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

// ---------------------------------------------------------------------------
// 8. District scope (geographical data partitioning)
// ---------------------------------------------------------------------------

/**
 * Roles with company-wide district access. Every other staff account only
 * sees records of the districts it is assigned to (district_staff_assignments),
 * plus legacy records that are not attributed to any district. Resolved by the
 * API gateway from the database and forwarded to services as `x-user-districts`.
 */
export const COMPANY_WIDE_ROLES: RoleKey[] = ['SUPER_ADMIN'];

/** '*' = all districts; otherwise the explicit list of district ids. */
export type DistrictScope = '*' | string[];

export const isCompanyWideRole = (roleKey: string | null | undefined): boolean =>
  !!roleKey && (COMPANY_WIDE_ROLES as string[]).includes(roleKey);

/** '-' encodes "no districts" so the header is never empty (an empty header could be dropped in transit). */
export function serializeDistrictScope(scope: DistrictScope): string {
  if (scope === '*') return '*';
  return scope.length ? scope.join(',') : '-';
}

/** Missing / malformed header → no districts (fail closed). */
export function parseDistrictScope(header: string | null | undefined): DistrictScope {
  if (header === '*') return '*';
  if (!header || header === '-') return [];
  return header.split(',').map((s) => s.trim()).filter(Boolean);
}

export function canAccessDistrict(scope: DistrictScope, districtId: string | null | undefined): boolean {
  if (scope === '*') return true;
  if (!districtId) return true; // legacy / company-level record with no district attribution
  return scope.includes(districtId);
}

// ---------------------------------------------------------------------------
// 9. Data environments (demo / test / production separation)
// ---------------------------------------------------------------------------

export const DATA_ENVIRONMENTS = ['PRODUCTION', 'DEMO', 'TEST'] as const;
export type DataEnvironment = (typeof DATA_ENVIRONMENTS)[number];

/** Header the portal sends to choose which environment a read shows. Never mixes environments. */
export const DATA_ENVIRONMENT_HEADER = 'x-data-environment';

export function parseDataEnvironment(value: unknown): DataEnvironment {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return (DATA_ENVIRONMENTS as readonly string[]).includes(v) ? (v as DataEnvironment) : 'PRODUCTION';
}
