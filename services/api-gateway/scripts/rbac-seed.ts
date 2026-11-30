/**
 * Idempotent RBAC catalog seed.
 *
 *   npm run rbac:seed                 # apply
 *   npm run rbac:seed -- --dry-run    # print the plan only
 *   npm run rbac:seed -- --reset=FINANCE_COMPLIANCE   # restore one role to catalog defaults
 *
 * Guarantees:
 *  - Upserts permission & role METADATA from shared/rbac/catalog.ts.
 *  - A role's permission set is written from defaults ONLY when the role is
 *    seeded for the first time (or explicitly --reset). Founder customisations
 *    made through the admin UI are never overwritten.
 *  - Permissions newly added to the catalog are granted to roles whose
 *    defaults include them (existing grants untouched).
 *  - Never touches admins / experts / farmers rows.
 */
import { prisma } from '../src/config/db.js';
import { RBAC_PERMISSIONS, RBAC_ROLES, defaultPermissionsForRole, isRoleKey } from '../src/rbac/catalog.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const resetRoles = args
  .filter((a) => a.startsWith('--reset='))
  .flatMap((a) => a.slice('--reset='.length).split(','))
  .filter(Boolean);

async function main() {
  for (const r of resetRoles) {
    if (!isRoleKey(r)) throw new Error(`--reset: unknown role ${r}`);
  }

  const [existingPerms, existingRoles] = await Promise.all([
    prisma.rbacPermission.findMany({ select: { key: true } }),
    prisma.rbacRole.findMany({ select: { key: true } }),
  ]);
  const permBefore = new Set(existingPerms.map((p) => p.key));
  const roleBefore = new Set(existingRoles.map((r) => r.key));
  const newPermissionKeys = RBAC_PERMISSIONS.map((p) => p.key).filter((k) => !permBefore.has(k));

  console.log(`RBAC seed${dryRun ? ' (dry run)' : ''}`);
  console.log(`  permissions: ${RBAC_PERMISSIONS.length} in catalog, ${newPermissionKeys.length} new`);

  const plan: Array<{ role: string; mode: 'initial' | 'reset' | 'add-new' | 'none'; grant: string[] }> = [];
  for (const role of RBAC_ROLES) {
    const defaults = defaultPermissionsForRole(role.key);
    if (!roleBefore.has(role.key)) plan.push({ role: role.key, mode: 'initial', grant: defaults });
    else if (resetRoles.includes(role.key)) plan.push({ role: role.key, mode: 'reset', grant: defaults });
    else {
      const add = defaults.filter((p) => newPermissionKeys.includes(p));
      plan.push({ role: role.key, mode: add.length ? 'add-new' : 'none', grant: add });
    }
  }
  for (const p of plan) console.log(`  ${p.role.padEnd(20)} ${p.mode.padEnd(8)} ${p.grant.length} permission(s)`);
  if (dryRun) return;

  await prisma.$transaction(
    async (tx) => {
      for (const p of RBAC_PERMISSIONS) {
        const data = {
          module: p.module,
          action: p.action,
          label: p.label,
          description: p.description,
          founderOnly: Boolean(p.founderOnly),
          sensitive: Boolean(p.sensitive),
        };
        await tx.rbacPermission.upsert({ where: { key: p.key }, update: data, create: { key: p.key, ...data } });
      }
      for (const r of RBAC_ROLES) {
        const data = { name: r.name, description: r.description, accountType: r.accountType, isImmutable: Boolean(r.immutable), isSystem: true };
        await tx.rbacRole.upsert({ where: { key: r.key }, update: data, create: { key: r.key, ...data } });
      }
      for (const p of plan) {
        if (p.mode === 'none') continue;
        if (p.mode === 'reset') await tx.rbacRolePermission.deleteMany({ where: { roleKey: p.role } });
        if (p.grant.length) {
          await tx.rbacRolePermission.createMany({
            data: p.grant.map((permissionKey) => ({ roleKey: p.role, permissionKey, grantedBy: 'rbac-seed' })),
            skipDuplicates: true,
          });
        }
      }
      await tx.accessAuditLog.create({
        data: {
          action: 'RBAC_CATALOG_SEEDED',
          module: 'permissions',
          actorRole: 'SYSTEM',
          metadata: { plan: plan.filter((p) => p.mode !== 'none').map((p) => ({ role: p.role, mode: p.mode, count: p.grant.length })) },
        },
      });
    },
    { timeout: 60_000 }
  );
  console.log('✓ RBAC catalog seeded');
}

main()
  .catch((err) => {
    console.error('✗ RBAC seed failed:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
