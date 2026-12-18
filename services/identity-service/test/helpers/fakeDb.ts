/**
 * A tiny in-memory stand-in for the Prisma tables the login code uses (phone_otps,
 * auth_sessions, farmers, auth_audit_logs). It understands only the query shapes that code
 * sends: equality, null, { lt }, { gte }, OR, orderBy createdAt, and { increment }.
 */
import crypto from 'crypto';

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') return (condition as Row[]).some((sub) => matches(row, sub));
    const value = row[key];
    if (condition === null) return value === null || value === undefined;
    if (condition instanceof Date) return value instanceof Date && value.getTime() === condition.getTime();
    if (condition && typeof condition === 'object' && 'lt' in condition) {
      return value instanceof Date && value.getTime() < (condition.lt as Date).getTime();
    }
    if (condition && typeof condition === 'object' && 'gte' in condition) {
      return value instanceof Date && value.getTime() >= (condition.gte as Date).getTime();
    }
    return value === condition;
  });
}

function apply(row: Row, data: Row): Row {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    row[key] = value && typeof value === 'object' && 'increment' in value ? (row[key] ?? 0) + value.increment : value;
  }
  return row;
}

export class FakeTable {
  rows: Row[] = [];
  constructor(private defaults: () => Row = () => ({})) {}

  private one(where: Row): Row | undefined {
    return this.rows.find((r) => matches(r, where));
  }

  create = async ({ data }: { data: Row }) => {
    const row = { id: crypto.randomUUID(), createdAt: new Date(), ...this.defaults(), ...data };
    this.rows.push(row);
    return { ...row };
  };
  findUnique = async ({ where }: { where: Row }) => {
    const row = this.one(where);
    return row ? { ...row } : null;
  };
  findFirst = async ({ where, orderBy }: { where?: Row; orderBy?: Row } = {}) => {
    let found = this.rows.filter((r) => matches(r, where));
    if (orderBy?.createdAt === 'desc') found = [...found].sort((a, b) => b.createdAt - a.createdAt);
    return found[0] ? { ...found[0] } : null;
  };
  findMany = async ({ where }: { where?: Row } = {}) => this.rows.filter((r) => matches(r, where)).map((r) => ({ ...r }));
  update = async ({ where, data }: { where: Row; data: Row }) => {
    const row = this.one(where);
    if (!row) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
    return { ...apply(row, data) };
  };
  updateMany = async ({ where, data }: { where: Row; data: Row }) => {
    const found = this.rows.filter((r) => matches(r, where));
    found.forEach((r) => apply(r, data));
    return { count: found.length };
  };
  delete = async ({ where }: { where: Row }) => {
    const row = this.one(where);
    if (!row) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
    this.rows = this.rows.filter((r) => r !== row);
    return { ...row };
  };
  deleteMany = async ({ where }: { where?: Row } = {}) => {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !matches(r, where));
    return { count: before - this.rows.length };
  };
  upsert = async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
    const row = this.one(where);
    if (row) return { ...apply(row, update) };
    return this.create({ data: create });
  };
  /** The stored row itself (not a copy), for tests that move a clock or inspect a column. */
  raw = (where: Row): Row | undefined => this.one(where);
}

export function installFakeDb(prisma: any) {
  const db = {
    phoneOtp: new FakeTable(() => ({ attempts: 0, consumedAt: null, providerRef: null })),
    authSession: new FakeTable(() => ({ lastUsedAt: new Date(), revokedAt: null, revokeReason: null, replacedById: null })),
    farmer: new FakeTable(() => ({ photoUrl: null, dataEnvironment: 'PRODUCTION', sourceType: null, nameLatin: null, nameSource: null, nameConfirmedAt: null })),
    authAuditLog: new FakeTable(() => ({ timestamp: new Date() })),
    geoState: new FakeTable(),
    geoDistrict: new FakeTable(() => ({ operationalStatus: 'PLANNED' })),
    geoMandal: new FakeTable(() => ({ isActive: true })),
    geoVillage: new FakeTable(() => ({ isActive: true })),
    farmerLocationChange: new FakeTable(),
  };
  for (const [name, table] of Object.entries(db)) prisma[name] = table;
  return db;
}

/** A fake SMS provider: remembers what it "sent"; can be told to fail. */
export function fakeSender() {
  const sent: Array<{ phone: string; code: string }> = [];
  const sender = {
    name: 'FAKE_SMS',
    fail: false,
    sent,
    async sendOtp(phone: string, code: string) {
      if (sender.fail) return { success: false, message: 'provider down' };
      sent.push({ phone, code });
      return { success: true, message: 'sent', requestId: `req-${sent.length}` };
    },
  };
  return sender;
}

export function checker(label: string) {
  let passed = 0;
  let failed = 0;
  const assert = (cond: unknown, name: string, detail?: unknown) => {
    if (cond) {
      console.log(`✅ PASS: ${name}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${name}`, detail ?? '');
      failed++;
    }
  };
  const done = () => {
    console.log(`\n📊 ${label}: ${passed} PASSED, ${failed} FAILED`);
    if (failed > 0) process.exitCode = 1;
  };
  return { assert, done };
}
