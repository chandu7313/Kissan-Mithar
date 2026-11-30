/**
 * One-time Founder bootstrap (break-glass).
 *
 *   npm run rbac:bootstrap-founder -- --email=founder@company.com
 *
 * Promotes an EXISTING, active admin account to SUPER_ADMIN — but only when
 * the database has NO active Super Admin. Once a Founder exists, roles can
 * only be assigned through the authenticated admin UI/API (audited), so this
 * script cannot be used to escalate privileges on a running system.
 */
import { prisma } from '../src/config/db.js';

const emailArg = process.argv.find((a) => a.startsWith('--email='));

async function main() {
  const email = emailArg?.slice('--email='.length).trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run rbac:bootstrap-founder -- --email=<existing admin email>');

  const activeFounders = await prisma.admin.count({ where: { staffRole: 'SUPER_ADMIN', isActive: true } });
  if (activeFounders > 0) {
    throw new Error(`Refusing: ${activeFounders} active Founder / Super Admin account(s) already exist. Use the Access Control screen.`);
  }
  const admin = await prisma.admin.findUnique({ where: { email } });
  if (!admin) throw new Error(`No admin account with email ${email}`);
  if (!admin.isActive) throw new Error('Account is deactivated');

  await prisma.$transaction([
    prisma.admin.update({ where: { id: admin.id }, data: { staffRole: 'SUPER_ADMIN' } }),
    prisma.accessAuditLog.create({
      data: {
        action: 'FOUNDER_BOOTSTRAPPED',
        module: 'users',
        actorRole: 'SYSTEM',
        resourceType: 'staff',
        resourceId: admin.id,
        previousValue: { roleKey: admin.staffRole },
        newValue: { roleKey: 'SUPER_ADMIN' },
        metadata: { via: 'scripts/rbac-bootstrap-founder.ts', email },
      },
    }),
  ]);
  console.log(`✓ ${email} is now Founder / Super Admin`);
}

main()
  .catch((err) => {
    console.error('✗', err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
