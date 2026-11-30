import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Beaker, ClipboardList, Factory, LifeBuoy, MapPinned, Package, RefreshCw, Sprout, Tractor, Truck, UserCheck, Users, Wheat } from 'lucide-react';
import { OpsApi, Row } from '../../api/districtOps.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import {
  Badge,
  Button,
  Card,
  errorMessage,
  formatINR,
  formatNumber,
  humanize,
  PageHeader,
  Select,
  StatusBadge,
  Table,
  TableColumn,
  Tabs,
} from '../../components/ui/index.js';
import { DemoBanner, FilterBar, Place, StatusCell, dateOnly, useDebounced, useGeoFilters } from '../../components/districtOps/shared.js';
import { Open, RecordDrawer } from '../../components/districtOps/drawers.js';
import { DistrictsApi } from '../../api/districtOps.api.js';

type TabKey = 'farmers' | 'crops' | 'soil' | 'advisory' | 'recommendations' | 'visits' | 'support' | 'labour' | 'machinery' | 'procurement' | 'inputs' | 'directory';

interface TabDef {
  key: TabKey;
  label: string;
  icon: any;
  anyOf: string[];
  statuses?: string[];
  dates?: boolean;
}

const TABS: TabDef[] = [
  { key: 'farmers', label: 'Farmers', icon: Users, anyOf: ['farmers.view'], statuses: ['REGISTERED', 'PENDING', 'INCOMPLETE'] },
  { key: 'crops', label: 'Farms & crops', icon: Sprout, anyOf: ['farmers.view', 'agriculture.view'], statuses: ['PLANNED', 'ACTIVE', 'HARVESTED', 'COMPLETED', 'FAILED', 'ABANDONED'] },
  { key: 'soil', label: 'Soil tests', icon: Beaker, anyOf: ['agriculture.view'], statuses: ['PENDING_REVIEW', 'UNDER_REVIEW', 'REVIEWED', 'REJECTED'], dates: true },
  { key: 'advisory', label: 'Advisory', icon: ClipboardList, anyOf: ['agriculture.view', 'service_requests.view'], statuses: ['NEW', 'PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION', 'RESOLVED', 'CLOSED'], dates: true },
  { key: 'recommendations', label: 'Recommendations', icon: Wheat, anyOf: ['agriculture.view'], statuses: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'] },
  { key: 'visits', label: 'Field visits', icon: MapPinned, anyOf: ['field_visits.view'], statuses: ['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED', 'CANCELLED'], dates: true },
  { key: 'support', label: 'Support', icon: LifeBuoy, anyOf: ['support.view'], statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED', 'RESOLVED', 'CLOSED'], dates: true },
  { key: 'labour', label: 'Labour', icon: UserCheck, anyOf: ['field_services.view'], statuses: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'LABOURERS_ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], dates: true },
  { key: 'machinery', label: 'Machinery', icon: Tractor, anyOf: ['field_services.view'], statuses: ['REQUESTED', 'UNDER_REVIEW', 'ASSIGNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED'], dates: true },
  { key: 'procurement', label: 'Procurement', icon: Truck, anyOf: ['procurement.view', 'agri_bazaar.view'], statuses: ['SUBMITTED', 'TEAM_REVIEW', 'BUYER_MATCHING', 'PRICE_DISCUSSION', 'FARMER_APPROVAL', 'CONFIRMED', 'FULFILMENT', 'COMPLETED', 'CANCELLED'] },
  { key: 'inputs', label: 'Fertilizers & inputs', icon: Package, anyOf: ['products.view', 'agriculture.view'] },
  { key: 'directory', label: 'Experts & providers', icon: Factory, anyOf: ['experts.view', 'field_services.view', 'procurement.view'] },
];

const farmerCell = (r: Row) => (
  <div className="km-cell-nowrap">
    <div style={{ fontWeight: 600 }}>{r.farmer?.name ?? r.seller?.name ?? r.name ?? '—'}</div>
    <div className="km-muted"><code>{r.farmer?.farmerCode ?? r.seller?.farmerCode ?? r.farmerCode ?? ''}</code></div>
  </div>
);
const codeCell = (code?: string) => <code className="km-code">{code ?? '—'}</code>;

export const DistrictOperationsPage: React.FC = () => {
  const { canAny, can } = useAccess();
  const { isDemo } = useDataEnvironment();
  const tabs = TABS.filter((t) => canAny(...t.anyOf));
  const [tab, setTab] = useState<TabKey>(tabs[0]?.key ?? 'farmers');
  const g = useGeoFilters();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sub, setSub] = useState<'a' | 'b'>('a');
  const q = useDebounced(search);
  const [rows, setRows] = useState<Row[]>([]);
  const [extra, setExtra] = useState<any>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  // Rows always belong to the tab/sub-tab they were fetched for (prevents a frame of stale rows under new columns)
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [version, setVersion] = useState(0);
  // Assignment pick-lists (loaded once per district selection)
  const [experts, setExperts] = useState<Row[]>([]);
  const [teams, setTeams] = useState<Row[]>([]);
  const [machines, setMachines] = useState<Row[]>([]);
  const [staff, setStaff] = useState<Row[]>([]);

  const def = TABS.find((t) => t.key === tab)!;
  useEffect(() => {
    setStatus('');
    setSub('a');
  }, [tab]);

  const filters = useMemo(
    () => ({ ...g.geo, search: q, from, to, pageSize: 200 }),
    [g.geo, q, from, to]
  );

  const load = useCallback(async () => {
    const key = `${tab}:${sub}`;
    setLoading(true);
    setError(null);
    setExtra(null);
    try {
      const f: any = { ...filters };
      let res: { data: Row[]; meta?: { total: number } } = { data: [] };
      switch (tab) {
        case 'farmers': res = await OpsApi.farmers({ ...f, verificationStatus: undefined }); if (status) res.data = res.data.filter((r) => (r.registrationStatus ?? 'REGISTERED') === status); break;
        case 'crops':
          res = sub === 'a' ? await OpsApi.cropCycles({ ...f, status }) : await OpsApi.farms(f);
          break;
        case 'soil': res = await OpsApi.soilTests({ ...f, reviewStatus: status }); break;
        case 'advisory': res = await OpsApi.advisory({ ...f, status }); break;
        case 'recommendations': res = await OpsApi.recommendations({ ...f, approvalStatus: status }); break;
        case 'visits': res = await OpsApi.visits({ ...f, status, when: sub === 'b' ? 'upcoming' : undefined }); break;
        case 'support': res = await OpsApi.tickets({ ...f, status }); break;
        case 'labour': res = sub === 'a' ? await OpsApi.labourRequests({ ...f, status }) : await OpsApi.labourTeams(f); break;
        case 'machinery': res = sub === 'a' ? await OpsApi.bookings({ ...f, status }) : await OpsApi.machinery(f); break;
        case 'procurement': {
          const d = await OpsApi.procurement({ ...f, stage: status });
          setExtra(d);
          const s = q.toLowerCase();
          const list = sub === 'a' ? d.sellerRequests : d.buyerRequests;
          res = { data: s ? list.filter((r) => JSON.stringify([r.listingCode, r.requestCode, r.productName, r.seller?.name, r.buyer?.name]).toLowerCase().includes(s)) : list };
          break;
        }
        case 'inputs': res = await OpsApi.products({ search: q }); break;
        case 'directory':
          res = sub === 'a' && canAny('experts.view', 'service_requests.assign', 'field_visits.assign') ? await OpsApi.experts({ ...g.geo }) : await OpsApi.providers(f);
          break;
      }
      setRows(res.data);
      setTotal(res.meta?.total ?? res.data.length);
      setLoadedKey(key);
    } catch (e) {
      setError(errorMessage(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, sub, filters, status, q, g.geo, canAny]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // Pick-lists for assignment actions
  useEffect(() => {
    if (canAny('service_requests.assign', 'field_visits.assign', 'experts.view')) OpsApi.experts({ districtId: g.geo.districtId }).then((r) => setExperts(r.data)).catch(() => setExperts([]));
    if (can('field_services.assign')) {
      OpsApi.labourTeams({ districtId: g.geo.districtId }).then((r) => setTeams(r.data)).catch(() => setTeams([]));
      OpsApi.machinery({ districtId: g.geo.districtId }).then((r) => setMachines(r.data)).catch(() => setMachines([]));
    }
    if (can('support.assign') && g.geo.districtId) DistrictsApi.staff(g.geo.districtId).then((d) => setStaff(d.assignments)).catch(() => setStaff([]));
  }, [g.geo.districtId, can, canAny, version]);

  const openRow = (kind: Open['kind']) => (r: Row) => setOpen({ kind, id: r.id, row: r });

  // ---------------------------------------------------------------- columns per tab
  const geoCol: TableColumn<Row> = { key: 'place', header: 'Village / mandal', render: (r) => <Place r={r} />, sortValue: (r) => `${r.mandalName}${r.villageName}` };
  const columns: Record<string, TableColumn<Row>[]> = {
    farmers: [
      { key: 'name', header: 'Farmer', render: farmerCell, sortValue: (r) => r.farmerCode },
      geoCol,
      { key: 'land', header: 'Land (ac)', render: (r) => r.landAcres ?? '—', sortValue: (r) => r.landAcres, align: 'right' },
      { key: 'crop', header: 'Primary crop', render: (r) => r.primaryCrop ?? '—', sortValue: (r) => r.primaryCrop },
      { key: 'farms', header: 'Farms', render: (r) => r._count?.farms ?? 0, align: 'right', sortValue: (r) => r._count?.farms },
      { key: 'adv', header: 'Advisory', render: (r) => r._count?.advisoryCases ?? 0, align: 'right', sortValue: (r) => r._count?.advisoryCases },
      { key: 'lang', header: 'Language', render: (r) => (r.languageCode === 'te' ? 'తెలుగు' : r.languageCode === 'kn' ? 'ಕನ್ನಡ' : 'English') },
      { key: 'reg', header: 'Registration', render: (r) => <StatusCell status={r.registrationStatus ?? 'REGISTERED'} env={r.dataEnvironment} />, sortValue: (r) => r.registrationStatus },
      { key: 'date', header: 'Registered', render: (r) => dateOnly(r.createdAt), sortValue: (r) => r.createdAt },
    ],
    crops_a: [
      { key: 'code', header: 'Cycle', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'crop', header: 'Crop', render: (r) => <span>{r.crop?.name} <span className="km-muted">{r.crop?.nameTe}</span></span>, sortValue: (r) => r.crop?.name },
      { key: 'farm', header: 'Farm', render: (r) => codeCell(r.farm?.code), sortValue: (r) => r.farm?.code },
      geoCol,
      { key: 'season', header: 'Season', render: (r) => `${humanize(r.season)} ${r.year}`, sortValue: (r) => `${r.year}${r.season}` },
      { key: 'area', header: 'Area (ac)', render: (r) => r.areaAcres, align: 'right', sortValue: (r) => r.areaAcres },
      { key: 'sow', header: 'Sown', render: (r) => dateOnly(r.sowingDate), sortValue: (r) => r.sowingDate },
      { key: 'harvest', header: 'Expected harvest', render: (r) => dateOnly(r.expectedHarvestDate), sortValue: (r) => r.expectedHarvestDate },
      { key: 'stage', header: 'Stage', render: (r) => humanize(r.growthStage), sortValue: (r) => r.growthStage },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    crops_b: [
      { key: 'code', header: 'Farm', render: (r) => <div>{codeCell(r.code)}<div className="km-muted">{r.name}</div></div>, sortValue: (r) => r.code },
      { key: 'farmer', header: 'Farmer', render: farmerCell, sortValue: (r) => r.farmer?.farmerCode },
      geoCol,
      { key: 'area', header: 'Area (ac)', render: (r) => r.areaAcres, align: 'right', sortValue: (r) => r.areaAcres },
      { key: 'soil', header: 'Soil type', render: (r) => humanize(r.soilType), sortValue: (r) => r.soilType },
      { key: 'irr', header: 'Irrigation', render: (r) => humanize(r.irrigationType), sortValue: (r) => r.irrigationType },
      { key: 'cycles', header: 'Cycles', render: (r) => r._count?.cropCycles ?? 0, align: 'right' },
      { key: 'tests', header: 'Soil tests', render: (r) => r._count?.soilTests ?? 0, align: 'right' },
    ],
    soil: [
      { key: 'code', header: 'Test', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'farmer', header: 'Farmer', render: (r) => farmerCell({ ...r, farmer: r.farm?.farmer }), sortValue: (r) => r.farm?.farmer?.farmerCode },
      geoCol,
      { key: 'ph', header: 'pH', render: (r) => r.ph ?? '—', align: 'right', sortValue: (r) => r.ph },
      { key: 'oc', header: 'OC %', render: (r) => r.organicCarbonPct ?? '—', align: 'right', sortValue: (r) => r.organicCarbonPct },
      { key: 'n', header: 'N kg/ha', render: (r) => r.nitrogenKgHa ?? '—', align: 'right', sortValue: (r) => r.nitrogenKgHa },
      { key: 'tested', header: 'Tested', render: (r) => dateOnly(r.testedAt), sortValue: (r) => r.testedAt },
      { key: 'src', header: 'Source', render: (r) => (r.labVerified ? <Badge tone="success">Lab-verified</Badge> : <Badge tone="warning">{r.testingSourceType === 'SYNTHETIC_DEMO' ? 'Synthetic' : 'Unverified'}</Badge>) },
      { key: 'status', header: 'Review', render: (r) => <StatusCell status={r.reviewStatus} env={r.dataEnvironment} />, sortValue: (r) => r.reviewStatus },
    ],
    advisory: [
      { key: 'code', header: 'Case', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'subject', header: 'Subject', render: (r) => <div className="km-cell-subject"><div style={{ fontWeight: 600 }}>{r.subject}</div><div className="km-muted">{humanize(r.category)}</div></div>, sortValue: (r) => r.subject },
      { key: 'farmer', header: 'Farmer', render: farmerCell, sortValue: (r) => r.farmer?.farmerCode },
      geoCol,
      { key: 'priority', header: 'Priority', render: (r) => <StatusBadge status={r.priority} />, sortValue: (r) => ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].indexOf(r.priority) },
      { key: 'expert', header: 'Expert', render: (r) => r.assignedExpert?.name ?? <span className="km-muted">Unassigned</span>, sortValue: (r) => r.assignedExpert?.name },
      { key: 'created', header: 'Created', render: (r) => dateOnly(r.createdAt), sortValue: (r) => r.createdAt },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    recommendations: [
      { key: 'code', header: 'Recommendation', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'type', header: 'Type', render: (r) => humanize(r.recommendationType), sortValue: (r) => r.recommendationType },
      { key: 'farmer', header: 'Farmer', render: farmerCell },
      { key: 'issue', header: 'Issue', render: (r) => r.issue ?? '—' },
      { key: 'product', header: 'Linked product', render: (r) => r.product?.name ?? '—' },
      { key: 'dose', header: 'Dose', render: (r) => r.doseText ?? <span className="km-muted">Not stated</span> },
      { key: 'status', header: 'Approval', render: (r) => <StatusCell status={r.approvalStatus} env={r.dataEnvironment} />, sortValue: (r) => r.approvalStatus },
    ],
    visits: [
      { key: 'code', header: 'Visit', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'date', header: 'Scheduled', render: (r) => dateOnly(r.scheduledDate), sortValue: (r) => r.scheduledDate },
      { key: 'farmer', header: 'Farmer', render: farmerCell },
      geoCol,
      { key: 'purpose', header: 'Purpose', render: (r) => r.purpose },
      { key: 'expert', header: 'Expert', render: (r) => r.assignedExpert?.name ?? <span className="km-muted">—</span> },
      { key: 'follow', header: 'Follow-up', render: (r) => (r.awaitingExpertFollowUp ? <Badge tone="warning">Awaiting expert</Badge> : '—') },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    support: [
      { key: 'code', header: 'Ticket', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'subject', header: 'Subject', render: (r) => <div className="km-cell-subject"><div style={{ fontWeight: 600 }}>{r.subject}</div><div className="km-muted">{humanize(r.category)}</div></div> },
      { key: 'farmer', header: 'Farmer', render: farmerCell },
      { key: 'priority', header: 'Priority', render: (r) => <StatusBadge status={r.priority} />, sortValue: (r) => ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].indexOf(r.priority) },
      { key: 'updated', header: 'Last updated', render: (r) => dateOnly(r.updatedAt), sortValue: (r) => r.updatedAt },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    labour_a: [
      { key: 'code', header: 'Request', render: (r) => codeCell(r.requestCode ?? r.id.slice(0, 8)), sortValue: (r) => r.requestCode },
      { key: 'farmer', header: 'Farmer', render: farmerCell },
      geoCol,
      { key: 'task', header: 'Work', render: (r) => <div>{humanize(r.taskType)}<div className="km-muted">{r.cropType}</div></div>, sortValue: (r) => r.taskType },
      { key: 'workers', header: 'Workers', render: (r) => r.labourersRequired, align: 'right', sortValue: (r) => r.labourersRequired },
      { key: 'date', header: 'Preferred start', render: (r) => dateOnly(r.preferredStartDate), sortValue: (r) => r.preferredStartDate },
      { key: 'team', header: 'Assigned team', render: (r) => r.assignedGroup?.code ?? <span className="km-muted">—</span> },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    labour_b: [
      { key: 'code', header: 'Team', render: (r) => <div>{codeCell(r.code)}<div className="km-muted">{r.leaderName}</div></div>, sortValue: (r) => r.code },
      geoCol,
      { key: 'workers', header: 'Workers', render: (r) => r.workersCount, align: 'right', sortValue: (r) => r.workersCount },
      { key: 'skills', header: 'Skills', render: (r) => (r.skills ?? []).map(humanize).join(', ') || r.specialization },
      { key: 'cap', header: 'This week', render: (r) => { const c = (r.capacityRecords ?? []).find((x: Row) => new Date(x.periodStart) <= new Date() && new Date(x.periodEnd) >= new Date(Date.now() - 86_400_000)); return c ? `${c.workersAvailable} available` : '—'; } },
      { key: 'verif', header: 'Verification', render: (r) => <StatusBadge status={r.verificationStatus} /> },
      { key: 'avail', header: 'Availability', render: (r) => <StatusCell status={r.availability ?? r.status} env={r.dataEnvironment} />, sortValue: (r) => r.availability },
    ],
    machinery_a: [
      { key: 'code', header: 'Booking', render: (r) => codeCell(r.code), sortValue: (r) => r.code },
      { key: 'farmer', header: 'Farmer', render: farmerCell },
      geoCol,
      { key: 'cat', header: 'Machine', render: (r) => <div>{r.machineCategory}<div className="km-muted">{r.machinery?.code ?? 'Not assigned'}</div></div>, sortValue: (r) => r.machineCategory },
      { key: 'date', header: 'Requested date', render: (r) => dateOnly(r.requestedDate), sortValue: (r) => r.requestedDate },
      { key: 'cost', header: 'Expected cost', render: (r) => (r.expectedCost ? formatINR(r.expectedCost) : '—'), align: 'right', sortValue: (r) => r.expectedCost },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    machinery_b: [
      { key: 'code', header: 'Listing', render: (r) => <div>{codeCell(r.code)}<div className="km-muted">{r.name}</div></div>, sortValue: (r) => r.code },
      { key: 'cat', header: 'Category', render: (r) => r.category, sortValue: (r) => r.category },
      { key: 'owner', header: 'Owner', render: (r) => <div>{r.ownerName}<div className="km-muted">{humanize(r.provider?.verificationStatus)}</div></div> },
      geoCol,
      { key: 'rate', header: 'Rate', render: (r) => `${formatINR(r.rate)} ${r.rateUnit}`, align: 'right', sortValue: (r) => r.rate },
      { key: 'status', header: 'Availability', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} />, sortValue: (r) => r.status },
    ],
    procurement_a: [
      { key: 'code', header: 'Request', render: (r) => codeCell(r.listingCode ?? r.id.slice(0, 8)), sortValue: (r) => r.listingCode },
      { key: 'seller', header: 'Farmer / seller', render: farmerCell },
      { key: 'commodity', header: 'Commodity', render: (r) => r.productName, sortValue: (r) => r.productName },
      { key: 'qty', header: 'Quantity', render: (r) => `${formatNumber(r.maxQuantity ?? r.minQuantity)} ${r.quantityUnit ?? ''}`, align: 'right', sortValue: (r) => r.maxQuantity },
      { key: 'grade', header: 'Grade', render: (r) => r.qualityGrade ?? '—' },
      { key: 'price', header: 'Expected price', render: (r) => (r.price ? `${formatINR(r.price)} ${r.priceUnit ?? ''}` : '—'), align: 'right', sortValue: (r) => r.price },
      { key: 'stage', header: 'Stage', render: (r) => <StatusCell status={r.procurementStage} env={r.dataEnvironment} />, sortValue: (r) => r.procurementStage },
    ],
    procurement_b: [
      { key: 'code', header: 'Buyer request', render: (r) => codeCell(r.requestCode ?? r.id.slice(0, 8)) },
      { key: 'buyer', header: 'Buyer', render: (r) => r.buyer?.name ?? '—' },
      { key: 'commodity', header: 'Commodity', render: (r) => r.productName, sortValue: (r) => r.productName },
      { key: 'qty', header: 'Required', render: (r) => `${formatNumber(r.requiredQuantity)} ${r.quantityUnit}`, align: 'right', sortValue: (r) => r.requiredQuantity },
      { key: 'price', header: 'Target price', render: (r) => (r.expectedPrice ? `${formatINR(r.expectedPrice)} ${r.priceUnit ?? ''}` : '—'), align: 'right' },
      { key: 'by', header: 'Required by', render: (r) => dateOnly(r.requiredBy), sortValue: (r) => r.requiredBy },
      { key: 'matches', header: 'Matches', render: (r) => r._count?.matches ?? 0, align: 'right' },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.status} env={r.dataEnvironment} /> },
    ],
    inputs: [
      { key: 'sku', header: 'SKU', render: (r) => codeCell(r.sku), sortValue: (r) => r.sku },
      { key: 'name', header: 'Product', render: (r) => <div><div style={{ fontWeight: 600 }}>{r.technicalName ?? r.name}</div><div className="km-muted">{r.productType}</div></div>, sortValue: (r) => r.name },
      { key: 'comp', header: 'Nutrient composition', render: (r) => r.nutrientComposition ?? '—' },
      { key: 'pack', header: 'Pack', render: (r) => r.packagingSize },
      { key: 'mrp', header: 'MRP', render: (r) => formatINR(r.mrp), align: 'right', sortValue: (r) => r.mrp },
      { key: 'price', header: 'Selling price', render: (r) => formatINR(r.price), align: 'right', sortValue: (r) => r.price },
      { key: 'stock', header: 'Stock', render: (r) => `${r.stockQuantity} ${r.stockUnit ?? ''}`, align: 'right', sortValue: (r) => r.stockQuantity },
      { key: 'status', header: 'Status', render: (r) => <StatusCell status={r.productStatus} env={r.dataEnvironment} /> },
    ],
    directory_a: [
      { key: 'name', header: 'Expert', render: (r) => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="km-muted">{r.specialization}</div></div>, sortValue: (r) => r.name },
      { key: 'crops', header: 'Supported crops', render: (r) => (r.supportedCrops ?? []).join(', ') || '—' },
      { key: 'mandals', header: 'Mandals', render: (r) => (r.supportedMandals ?? []).join(', ') || '—' },
      { key: 'lang', header: 'Languages', render: (r) => (r.languages ?? []).join(', ') || '—' },
      { key: 'load', header: 'Open cases / visits', render: (r) => `${r.openCases ?? 0} / ${r.upcomingVisits ?? 0}`, align: 'right', sortValue: (r) => (r.openCases ?? 0) + (r.upcomingVisits ?? 0) },
      { key: 'verif', header: 'Verification', render: (r) => <StatusBadge status={r.verificationStatus} /> },
      { key: 'avail', header: 'Availability', render: (r) => <StatusCell status={r.availability ?? (r.isAvailable ? 'AVAILABLE' : 'UNAVAILABLE')} env={r.dataEnvironment} /> },
    ],
    directory_b: [
      { key: 'code', header: 'Provider', render: (r) => <div>{codeCell(r.code)}<div className="km-muted">{r.displayName}</div></div>, sortValue: (r) => r.code },
      { key: 'type', header: 'Type', render: (r) => humanize(r.providerType), sortValue: (r) => r.providerType },
      geoCol,
      { key: 'coverage', header: 'Coverage villages', render: (r) => (r.coverageVillageIds ?? []).length, align: 'right' },
      { key: 'contact', header: 'Contact', render: (r) => <StatusBadge status={r.contactStatus} /> },
      { key: 'verif', header: 'Verification', render: (r) => <StatusCell status={r.verificationStatus} env={r.dataEnvironment} />, sortValue: (r) => r.verificationStatus },
    ],
  };
  const subTabs: Partial<Record<TabKey, [string, string]>> = {
    crops: ['Crop cycles', 'Farms'],
    labour: ['Labour requests', 'Labour teams'],
    machinery: ['Booking requests', 'Machinery listings'],
    procurement: ['Farmer / seller requests', 'Buyer requests'],
    visits: ['All visits', 'Upcoming'],
    directory: ['Experts', 'Service providers'],
  };
  const colKey = subTabs[tab] && tab !== 'visits' ? `${tab}_${sub}` : tab;
  const kindFor: Record<string, Open['kind'] | null> = {
    farmers: 'farmer', crops_a: 'cycle', crops_b: null, soil: 'soil', advisory: 'advisory', recommendations: 'recommendation', visits: 'visit', support: 'ticket',
    labour_a: 'labour', labour_b: null, machinery_a: 'booking', machinery_b: null, procurement_a: 'procurement', procurement_b: null, inputs: null, directory_a: null, directory_b: null,
  };
  const kind = kindFor[colKey];
  const onRow = kind ? openRow(kind) : colKey === 'crops_b' ? (r: Row) => setOpen({ kind: 'farmer', id: r.farmerId }) : undefined;

  if (!tabs.length) return <Card padded>You do not have access to any district operations module.</Card>;

  return (
    <div className="ui-page">
      <PageHeader
        title="District Operations"
        icon={MapPinned}
        crumbs={['Workspace', g.districts.length === 1 ? g.districts[0].name : 'All my districts']}
        subtitle="Farmers, farms, crops, soil, advisory, field visits, support, labour, machinery and procurement — scoped to the districts you are assigned to."
        actions={<Button icon={RefreshCw} onClick={() => setVersion((v) => v + 1)}>Refresh</Button>}
      />
      <DemoBanner />
      {g.districts.length === 0 && !loading && (
        <Card padded className="km-empty-scope">
          You are not assigned to any district yet. Ask the Founder / Super Admin to assign you under <strong>Districts &amp; Rollout</strong>.
        </Card>
      )}
      <Tabs ariaLabel="District operations modules" items={tabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon }))} value={tab} onChange={setTab} />
      <Card padded style={{ marginTop: 12 }}>
        {subTabs[tab] && (
          <div className="ui-row" style={{ marginBottom: 12, gap: 8 }}>
            {(['a', 'b'] as const).map((k) => (
              <Button key={k} size="sm" variant={sub === k ? 'primary' : 'ghost'} onClick={() => setSub(k)}>
                {subTabs[tab]![k === 'a' ? 0 : 1]}
              </Button>
            ))}
          </div>
        )}
        <FilterBar
          g={g}
          search={search}
          onSearch={setSearch}
          status={def.statuses && !(subTabs[tab] && sub === 'b' && tab !== 'visits') ? { value: status, options: def.statuses, onChange: setStatus, label: tab === 'procurement' ? 'Stages' : undefined } : undefined}
          dates={def.dates ? { from, to, onChange: (a, b) => (setFrom(a), setTo(b)) } : undefined}
        />
        {tab === 'procurement' && extra && sub === 'a' && (
          <div className="km-chip-row">
            {extra.byCommodity.map((c: Row) => (
              <span key={`${c.commodity}${c.unit}`} className="km-chip">
                <strong>{c.commodity}</strong> supply {formatNumber(c.openSupply)} · demand {formatNumber(c.openDemand)} {c.unit}
              </span>
            ))}
            {isDemo && <span className="km-muted">Quantities and prices are illustrative demo values — not procurement commitments.</span>}
          </div>
        )}
        {tab === 'inputs' && (
          <p className="km-muted" style={{ margin: '0 0 10px' }}>
            Catalogue entries are not recommendations. Doses are never stored here — follow the product label and validated agronomic advice.
            {isDemo && ' Demo prices, stock and suppliers are illustrative.'}
          </p>
        )}
        {error ? (
          <div className="km-error" role="alert">{error} <Button size="sm" onClick={() => setVersion((v) => v + 1)}>Retry</Button></div>
        ) : (
          <>
            <div className="km-muted" style={{ margin: '6px 0' }}>{loading || loadedKey !== `${tab}:${sub}` ? 'Loading…' : `${formatNumber(total)} record(s)${total > rows.length ? ` · showing first ${rows.length}` : ''}`}</div>
            <Table
              key={colKey}
              columns={columns[colKey]}
              rows={rows}
              rowKey={(r) => r.id}
              loading={loading || loadedKey !== `${tab}:${sub}`}
              onRowClick={onRow}
              pageSize={15}
              empty={{ title: 'No records match these filters', text: isDemo ? 'Try clearing the filters.' : 'Production has no records here yet. Switch the header to Demo to explore the synthetic Gadwal dataset.' }}
            />
          </>
        )}
      </Card>
      <RecordDrawer
        open={open}
        onClose={() => setOpen(null)}
        onOpen={setOpen}
        onChanged={() => setVersion((v) => v + 1)}
        experts={experts}
        staff={staff}
        teams={teams}
        machines={machines}
      />
    </div>
  );
};

export default DistrictOperationsPage;
