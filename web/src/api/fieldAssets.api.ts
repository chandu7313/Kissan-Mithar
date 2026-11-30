import { apiClient } from './client.js';

export type MachineryStatus = 'AVAILABLE' | 'RENTED' | 'MAINTENANCE' | 'INACTIVE';
export type LabourGroupStatus = 'AVAILABLE' | 'BUSY' | 'INACTIVE';

export interface MachineryAsset {
  id: string;
  code: string;
  name: string;
  category: string;
  imageUrl: string | null;
  village: string | null;
  district: string;
  state: string;
  rate: number;
  rateUnit: 'per Hour' | 'per Day' | 'per Acre';
  horsepower: string | null;
  implementsAttached: string | null;
  yearModel: string | null;
  ownerName: string;
  ownerPhone: string;
  operatorIncluded: boolean;
  status: MachineryStatus;
  rating: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MachineryMeta {
  total: number;
  byStatus: Partial<Record<MachineryStatus, number>>;
  byCategory: Record<string, number>;
  districts: string[];
  categories: string[];
  statuses: MachineryStatus[];
}

export interface LabourGroup {
  id: string;
  code: string;
  name: string;
  imageUrl: string | null;
  village: string | null;
  district: string;
  state: string;
  workersCount: number;
  wageType: 'Daily Wage' | 'Piece Rate' | 'Contract';
  dailyWage: number | null;
  crops: string | null;
  specialization: string | null;
  experienceYears: number;
  leaderName: string;
  leaderPhone: string;
  status: LabourGroupStatus;
  rating: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LabourGroupMeta {
  total: number;
  totalWorkers: number;
  averageDailyWage: number | null;
  byStatus: Partial<Record<LabourGroupStatus, { groups: number; workers: number }>>;
  districts: string[];
  statuses: LabourGroupStatus[];
}

export type MachineryInput = Omit<MachineryAsset, 'id' | 'code' | 'createdAt' | 'updatedAt' | 'imageUrl' | 'rating' | 'village' | 'notes'> & {
  village?: string | null;
  notes?: string | null;
};
export type LabourGroupInput = Omit<LabourGroup, 'id' | 'code' | 'createdAt' | 'updatedAt' | 'imageUrl' | 'rating' | 'village' | 'notes'> & {
  village?: string | null;
  notes?: string | null;
};

type Filters = { status?: string; district?: string; category?: string; search?: string };

const qs = (f: Filters) => {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v && v !== 'ALL' && p.set(k, v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export class MachineryApi {
  static async list(f: Filters = {}): Promise<{ data: MachineryAsset[]; meta: MachineryMeta }> {
    const res = await apiClient.get(`/machinery${qs(f)}`);
    return { data: res.data.data, meta: res.data.meta };
  }
  static async create(input: MachineryInput): Promise<MachineryAsset> {
    return (await apiClient.post('/machinery', input)).data.data;
  }
  static async update(id: string, patch: Partial<MachineryInput>): Promise<MachineryAsset> {
    return (await apiClient.patch(`/machinery/${id}`, patch)).data.data;
  }
  static async remove(id: string): Promise<void> {
    await apiClient.delete(`/machinery/${id}`);
  }
}

export class LabourGroupApi {
  static async list(f: Filters = {}): Promise<{ data: LabourGroup[]; meta: LabourGroupMeta }> {
    const res = await apiClient.get(`/labour-groups${qs(f)}`);
    return { data: res.data.data, meta: res.data.meta };
  }
  static async create(input: LabourGroupInput): Promise<LabourGroup> {
    return (await apiClient.post('/labour-groups', input)).data.data;
  }
  static async update(id: string, patch: Partial<LabourGroupInput>): Promise<LabourGroup> {
    return (await apiClient.patch(`/labour-groups/${id}`, patch)).data.data;
  }
  static async remove(id: string): Promise<void> {
    await apiClient.delete(`/labour-groups/${id}`);
  }
}
