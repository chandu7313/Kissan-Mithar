import { apiClient } from './client.js';

/** District operations API (geography, district admin, farms, soil, advisory, visits, support, field services, procurement). */

export interface GeoDistrict {
  id: string;
  code: string;
  name: string;
  stateName: string;
  headquarters: string | null;
  operationalStatus: string;
  isOperational: boolean;
  mandalCount: number;
  villageCount: number;
  inScope: boolean;
}
export interface GeoMandal {
  id: string;
  code: string;
  name: string;
  districtId: string;
  villageCount: number;
  villageListStatus: string;
  aliases: Array<{ alias: string; source: string }>;
  sourceReference: string | null;
  verifiedAt: string | null;
}
export interface GeoVillage {
  id: string;
  name: string;
  officialCode: string | null;
  mandalId: string;
  districtId: string;
}
export type MasterValues = Record<string, Array<{ value: string; label: string; labelTe: string | null }>>;

export interface ListMeta {
  total: number;
  page: number;
  pageSize: number;
  dataEnvironment: string;
}
export type Row = Record<string, any> & { id: string; districtName?: string | null; mandalName?: string | null; villageName?: string | null };
export type Filters = Record<string, string | number | boolean | undefined | null>;

const clean = (f: Filters = {}) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'ALL'));
const data = <T,>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

export const GeoApi = {
  districts: () => data<GeoDistrict[]>(apiClient.get('/geo/districts')),
  mandals: (districtId?: string) => data<GeoMandal[]>(apiClient.get('/geo/mandals', { params: clean({ districtId }) })),
  villages: (q: { mandalId?: string; districtId?: string; search?: string }) => data<GeoVillage[]>(apiClient.get('/geo/villages', { params: clean(q) })),
  masterValues: () => data<MasterValues>(apiClient.get('/geo/master-values')),
  crops: () => data<Row[]>(apiClient.get('/geo/crops')),
  resolve: (q: string, type: 'MANDAL' | 'VILLAGE') => data<any>(apiClient.get('/geo/resolve', { params: { q, type } })),
};

