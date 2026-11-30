import { prisma } from '../config/db.js';
import { logger } from '../config/logger.js';
import { getRole, getPermission } from './catalog.js';
import {
  AuditEntry,
  AuditQuery,
  AuditRecord,
  FinanceSummary,
  PaymentTransactionRecord,
  RbacRepository,
  ReconciliationRecord,
  RoleRecord,
  ScopedResourceType,
  StaffAccount,
  StaffAccountType,
} from './repository.js';

/** Prisma error raised when a table has not been created yet (migration not applied). */
const isMissingTable = (err: any) => err?.code === 'P2021' || /does not exist/i.test(String(err?.message || ''));

let warnedMissingRbacTables = false;
const warnMissing = (what: string, err: unknown) => {
  if (!warnedMissingRbacTables) {
    warnedMissingRbacTables = true;
    logger.warn(
      { err: (err as any)?.message, what },
      'RBAC tables not found — falling back to catalog default permissions. Apply prisma/migrations-sql/20261130_rbac.sql and run `npm run rbac:seed`.'
    );
  }
};

const staffSelect = {
  id: true,
  name: true,
  email: true,
  staffRole: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

const fromAdmin = (a: any): StaffAccount => ({
  id: a.id,
  accountType: 'ADMIN',
  name: a.name,
  email: a.email ?? null,
  phoneNumber: a.mobileNumber ?? null,
  staffRole: a.staffRole ?? null,
  isActive: a.isActive !== false,
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
});

const fromExpert = (e: any): StaffAccount => ({
  id: e.id,
  accountType: 'EXPERT',
  name: e.name,
  email: e.email ?? null,
  phoneNumber: e.phoneNumber ?? null,
  staffRole: e.staffRole ?? null,
  isActive: e.isActive !== false,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});

const toRecon = (r: any): ReconciliationRecord => ({
  id: r.id,
  paymentTransactionId: r.paymentTransactionId,
  proposedStatus: r.proposedStatus,
  amount: r.amount,
  note: r.note,
  status: r.status,
  submittedById: r.submittedById,
  submittedByRole: r.submittedByRole,
  reviewedById: r.reviewedById,
  reviewedByRole: r.reviewedByRole,
  reviewNote: r.reviewNote,
  reviewedAt: r.reviewedAt,
  createdAt: r.createdAt,
});

export class PrismaRbacRepository implements RbacRepository {
  async findStaff(id: string, hint?: StaffAccountType): Promise<StaffAccount | null> {
    const lookupAdmin = () =>
      prisma.admin.findUnique({ where: { id }, select: { ...staffSelect, mobileNumber: true } });
    const lookupExpert = () =>
      prisma.expert.findUnique({ where: { id }, select: { ...staffSelect, phoneNumber: true } });

    if (hint === 'ADMIN') {
      const a = await lookupAdmin();
      if (a) return fromAdmin(a);
      const e = await lookupExpert();
      return e ? fromExpert(e) : null;
    }
    if (hint === 'EXPERT') {
      const e = await lookupExpert();
      if (e) return fromExpert(e);
      const a = await lookupAdmin();
      return a ? fromAdmin(a) : null;
    }
    const [a, e] = await Promise.all([lookupAdmin(), lookupExpert()]);
    if (a) return fromAdmin(a);
    if (e) return fromExpert(e);
    return null;
  }

  async getRolePermissions(roleKey: string): Promise<string[] | null> {
    try {
      const role = await prisma.rbacRole.findUnique({
        where: { key: roleKey },
        select: { permissions: { select: { permissionKey: true } } },
      });
      if (!role) return null;
      return role.permissions.map((p) => p.permissionKey);
    } catch (err) {
      if (isMissingTable(err)) {
        warnMissing('rbac_roles', err);
        return null;
      }
      throw err;
    }
  }

  async listRoles(): Promise<RoleRecord[]> {
    try {
      const rows = await prisma.rbacRole.findMany({
        include: { permissions: { select: { permissionKey: true } } },
      });
      return rows.map((r) => ({
        key: r.key,
        name: r.name,
        description: r.description,
        accountType: r.accountType,
        isImmutable: r.isImmutable,
        permissions: r.permissions.map((p) => p.permissionKey),
      }));
    } catch (err) {
      if (isMissingTable(err)) {
        warnMissing('rbac_roles', err);
        return [];
      }
      throw err;
    }
  }

  async listStaff(): Promise<StaffAccount[]> {
    const [admins, experts] = await Promise.all([
      prisma.admin.findMany({ select: { ...staffSelect, mobileNumber: true }, orderBy: { createdAt: 'asc' } }),
      prisma.expert.findMany({ select: { ...staffSelect, phoneNumber: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    return [...admins.map(fromAdmin), ...experts.map(fromExpert)];
  }

  async countActiveByRole(roleKey: string): Promise<number> {
    const [a, e] = await Promise.all([
      prisma.admin.count({ where: { staffRole: roleKey, isActive: true } }),
      prisma.expert.count({ where: { staffRole: roleKey, isActive: true } }),
    ]);
    return a + e;
  }

  async updateStaffRole(id: string, accountType: StaffAccountType, roleKey: string): Promise<StaffAccount> {
    if (accountType === 'ADMIN') {
      return fromAdmin(
        await prisma.admin.update({ where: { id }, data: { staffRole: roleKey }, select: { ...staffSelect, mobileNumber: true } })
      );
    }
    return fromExpert(
      await prisma.expert.update({ where: { id }, data: { staffRole: roleKey }, select: { ...staffSelect, phoneNumber: true } })
    );
  }

  async setStaffActive(id: string, accountType: StaffAccountType, isActive: boolean): Promise<StaffAccount> {
    if (accountType === 'ADMIN') {
      return fromAdmin(
        await prisma.admin.update({ where: { id }, data: { isActive }, select: { ...staffSelect, mobileNumber: true } })
      );
    }
    return fromExpert(
      await prisma.expert.update({ where: { id }, data: { isActive }, select: { ...staffSelect, phoneNumber: true } })
    );
  }

  async replaceRolePermissions(roleKey: string, permissions: string[], actorUserId: string): Promise<void> {
    const role = getRole(roleKey);
    if (!role) throw new Error(`Unknown role ${roleKey}`);
    await prisma.$transaction(async (tx) => {
      await tx.rbacRole.upsert({
        where: { key: roleKey },
        update: {},
        create: {
          key: role.key,
          name: role.name,
          description: role.description,
          accountType: role.accountType,
          isImmutable: Boolean(role.immutable),
        },
      });
      // Make sure every referenced permission row exists (FK integrity)
      for (const key of permissions) {
        const def = getPermission(key);
        if (!def) continue;
        await tx.rbacPermission.upsert({
          where: { key },
          update: {},
          create: {
            key,
            module: def.module,
            action: def.action,
            label: def.label,
            description: def.description,
            founderOnly: Boolean(def.founderOnly),
            sensitive: Boolean(def.sensitive),
          },
        });
      }
      await tx.rbacRolePermission.deleteMany({ where: { roleKey } });
      if (permissions.length) {
        await tx.rbacRolePermission.createMany({
          data: permissions.map((permissionKey) => ({ roleKey, permissionKey, grantedBy: actorUserId })),
          skipDuplicates: true,
        });
      }
    });
  }

  async writeAudit(entry: AuditEntry): Promise<void> {
    try {
      await prisma.accessAuditLog.create({
        data: {
          actorUserId: entry.actorUserId ?? null,
          actorRole: entry.actorRole ?? null,
          actorEmail: entry.actorEmail ?? null,
          action: entry.action,
          module: entry.module,
          resourceType: entry.resourceType ?? null,
          resourceId: entry.resourceId ?? null,
          outcome: entry.outcome ?? 'SUCCESS',
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          requestId: entry.requestId ?? null,
          previousValue: (entry.previousValue ?? undefined) as any,
          newValue: (entry.newValue ?? undefined) as any,
          metadata: (entry.metadata ?? undefined) as any,
        },
      });
    } catch (err) {
      // Never lose an audit event silently: emit it to the structured log stream.
      logger.warn({ audit: entry, err: (err as any)?.message }, 'Access audit persisted to log stream only');
    }
  }

  async listAudit(query: AuditQuery): Promise<AuditRecord[]> {
    try {
      const rows = await prisma.accessAuditLog.findMany({
        where: {
          ...(query.module ? { module: query.module } : {}),
          ...(query.action ? { action: query.action } : {}),
          ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
          ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(query.limit ?? 100, 1), 500),
      });
      return rows as unknown as AuditRecord[];
    } catch (err) {
      if (isMissingTable(err)) {
        warnMissing('access_audit_logs', err);
        return [];
      }
      throw err;
    }
  }

  async getStaffDistrictIds(staffId: string): Promise<string[]> {
    const rows = await prisma.districtStaffAssignment.findMany({ where: { staffId }, select: { districtId: true } });
    return [...new Set(rows.map((r) => r.districtId))].sort();
  }

  async getAssignedExpertId(type: ScopedResourceType, id: string) {
    const select = { id: true, expertId: true } as const;
    let row: { id: string; expertId: string | null } | null = null;
    switch (type) {
      case 'orchard_request':
        row = await prisma.orchardRequest.findUnique({ where: { id }, select });
        break;
      case 'fertilizer_request':
        row = await prisma.fertilizerRequest.findUnique({ where: { id }, select });
        break;
      case 'disease_request':
        row = await prisma.diseaseRequest.findUnique({ where: { id }, select });
        break;
      case 'consultation':
        row = await prisma.consultation.findUnique({ where: { id }, select });
        break;
    }
    return { exists: Boolean(row), expertId: row?.expertId ?? null };
  }

  async financeSummary(env = 'PRODUCTION'): Promise<FinanceSummary> {
    const groups = await prisma.paymentTransaction.groupBy({
      by: ['status'],
      where: { order: { dataEnvironment: env } },
      _count: { _all: true },
      _sum: { amount: true },
    });
    let openReconciliations = 0;
    try {
      openReconciliations = await prisma.financeReconciliation.count({
        where: { status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'] } },
      });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
    }
    const byStatus: FinanceSummary['byStatus'] = {};
    let total = 0;
    for (const g of groups) {
      byStatus[g.status] = { count: g._count._all, amount: g._sum.amount ?? 0 };
      total += g._count._all;
    }
    return { totalTransactions: total, byStatus, openReconciliations };
  }

  async listPaymentTransactions(limit: number, env = 'PRODUCTION'): Promise<PaymentTransactionRecord[]> {
    const rows = await prisma.paymentTransaction.findMany({
      where: { order: { dataEnvironment: env } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { order: { select: { orderNumber: true, dataEnvironment: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      orderNumber: r.order?.orderNumber ?? null,
      amount: r.amount,
      gateway: r.gateway,
      status: r.status,
      transactionRef: r.transactionRef,
      rawResponse: r.rawResponse,
      createdAt: r.createdAt,
      dataEnvironment: r.order?.dataEnvironment ?? 'PRODUCTION',
    }));
  }

  async getPaymentTransaction(id: string): Promise<PaymentTransactionRecord | null> {
    const r = await prisma.paymentTransaction.findUnique({
      where: { id },
      include: { order: { select: { orderNumber: true, dataEnvironment: true } } },
    });
    if (!r) return null;
    return {
      dataEnvironment: r.order?.dataEnvironment ?? 'PRODUCTION',
      id: r.id,
      orderId: r.orderId,
      orderNumber: r.order?.orderNumber ?? null,
      amount: r.amount,
      gateway: r.gateway,
      status: r.status,
      transactionRef: r.transactionRef,
      rawResponse: r.rawResponse,
      createdAt: r.createdAt,
    };
  }

  async listReconciliations(limit: number): Promise<ReconciliationRecord[]> {
    try {
      const rows = await prisma.financeReconciliation.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
      return rows.map(toRecon);
    } catch (err) {
      if (isMissingTable(err)) return [];
      throw err;
    }
  }

  async getReconciliation(id: string): Promise<ReconciliationRecord | null> {
    const r = await prisma.financeReconciliation.findUnique({ where: { id } });
    return r ? toRecon(r) : null;
  }

  async hasOpenReconciliation(paymentTransactionId: string): Promise<boolean> {
    const n = await prisma.financeReconciliation.count({
      where: { paymentTransactionId, status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'] } },
    });
    return n > 0;
  }

  async createReconciliation(data: {
    paymentTransactionId: string;
    proposedStatus: string;
    amount: number;
    note: string | null;
    submittedById: string;
    submittedByRole: string;
  }): Promise<ReconciliationRecord> {
    return toRecon(await prisma.financeReconciliation.create({ data: { ...data, status: 'SUBMITTED' } }));
  }

  async reviewReconciliation(
    id: string,
    data: { status: 'APPROVED' | 'REJECTED'; reviewedById: string; reviewedByRole: string; reviewNote: string | null }
  ): Promise<ReconciliationRecord> {
    // Conditional update: only an open reconciliation can be decided (prevents double approval races)
    const result = await prisma.financeReconciliation.updateMany({
      where: { id, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, submittedById: { not: data.reviewedById } },
      data: { ...data, reviewedAt: new Date() },
    });
    if (result.count !== 1) throw new Error('RECONCILIATION_NOT_OPEN');
    return toRecon(await prisma.financeReconciliation.findUniqueOrThrow({ where: { id } }));
  }
}
