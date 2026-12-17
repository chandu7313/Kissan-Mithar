import { apiClient } from './client.js';

/**
 * Farm Records: the record books farmers keep in the app, copied to their accounts.
 * Read-only for staff (farmers.view). Opening one farmer's book is audited.
 */

export interface FarmRecordTotals {
  farmers: number;
  fields: number;
  acres: number;
  records: number;
  investment: number;
  income: number;
  received: number;
  pendingFromBuyers: number;
  owedToShops: number;
}

export interface FarmRecordsSummary {
  totals: FarmRecordTotals;
  byDistrict: Array<{ district: string; farmers: number; acres: number; records: number; investment: number; income: number }>;
  byCrop: Array<{ crop: string; farmers: number; acres: number; investment: number; income: number }>;
  byCategory: Record<string, number>;
  lastSyncAt: string | null;
}

export interface FarmRecordsListItem {
  farmerId: string;
  fieldsCount: number;
  acres: number;
  recordsCount: number;
  investment: number;
  income: number;
  received: number;
  pendingFromBuyers: number;
  owedToShops: number;
  lastRecordAt: string | null;
  updatedAt: string;
  farmer: { name: string; phoneNumber: string; village: string | null; district: string | null };
}

/** Mirrors the app's FarmBook JSON (kissan_mithar_app/lib/features/farm_records/domain/farm_record_models.dart). */
export interface FarmBookJson {
  version?: number;
  fields: Array<{
    id: string;
    number: number;
    acres: number;
    nickname?: string | null;
    treeCount?: number | null;
    plantingYear?: number | null;
    seasons: Array<{ id: string; cropId: string; season: string; year: number; startedOn: string; active: boolean }>;
  }>;
  records: Array<{
    id: string;
    kind: 'expense' | 'activity' | 'harvest' | 'sale' | 'problem';
    date: string;
    fieldId?: string | null;
    seasonId?: string | null;
    expenseCategory?: string | null;
    activityType?: string | null;
    problemType?: string | null;
    amount?: number | null;
    quantity?: number | null;
    unit?: string | null;
    pricePerUnit?: number | null;
    workers?: number | null;
    days?: number | null;
    wagePerDay?: number | null;
    buyerName?: string | null;
    paymentStatus?: string | null;
    receivedAmount?: number | null;
    grade?: string | null;
    shopName?: string | null;
    paidAmount?: number | null;
    lumpSum?: boolean;
    shares?: Array<{ fieldId: string; seasonId?: string | null; acres: number }>;
    note?: string | null;
    voiceText?: string | null;
  }>;
}

export interface FarmRecordBookRow {
  farmerId: string;
  book: FarmBookJson;
  clientUpdatedAt: string;
  fieldsCount: number;
  acres: number;
  recordsCount: number;
  investment: number;
  income: number;
  received: number;
  pendingFromBuyers: number;
  owedToShops: number;
  lastRecordAt: string | null;
  crops: Array<{ crop: string; acres: number; investment: number; income: number }>;
  byCategory: Record<string, number>;
  updatedAt: string;
}

export interface FarmerFarmRecords {
  farmer: { id: string; name: string; village: string | null; district: string | null };
  /** Null when the farmer has not synced a book yet. */
  book: FarmRecordBookRow | null;
}

export class FarmRecordsApi {
  static async getSummary(): Promise<FarmRecordsSummary> {
    const res = await apiClient.get('/farm-records/summary');
    return res.data?.data;
  }

  static async listFarmers(params: { q?: string; district?: string; page?: number; pageSize?: number } = {}): Promise<{
    items: FarmRecordsListItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const query = new URLSearchParams();
    if (params.q) query.set('q', params.q);
    if (params.district) query.set('district', params.district);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const res = await apiClient.get(`/farm-records/farmers${query.size ? `?${query}` : ''}`);
    return res.data?.data;
  }

  static async getFarmer(farmerId: string): Promise<FarmerFarmRecords> {
    const res = await apiClient.get(`/farm-records/farmers/${encodeURIComponent(farmerId)}`);
    return res.data?.data;
  }
}
