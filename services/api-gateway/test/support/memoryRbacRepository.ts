import crypto from 'crypto';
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
} from '../../src/rbac/repository.js';
import { getRole } from '../../src/rbac/catalog.js';

/**
 * In-memory RbacRepository used by the authorization test-suite so the real
 * rules run end-to-end without any database.
 */
export class MemoryRbacRepository implements RbacRepository {
  staff = new Map<string, StaffAccount>();
  rolePermissions = new Map<string, string[]>();
  audit: AuditRecord[] = [];
  assignments = new Map<string, string | null>(); // `${type}:${id}` → expertId
  districtAssignments = new Map<string, string[]>(); // staffId → districtIds
  transactions = new Map<string, PaymentTransactionRecord>();
  reconciliations = new Map<string, ReconciliationRecord>();

  addStaff(s: Partial<StaffAccount> & { id: string; staffRole: string | null; accountType: StaffAccountType }) {
    this.staff.set(s.id, {
      name: s.id,
      email: `${s.id.toLowerCase()}@example.test`,
      phoneNumber: '+919800000000',
      isActive: true,
      ...s,
    } as StaffAccount);
  }

  async findStaff(id: string) {
    const s = this.staff.get(id);
    return s ? { ...s } : null;
  }
  async getStaffDistrictIds(staffId: string) {
    return [...(this.districtAssignments.get(staffId) ?? [])].sort();
  }
  async getRolePermissions(roleKey: string) {
    return this.rolePermissions.has(roleKey) ? [...this.rolePermissions.get(roleKey)!] : null;
  }
  async listRoles(): Promise<RoleRecord[]> {
    return [...this.rolePermissions.entries()].map(([key, permissions]) => ({
      key,
      name: getRole(key)?.name ?? key,
      description: null,
      accountType: getRole(key)?.accountType ?? 'ADMIN',
      isImmutable: key === 'SUPER_ADMIN',
      permissions,
    }));
  }
  async listStaff() {
    return [...this.staff.values()].map((s) => ({ ...s }));
  }
  async countActiveByRole(roleKey: string) {
    return [...this.staff.values()].filter((s) => s.staffRole === roleKey && s.isActive).length;
  }
  async updateStaffRole(id: string, _t: StaffAccountType, roleKey: string) {
    const s = this.staff.get(id)!;
    s.staffRole = roleKey;
    return { ...s };
  }
  async setStaffActive(id: string, _t: StaffAccountType, isActive: boolean) {
    const s = this.staff.get(id)!;
    s.isActive = isActive;
    return { ...s };
  }
  async replaceRolePermissions(roleKey: string, permissions: string[]) {
    this.rolePermissions.set(roleKey, [...permissions]);
  }
  async writeAudit(entry: AuditEntry) {
    this.audit.unshift({ ...entry, id: crypto.randomUUID(), createdAt: new Date() });
  }
  async listAudit(q: AuditQuery) {
    return this.audit
      .filter((a) => (!q.module || a.module === q.module) && (!q.action || a.action === q.action))
      .slice(0, q.limit ?? 100);
  }
  async getAssignedExpertId(type: ScopedResourceType, id: string) {
    const key = `${type}:${id}`;
    return { exists: this.assignments.has(key), expertId: this.assignments.get(key) ?? null };
  }
  async financeSummary(): Promise<FinanceSummary> {
    return { totalTransactions: this.transactions.size, byStatus: {}, openReconciliations: 0 };
  }
  async listPaymentTransactions(limit: number) {
    return [...this.transactions.values()].slice(0, limit);
  }
  async getPaymentTransaction(id: string) {
    return this.transactions.get(id) ?? null;
  }
  async listReconciliations(limit: number) {
    return [...this.reconciliations.values()].slice(0, limit);
  }
  async getReconciliation(id: string) {
    return this.reconciliations.get(id) ?? null;
  }
  async hasOpenReconciliation(txId: string) {
    return [...this.reconciliations.values()].some(
      (r) => r.paymentTransactionId === txId && ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'].includes(r.status)
    );
  }
  async createReconciliation(d: any) {
    const rec: ReconciliationRecord = {
      id: crypto.randomUUID(),
      status: 'SUBMITTED',
      reviewedById: null,
      reviewedByRole: null,
      reviewNote: null,
      reviewedAt: null,
      createdAt: new Date(),
      ...d,
    };
    this.reconciliations.set(rec.id, rec);
    return rec;
  }
  async reviewReconciliation(id: string, d: any) {
    const rec = this.reconciliations.get(id);
    if (!rec || !['SUBMITTED', 'UNDER_REVIEW'].includes(rec.status) || rec.submittedById === d.reviewedById) {
      throw new Error('RECONCILIATION_NOT_OPEN');
    }
    Object.assign(rec, d, { reviewedAt: new Date() });
    return { ...rec };
  }
}
