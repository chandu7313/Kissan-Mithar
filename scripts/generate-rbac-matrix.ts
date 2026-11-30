/**
 * Regenerates docs/rbac/ROLE_PERMISSION_MATRIX.md from shared/rbac/catalog.ts.
 *   cd services/api-gateway && npx tsx ../../scripts/generate-rbac-matrix.ts
 */
import { writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import {
  RBAC_MODULES,
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  ROLE_DATA_SCOPES,
  FIELD_POLICIES,
  defaultPermissionsForRole,
  navigationFor,
} from '../shared/rbac/catalog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const short: Record<string, string> = {
  SUPER_ADMIN: 'FDR',
  SYSTEM_ADMIN: 'SYS',
  OPERATIONS_MANAGER: 'OPS',
  AGRONOMY_EXPERT: 'AGR',
  PROCUREMENT_MANAGER: 'PRC',
  FARMER_SUPPORT: 'SUP',
  FIELD_COORDINATOR: 'FLD',
  FINANCE_COMPLIANCE: 'FIN',
  MARKETING_MANAGER: 'MKT',
  BUSINESS_ANALYST: 'BA',
};
const sets = Object.fromEntries(RBAC_ROLES.map((r) => [r.key, new Set(defaultPermissionsForRole(r.key))]));

let md = `# Role → Permission Matrix

> **Generated** from \`shared/rbac/catalog.ts\` by \`scripts/generate-rbac-matrix.ts\`. Do not edit by hand.
> These are the **default** grants. The Founder can adjust non-founder roles at runtime
> (Users, Roles & Access → Permission Matrix); runtime overrides live in \`rbac_role_permissions\`.

## Roles

| Code | Role key | Name | Account table | Landing workspace | # perms |
|---|---|---|---|---|---|
${RBAC_ROLES.map((r) => `| ${short[r.key]} | \`${r.key}\` | ${r.name} | \`${r.accountType === 'ADMIN' ? 'admins' : 'experts'}\` | \`${r.defaultTab}\` | ${sets[r.key].size} |`).join('\n')}

Legend: ✓ granted · — denied · 🔒 founder-only (never delegable) · ⚠ sensitive data

## Permissions by module

| Permission | ${RBAC_ROLES.map((r) => short[r.key]).join(' | ')} |
|---|${RBAC_ROLES.map(() => ':-:').join('|')}|
`;

for (const m of RBAC_MODULES) {
  md += `| **${m.label}** |${RBAC_ROLES.map(() => ' ').join('|')}|\n`;
  for (const p of RBAC_PERMISSIONS.filter((x) => x.module === m.key)) {
    const flag = p.founderOnly ? ' 🔒' : p.sensitive ? ' ⚠' : '';
    md += `| \`${p.key}\`${flag} | ${RBAC_ROLES.map((r) => (sets[r.key].has(p.key) ? '✓' : '—')).join(' | ')} |\n`;
  }
}

md += `
## Portal navigation per role (generated)

| Role | Sidebar workspaces |
|---|---|
${RBAC_ROLES.map((r) => `| ${r.name} | ${navigationFor(sets[r.key]).map((n) => n.label).join(', ')} |`).join('\n')}

## Record-level data scopes

| Role | Module | Scope |
|---|---|---|
${Object.entries(ROLE_DATA_SCOPES)
  .flatMap(([role, mods]) => Object.entries(mods ?? {}).map(([mod, scope]) => `| ${role} | ${mod} | \`${scope}\` — only records assigned to the user, or unassigned |`))
  .join('\n')}

All other role/module combinations use scope \`all\` (still subject to permissions).

## Field-level protection (applied by the gateway to every staff JSON response)

| Policy | Unlocked by | Without permission | Fields |
|---|---|---|---|
${Object.entries(FIELD_POLICIES)
  .map(([name, p]) => `| ${name} | \`${p.permission}\` | ${p.mode === 'mask' ? 'masked (e.g. \`••••••5678\`)' : 'removed'} | ${p.keys.map((k) => `\`${k}\``).join(', ')} |`)
  .join('\n')}
`;

writeFileSync(join(root, 'docs/rbac/ROLE_PERMISSION_MATRIX.md'), md);
console.log('✓ docs/rbac/ROLE_PERMISSION_MATRIX.md');
