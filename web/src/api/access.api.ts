import { apiClient } from './client.js';

/** Effective access profile resolved server-side (GET /api/access/me). */
export interface AccessProfile {
  userId: string;
  kind: 'farmer' | 'staff';
  accountType: 'ADMIN' | 'EXPERT' | 'FARMER';
  roleKey: string | null;
  roleName: string;
  name?: string;
  email?: string | null;
  permissions: string[];
  permissionSource: 'database' | 'catalog-default' | 'none';
  roleChangedSinceLogin: boolean;
  navigation: string[];
  defaultTab: string | null;
  dataScopes: Record<string, 'all' | 'assigned'>;
  fieldProtection: Record<string, 'visible' | 'masked' | 'hidden'>;
  resolvedAt: string;
}

export interface StaffMember {
  id: string;
  accountType: 'ADMIN' | 'EXPERT';
  name: string;
  email: string | null;
  phoneNumber: string | null;
  roleKey: string;
  roleName: string;
  isActive: boolean;
  isSelf: boolean;
  createdAt?: string;
}

export interface RoleSummary {
  key: string;
  name: string;
  description: string;
  accountType: 'ADMIN' | 'EXPERT';
  immutable: boolean;
  permissionSource: 'database' | 'catalog-default';
  permissions: string[];
  editablePermissions: string[];
  memberCount: number;
  activeMemberCount: number;
  members: StaffMember[];
}

export interface AccessAuditItem {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  actorEmail: string | null;
  action: string;
  module: string;
  resourceType: string | null;
  resourceId: string | null;
  outcome: string;
  ipAddress: string | null;
  previousValue: unknown;
  newValue: unknown;
  metadata: unknown;
  createdAt: string;
}

export interface PaymentTransactionRow {
  id: string;
  orderId: string;
  orderNumber: string | null;
  amount: number;
  gateway: string;
  status: string;
  transactionRef: string | null;
  createdAt: string;
}

export interface ReconciliationRow {
  id: string;
  paymentTransactionId: string;
  proposedStatus: string;
  amount: number;
  note: string | null;
  status: string;
  submittedById: string;
  submittedByRole: string;
  reviewedById: string | null;
  reviewNote: string | null;
  createdAt: string;
  canReview: boolean;
}

export class AccessApi {
  static async me(): Promise<AccessProfile> {
    // The gateway responds with Cache-Control: no-store
    const res = await apiClient.get('/access/me');
    return res.data.data;
  }
}

export class RbacAdminApi {
  static async roles(): Promise<RoleSummary[]> {
    return (await apiClient.get('/admin/rbac/roles')).data.data;
  }
  static async users(): Promise<StaffMember[]> {
    return (await apiClient.get('/admin/rbac/users')).data.data;
  }
  static async setRolePermissions(roleKey: string, permissions: string[]) {
    return (await apiClient.put(`/admin/rbac/roles/${roleKey}/permissions`, { permissions })).data.data;
  }
  static async resetRole(roleKey: string) {
    return (await apiClient.post(`/admin/rbac/roles/${roleKey}/reset`)).data.data;
  }
  static async changeUserRole(userId: string, roleKey: string): Promise<StaffMember> {
    return (await apiClient.patch(`/admin/rbac/users/${userId}/role`, { roleKey })).data.data;
  }
  static async setUserActive(userId: string, isActive: boolean): Promise<StaffMember> {
    return (await apiClient.patch(`/admin/rbac/users/${userId}/status`, { isActive })).data.data;
  }
  static async audit(params: { module?: string; limit?: number } = {}): Promise<AccessAuditItem[]> {
    return (await apiClient.get('/admin/rbac/audit', { params })).data.data;
  }
}

export class FinanceApi {
  static async summary() {
    return (await apiClient.get('/admin/finance/summary')).data.data as {
      totalTransactions: number;
      byStatus: Record<string, { count: number; amount: number }>;
      openReconciliations: number;
    };
  }
  static async transactions(): Promise<PaymentTransactionRow[]> {
    return (await apiClient.get('/admin/finance/transactions')).data.data;
  }
  static async reconciliations(): Promise<ReconciliationRow[]> {
    return (await apiClient.get('/admin/finance/reconciliations')).data.data;
  }
  static async submitReconciliation(transactionId: string, proposedStatus: string, note: string) {
    return (await apiClient.post(`/admin/finance/transactions/${transactionId}/reconciliations`, { proposedStatus, note })).data.data;
  }
  static async decide(reconciliationId: string, decision: 'approve' | 'reject', note: string) {
    return (await apiClient.post(`/admin/finance/reconciliations/${reconciliationId}/${decision}`, { note })).data.data;
  }
  static async exportCsv(): Promise<Blob> {
    const res = await apiClient.get('/admin/finance/transactions/export', { responseType: 'blob' });
    return res.data;
  }
}

/** Extracts the gateway's error message ({ error: { message } }) from an axios error. */
export const apiErrorMessage = (err: any, fallback = 'Request failed'): string =>
  err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || fallback;
