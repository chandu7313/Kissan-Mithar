import { apiClient } from './client.js';
import { AnalyticsSummary } from '../types/index.js';

export interface ExecutiveSummary {
  timeRange: '7d' | '30d' | '90d' | 'all';
  periodLabel: string;
  farmers: {
    total: number;
    newInPeriod: number;
    totalDevices: number;
    activeDevices30d: number;
  };
  services: {
    totalActive: number;
    totalCompleted: number;
    orchards: { total: number; byStatus: Record<string, number> };
    fertilizers: { total: number; byStatus: Record<string, number> };
    diseases: { total: number; byStatus: Record<string, number> };
    labour: { total: number; byStatus: Record<string, number> };
    consultations: { total: number; byStatus: Record<string, number> };
  };
  bazaar: {
    totalListings: number;
    activeListings: number;
    totalProcurementRequests: number;
    activeProcurementRequests: number;
    totalMatches: number;
  };
  staff: {
    totalAdmins: number;
    totalExperts: number;
  };
  recentEvents: Array<{
    id: string;
    service: string;
    serviceName: string;
    farmerName: string;
    village: string;
    status: string;
    timestamp: string;
  }>;
}

export class AnalyticsApi {
  static async getSummary(): Promise<AnalyticsSummary> {
    const response = await apiClient.get('/analytics/summary');
    return response.data?.data;
  }

  static async getExecutiveSummary(timeRange: '7d' | '30d' | '90d' | 'all' = '30d'): Promise<ExecutiveSummary> {
    const response = await apiClient.get(`/analytics/executive-summary?timeRange=${timeRange}`);
    return response.data?.data;
  }
}

export interface TrendPoint {
  month: string;
  label: string;
  farmers: number;
  serviceRequests: number;
  consultations: number;
  bazaar: number;
}

export interface TrendDelta {
  current: number;
  previous: number;
  changePct: number | null;
}

export interface TrendsResponse {
  months: number;
  series: TrendPoint[];
  deltas: { farmers: TrendDelta; serviceRequests: TrendDelta; consultations: TrendDelta; bazaar: TrendDelta };
  generatedAt: string;
}

export interface WeatherSnapshot {
  current: { tempC: number; feelsLikeC: number; humidity: number; conditionText: string; windKph: number; precipitationMm: number };
  forecast: Array<{ date: string; dayName: string; maxTempC: number; minTempC: number; rainProbability: number; conditionText: string }>;
  agricultureAlerts: Array<{ id: string; severity: string; title: string; message: string }>;
  source?: 'live' | 'simulated';
}

export class InsightsApi {
  /** Monthly series and 30-day deltas computed from live tables. */
  static async getTrends(months = 6): Promise<TrendsResponse> {
    const response = await apiClient.get(`/analytics/trends?months=${months}`);
    return response.data?.data;
  }

  static async getWeather(lat: number, lon: number): Promise<WeatherSnapshot> {
    const response = await apiClient.get(`/weather?lat=${lat}&lon=${lon}`);
    return response.data?.data;
  }
}
