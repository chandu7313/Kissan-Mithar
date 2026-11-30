/**
 * RBAC persistence boundary.
 *
 * All authorization decisions read trusted, server-side data through this
 * interface. The production implementation uses Prisma against the shared
 * PostgreSQL database; tests use an in-memory implementation so the
 * authorization rules can be exercised without touching any real database.
 */

export type StaffAccountType = 'ADMIN' | 'EXPERT';

export interface StaffAccount {
  id: string;
  accountType: StaffAccountType;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  staffRole: string | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface RoleRecord {
  key: string;
  name: string;
  description: string | null;
  accountType: string;
  isImmutable: boolean;
  permissions: string[];
}

export interface AuditEntry {
  actorUserId?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  action: string;
  module: string;
  resourceType?: string | null;
  resourceId?: string | null;
  outcome?: 'SUCCESS' | 'DENIED' | 'FAILED';
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  metadata?: unknown;
}

export interface AuditRecord extends AuditEntry {
  id: string;
  createdAt: Date;
}

export interface AuditQuery {
  limit?: number;
  module?: string;
  action?: string;
  actorUserId?: string;
  resourceId?: string;
}

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  orderNumber?: string | null;
  amount: number;
  gateway: string;
  status: string;
  transactionRef: string | null;
  rawResponse?: unknown;
  createdAt: Date;
  /** Environment of the parent order (DEMO / TEST / PRODUCTION). */
  dataEnvironment?: string;
}

export interface ReconciliationRecord {
  id: string;
  paymentTransactionId: string;
  proposedStatus: string;
  amount: number;
  note: string | null;
  status: string;
  submittedById: string;
  submittedByRole: string;
  reviewedById: string | null;
  reviewedByRole: string | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface FinanceSummary {
  totalTransactions: number;
  byStatus: Record<string, { count: number; amount: number }>;
  openReconciliations: number;
}

/** Resource types whose state changes are subject to record-level scopes. */
export type ScopedResourceType =
  | 'orchard_request'
  | 'fertilizer_request'
  | 'disease_request'
  | 'consultation';

export interface RbacRepository {
  // --- principals ---------------------------------------------------------
  findStaff(id: string, hint?: StaffAccountType): Promise<StaffAccount | null>;
  /** `null` when the role has never been seeded → caller falls back to catalog defaults. */
  getRolePermissions(roleKey: string): Promise<string[] | null>;
  /** District ids the staff account is assigned to (district_staff_assignments). */
  getStaffDistrictIds(staffId: string): Promise<string[]>;

  // --- administration -----------------------------------------------------
  listRoles(): Promise<RoleRecord[]>;
  listStaff(): Promise<StaffAccount[]>;
  countActiveByRole(roleKey: string): Promise<number>;
  updateStaffRole(id: string, accountType: StaffAccountType, roleKey: string): Promise<StaffAccount>;
  setStaffActive(id: string, accountType: StaffAccountType, isActive: boolean): Promise<StaffAccount>;
  replaceRolePermissions(roleKey: string, permissions: string[], actorUserId: string): Promise<void>;

  // --- audit (append-only) ------------------------------------------------
  writeAudit(entry: AuditEntry): Promise<void>;
  listAudit(query: AuditQuery): Promise<AuditRecord[]>;

  // --- record-level scope -------------------------------------------------
  getAssignedExpertId(type: ScopedResourceType, id: string): Promise<{ exists: boolean; expertId: string | null }>;

  // --- finance reconciliation workflow ------------------------------------
  /** Finance views never mix environments; `env` defaults to PRODUCTION. */
  financeSummary(env?: string): Promise<FinanceSummary>;
  listPaymentTransactions(limit: number, env?: string): Promise<PaymentTransactionRecord[]>;
  getPaymentTransaction(id: string): Promise<PaymentTransactionRecord | null>;
  listReconciliations(limit: number): Promise<ReconciliationRecord[]>;
  getReconciliation(id: string): Promise<ReconciliationRecord | null>;
  hasOpenReconciliation(paymentTransactionId: string): Promise<boolean>;
  createReconciliation(data: {
    paymentTransactionId: string;
    proposedStatus: string;
    amount: number;
    note: string | null;
    submittedById: string;
    submittedByRole: string;
  }): Promise<ReconciliationRecord>;
  reviewReconciliation(
    id: string,
    data: { status: 'APPROVED' | 'REJECTED'; reviewedById: string; reviewedByRole: string; reviewNote: string | null }
  ): Promise<ReconciliationRecord>;
}

let activeRepository: RbacRepository | null = null;

export function setRbacRepository(repo: RbacRepository): void {
  activeRepository = repo;
}

export async function getRbacRepository(): Promise<RbacRepository> {
  if (!activeRepository) {
    const { PrismaRbacRepository } = await import('./prismaRepository.js');
    activeRepository = new PrismaRbacRepository();
  }
  return activeRepository;
}