export const DistrictsApi = {
  list: () => apiClient.get('/districts').then((r) => r.data as { data: Row[]; meta: { statuses: string[]; serviceKeys: string[] } }),
  get: (id: string) => data<Row>(apiClient.get(`/districts/${id}`)),
  create: (body: Record<string, unknown>) => data<Row>(apiClient.post('/districts', body)),
  update: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/districts/${id}`, body)),
  setStatus: (id: string, operationalStatus: string, note?: string) => data<Row>(apiClient.patch(`/districts/${id}/status`, { operationalStatus, note })),
  setService: (id: string, key: string, body: { status: string; commercialStatus?: string; notes?: string | null }) => data<Row>(apiClient.put(`/districts/${id}/services/${key}`, body)),
  staff: (id: string) => data<{ assignments: Row[]; candidates: Row[] }>(apiClient.get(`/districts/${id}/staff`)),
  assignStaff: (id: string, staffId: string, assignmentRole: string) => data<Row>(apiClient.post(`/districts/${id}/staff`, { staffId, assignmentRole })),
  removeStaff: (id: string, assignmentId: string) => apiClient.delete(`/districts/${id}/staff/${assignmentId}`),
};

const list = (path: string) => (f?: Filters) => apiClient.get(`/district-ops/${path}`, { params: clean(f) }).then((r) => r.data as { data: Row[]; meta: ListMeta });

export const OpsApi = {
  farmers: list('farmers'),
  farmerOverview: (id: string) => data<any>(apiClient.get(`/district-ops/farmers/${id}/overview`)),
  farms: list('farms'),
  createFarm: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/farms', body)),
  cropCycles: list('crop-cycles'),
  createCycle: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/crop-cycles', body)),
  updateCycle: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/crop-cycles/${id}`, body)),
  soilTests: list('soil-tests'),
  reviewSoil: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/soil-tests/${id}/review`, body)),
  advisory: list('advisory-cases'),
  advisoryCase: (id: string) => data<any>(apiClient.get(`/district-ops/advisory-cases/${id}`)),
  createAdvisory: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/advisory-cases', body)),
  assignAdvisory: (id: string, expertId: string) => data<Row>(apiClient.patch(`/district-ops/advisory-cases/${id}/assign`, { expertId })),
  advisoryStatus: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/advisory-cases/${id}/status`, body)),
  advisoryReview: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/advisory-cases/${id}/review`, body)),
  recommendations: list('recommendations'),
  createRecommendation: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/recommendations', body)),
  recommendationApproval: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/recommendations/${id}/approval`, body)),
  visits: list('field-visits'),
  visit: (id: string) => data<any>(apiClient.get(`/district-ops/field-visits/${id}`)),
  createVisit: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/field-visits', body)),
  assignVisit: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/field-visits/${id}/assign`, body)),
  updateVisit: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/field-visits/${id}`, body)),
  tickets: list('support-tickets'),
  ticket: (id: string) => data<any>(apiClient.get(`/district-ops/support-tickets/${id}`)),
  createTicket: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/support-tickets', body)),
  assignTicket: (id: string, staffId: string) => data<Row>(apiClient.patch(`/district-ops/support-tickets/${id}/assign`, { staffId })),
  ticketStatus: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/support-tickets/${id}/status`, body)),
  ticketNote: (id: string, note: string) => apiClient.post(`/district-ops/support-tickets/${id}/notes`, { note, channel: 'INTERNAL' }),
  labourTeams: list('labour-teams'),
  labourRequests: list('labour-requests'),
  assignTeam: (id: string, labourGroupId: string) => data<Row>(apiClient.patch(`/district-ops/labour-requests/${id}/assign-team`, { labourGroupId })),
  labourStatus: (id: string, status: string) => data<Row>(apiClient.patch(`/district-ops/labour-requests/${id}/status`, { status })),
  machinery: list('machinery'),
  bookings: list('machinery-bookings'),
  createBooking: (body: Record<string, unknown>) => data<Row>(apiClient.post('/district-ops/machinery-bookings', body)),
  assignMachine: (id: string, machineryId: string) => data<Row>(apiClient.patch(`/district-ops/machinery-bookings/${id}/assign`, { machineryId })),
  bookingStatus: (id: string, body: Record<string, unknown>) => data<Row>(apiClient.patch(`/district-ops/machinery-bookings/${id}/status`, body)),
  providers: list('providers'),
  experts: (f?: Filters) => apiClient.get('/district-ops/experts', { params: clean(f) }).then((r) => r.data as { data: Row[] }),
  products: (f?: Filters) => apiClient.get('/district-ops/products', { params: clean(f) }).then((r) => r.data as { data: Row[] }),
  procurement: (f?: Filters) => data<{ sellerRequests: Row[]; buyerRequests: Row[]; byCommodity: Row[]; byStage: Record<string, number> }>(apiClient.get('/district-ops/procurement', { params: clean(f) })),
  procurementStage: (id: string, stage: string, note?: string) => data<Row>(apiClient.patch(`/district-ops/procurement/listings/${id}/stage`, { stage, note })),
  activity: (entityType: string, entityId: string) => data<Row[]>(apiClient.get('/district-ops/activity', { params: { entityType, entityId } })),
};

export const DistrictAnalyticsApi = {
  overview: (f?: Filters) => data<any>(apiClient.get('/analytics/district-overview', { params: clean(f) })),
};

/** Allowed next statuses (mirrors the server state machines; the server is authoritative). */
export const NEXT: Record<string, Record<string, string[]>> = {
  advisory: {
    NEW: ['PENDING', 'CLOSED'], PENDING: ['WAITING_FOR_INFORMATION', 'CLOSED'], ASSIGNED: ['UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'PENDING'],
    UNDER_REVIEW: ['WAITING_FOR_INFORMATION', 'RESOLVED', 'ASSIGNED'], WAITING_FOR_INFORMATION: ['UNDER_REVIEW', 'ASSIGNED', 'CLOSED'], RESOLVED: ['CLOSED', 'UNDER_REVIEW'], CLOSED: [],
  },
  visit: {
    SCHEDULED: ['RESCHEDULED', 'CANCELLED'], ASSIGNED: ['IN_PROGRESS', 'RESCHEDULED', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'RESCHEDULED'],
    RESCHEDULED: ['SCHEDULED', 'IN_PROGRESS', 'CANCELLED'], COMPLETED: [], CANCELLED: [],
  },
  ticket: {
    OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'], ASSIGNED: ['IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED'], IN_PROGRESS: ['WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED'],
    WAITING_FOR_FARMER: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'], ESCALATED: ['IN_PROGRESS', 'RESOLVED'], RESOLVED: ['CLOSED', 'IN_PROGRESS'], CLOSED: [],
  },
  booking: {
    REQUESTED: ['UNDER_REVIEW', 'REJECTED', 'CANCELLED'], UNDER_REVIEW: ['REJECTED', 'CANCELLED'], ASSIGNED: ['CONFIRMED', 'UNDER_REVIEW', 'CANCELLED'],
    CONFIRMED: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED'], COMPLETED: [], CANCELLED: [], REJECTED: [],
  },
  labour: {
    SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'CANCELLED'], UNDER_REVIEW: ['APPROVED', 'CANCELLED'], APPROVED: ['CANCELLED'],
    LABOURERS_ASSIGNED: ['IN_PROGRESS', 'APPROVED', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'], COMPLETED: [], CANCELLED: [],
  },
  recommendation: { DRAFT: ['PENDING_APPROVAL'], PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'DRAFT'], REJECTED: ['DRAFT'], APPROVED: [] },
  soil: { PENDING_REVIEW: ['UNDER_REVIEW', 'REVIEWED', 'REJECTED'], UNDER_REVIEW: ['REVIEWED', 'REJECTED'], REVIEWED: [], REJECTED: ['UNDER_REVIEW'] },
  procurement: {
    SUBMITTED: ['TEAM_REVIEW', 'CANCELLED'], TEAM_REVIEW: ['BUYER_MATCHING', 'CANCELLED'], BUYER_MATCHING: ['PRICE_DISCUSSION', 'CANCELLED'],
    PRICE_DISCUSSION: ['FARMER_APPROVAL', 'BUYER_MATCHING', 'CANCELLED'], FARMER_APPROVAL: ['CONFIRMED', 'PRICE_DISCUSSION', 'CANCELLED'],
    CONFIRMED: ['FULFILMENT', 'CANCELLED'], FULFILMENT: ['COMPLETED'], COMPLETED: [], CANCELLED: [],
  },
};
