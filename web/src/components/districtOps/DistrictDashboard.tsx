import React, { useEffect, useState } from 'react';
import {
  Beaker, CalendarClock, ClipboardList, FlaskConical, Landmark, LifeBuoy, MapPinned, Sprout, Tractor, Truck, UserCheck, Users, Wallet, Wheat,
} from 'lucide-react';
import { DistrictAnalyticsApi } from '../../api/districtOps.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import { AreaChart, BarList, Badge, Card, CardHeader, DonutChart, EmptyState, errorMessage, formatINR, formatNumber, humanize, Input, KpiCard, Table } from '../ui/index.js';
import { dateOnly, GeoSelects, useGeoFilters } from './shared.js';

type Kpi = { key: string; label: string; icon: any; tab?: string; color?: string };

const ALL: Record<string, Kpi> = {
  farmers: { key: 'farmers', label: 'Farmers', icon: Users, tab: 'district-ops' },
  newFarmers30: { key: 'newFarmers30', label: 'New registrations (30d)', icon: Users, tab: 'district-ops' },
  activeDistricts: { key: 'activeDistricts', label: 'Active districts', icon: Landmark, tab: 'districts', color: '#2563eb' },
  farms: { key: 'farms', label: 'Registered farms', icon: Sprout, tab: 'district-ops' },
  activeCropCycles: { key: 'activeCropCycles', label: 'Active crop cycles', icon: Wheat, tab: 'district-ops' },
  cropCycles: { key: 'cropCycles', label: 'Crop cycles', icon: Wheat, tab: 'district-ops' },
  labourTeams: { key: 'labourTeams', label: 'Labour teams', icon: UserCheck, tab: 'district-ops', color: '#0d9488' },
  labourTeamsAvailable: { key: 'labourTeamsAvailable', label: 'Teams available', icon: UserCheck, tab: 'district-ops', color: '#0d9488' },
  machineryListings: { key: 'machineryListings', label: 'Machinery listings', icon: Tractor, tab: 'district-ops', color: '#c2410c' },
  machineryAvailable: { key: 'machineryAvailable', label: 'Machines available', icon: Tractor, tab: 'district-ops', color: '#c2410c' },
  soilReports: { key: 'soilReports', label: 'Soil reports', icon: Beaker, tab: 'district-ops', color: '#7c3aed' },
  soilAwaitingReview: { key: 'soilAwaitingReview', label: 'Soil reports to review', icon: Beaker, tab: 'district-ops', color: '#7c3aed' },
  advisoryOpen: { key: 'advisoryOpen', label: 'Open advisory requests', icon: ClipboardList, tab: 'district-ops', color: '#f59e0b' },
  advisoryNew: { key: 'advisoryNew', label: 'New / pending advisory', icon: ClipboardList, tab: 'district-ops', color: '#f59e0b' },
  pendingServiceRequests: { key: 'pendingServiceRequests', label: 'Pending service requests', icon: ClipboardList, tab: 'district-ops', color: '#e11d48' },
  labourPending: { key: 'labourPending', label: 'Labour requests pending', icon: UserCheck, tab: 'district-ops', color: '#e11d48' },
  machineryPending: { key: 'machineryPending', label: 'Machinery requests pending', icon: Tractor, tab: 'district-ops', color: '#e11d48' },
  visitsUpcoming30: { key: 'visitsUpcoming30', label: 'Visits next 30 days', icon: CalendarClock, tab: 'district-ops', color: '#2563eb' },
  visitsOverdue: { key: 'visitsOverdue', label: 'Overdue visits', icon: CalendarClock, tab: 'district-ops', color: '#e11d48' },
  visitsAwaitingExpert: { key: 'visitsAwaitingExpert', label: 'Awaiting expert follow-up', icon: MapPinned, tab: 'district-ops', color: '#f59e0b' },
  ticketsOpen: { key: 'ticketsOpen', label: 'Open support cases', icon: LifeBuoy, tab: 'district-ops', color: '#e11d48' },
  recommendationsPendingApproval: { key: 'recommendationsPendingApproval', label: 'Recommendations to approve', icon: Wheat, tab: 'district-ops', color: '#7c3aed' },
  procurementOpenSeller: { key: 'procurementOpenSeller', label: 'Open seller requests', icon: Truck, tab: 'district-ops', color: '#2563eb' },
  procurementOpenBuyer: { key: 'procurementOpenBuyer', label: 'Open buyer requests', icon: Truck, tab: 'district-ops', color: '#2563eb' },
  procurementCompleted: { key: 'procurementCompleted', label: 'Procurement completed', icon: Truck, tab: 'district-ops', color: '#15803d' },
};

/** KPI sets per business role (presentation only — the API already limits data by permission and district). */
const ROLE_KPIS: Record<string, string[]> = {
  SUPER_ADMIN: ['farmers', 'activeDistricts', 'farms', 'cropCycles', 'labourTeams', 'machineryListings', 'soilReports', 'advisoryOpen', 'pendingServiceRequests', 'procurementOpenSeller', 'visitsUpcoming30', 'ticketsOpen'],
  OPERATIONS_MANAGER: ['newFarmers30', 'pendingServiceRequests', 'labourPending', 'machineryPending', 'ticketsOpen', 'visitsUpcoming30', 'visitsOverdue', 'advisoryNew'],
  AGRONOMY_EXPERT: ['advisoryOpen', 'advisoryNew', 'soilAwaitingReview', 'visitsUpcoming30', 'visitsAwaitingExpert', 'recommendationsPendingApproval', 'activeCropCycles', 'farms'],
  PROCUREMENT_MANAGER: ['procurementOpenBuyer', 'procurementOpenSeller', 'procurementCompleted', 'farmers', 'activeCropCycles'],
  FIELD_COORDINATOR: ['labourTeams', 'labourTeamsAvailable', 'machineryListings', 'machineryAvailable', 'labourPending', 'machineryPending', 'visitsUpcoming30', 'visitsOverdue'],
  FARMER_SUPPORT: ['farmers', 'newFarmers30', 'ticketsOpen', 'pendingServiceRequests', 'visitsUpcoming30'],
  BUSINESS_ANALYST: ['farmers', 'newFarmers30', 'farms', 'activeCropCycles', 'pendingServiceRequests', 'advisoryOpen', 'procurementOpenSeller', 'procurementCompleted'],
  FINANCE_COMPLIANCE: ['farmers', 'procurementCompleted'],
  SYSTEM_ADMIN: ['activeDistricts', 'farmers', 'farms'],
  MARKETING_MANAGER: ['farmers', 'newFarmers30', 'activeDistricts'],
};

export const DistrictDashboard: React.FC<{ onNavigate?: (tab: string) => void }> = ({ onNavigate }) => {
  const { access, can, canAny } = useAccess();
  const { env, isDemo } = useDataEnvironment();
  const g = useGeoFilters();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const role = access?.roleKey ?? 'BUSINESS_ANALYST';

  useEffect(() => {
    if (!canAny('analytics.view', 'dashboard.view')) return;
    setLoading(true);
    DistrictAnalyticsApi.overview({ ...g.geo, from, to })
      .then((x) => (setD(x), setError(null)))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [g.geo, from, to, env, canAny]);

  if (!canAny('analytics.view', 'dashboard.view')) return null;
  const kpis = (ROLE_KPIS[role] ?? ROLE_KPIS.BUSINESS_ANALYST).map((k) => ALL[k]);
  const go = (tab?: string) => (tab && onNavigate ? () => onNavigate(tab) : undefined);
  const showComparison = role === 'SUPER_ADMIN' || (d?.districtComparison?.length ?? 0) > 1;
  const showMandal = ['SUPER_ADMIN', 'BUSINESS_ANALYST', 'OPERATIONS_MANAGER', 'FIELD_COORDINATOR'].includes(role);
  const showWorkload = ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'AGRONOMY_EXPERT', 'FIELD_COORDINATOR', 'FARMER_SUPPORT'].includes(role);
  const showAgri = can('agriculture.view') || role === 'BUSINESS_ANALYST' || role === 'SUPER_ADMIN';
  const showProcurement = canAny('procurement.view', 'agri_bazaar.view');
  const showField = can('field_services.view');

  return (
    <section className="km-district-dash" aria-label="District operations overview">
      <div className="km-district-dash__head">
        <div>
          <h2>
            District operations {isDemo ? <Badge tone="violet"><FlaskConical size={12} /> DEMO DATA</Badge> : <Badge tone="success">Production</Badge>}
          </h2>
          <p className="km-muted">
            Live database aggregates for your districts{d?.meta?.districts?.length === 1 ? ` · ${d.meta.districts[0].name}` : ''}. {isDemo ? 'Synthetic records only — never mixed into production KPIs.' : 'Production records only.'}
          </p>
        </div>
        <div className="km-filterbar" style={{ margin: 0 }}>
          <GeoSelects g={g} />
          <Input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {error ? (
        <Card padded><EmptyState title="District analytics unavailable" text={error} /></Card>
      ) : (
        <>
          <div className="km-kpi-grid">
            {kpis.map((k) => (
              <KpiCard key={k.key} label={k.label} icon={k.icon} color={k.color} loading={loading} value={formatNumber(d?.kpis?.[k.key] ?? 0)} onClick={go(k.tab)}
                changePct={k.key === 'newFarmers30' && d?.kpis?.newFarmersPrev30 ? Math.round(((d.kpis.newFarmers30 - d.kpis.newFarmersPrev30) / d.kpis.newFarmersPrev30) * 100) : undefined} />
            ))}
            {d?.finance && (
              <KpiCard label="Collected (orders)" icon={Wallet} color="#15803d" loading={loading} value={formatINR(d.finance.collected, { compact: true })} onClick={go('finance')} changeNote={isDemo ? 'synthetic invoices' : undefined} />
            )}
          </div>
          {d && (
            <div className="km-dash-grid">
              <Card padded>
                <CardHeader title="Registrations & advisory demand" subtitle="Last 6 months (IST)" />
                <AreaChart ariaLabel="Monthly registrations and advisory requests" data={d.trend} xKey="month" series={[{ key: 'registrations', label: 'Farmer registrations', color: '#15803d' }, { key: 'advisoryRequests', label: 'Advisory requests', color: '#f59e0b' }]} height={220} />
              </Card>
              {showAgri && (
                <Card padded>
                  <CardHeader title="Crop distribution" subtitle="Active & planned cycles by area (acres)" />
                  {d.breakdowns.cropDistribution.length ? (
                    <BarList ariaLabel="Crop distribution by area" items={d.breakdowns.cropDistribution.map((c: any) => ({ label: c.crop, value: c.areaAcres, hint: `${c.cycles} cycles` }))} format={(v) => `${formatNumber(v)} ac`} />
                  ) : <EmptyState title="No active crop cycles" />}
                </Card>
              )}
              {showAgri && (
                <Card padded>
                  <CardHeader title="Advisory by status" />
                  <DonutChart ariaLabel="Advisory cases by status" segments={Object.entries(d.breakdowns.advisoryByStatus).map(([k, v]) => ({ label: humanize(k), value: Number(v) }))} centerLabel="cases" centerValue={Object.values(d.breakdowns.advisoryByStatus).reduce((a: number, b: any) => a + Number(b), 0)} />
                </Card>
              )}
              {showField && (
                <Card padded>
                  <CardHeader title="Field service demand" subtitle="Labour and machinery requests by status" />
                  <BarList ariaLabel="Labour and machinery requests" items={[
                    ...Object.entries(d.breakdowns.labourByStatus).map(([k, v]) => ({ label: `Labour · ${humanize(k)}`, value: Number(v), color: '#0d9488' })),
                    ...Object.entries(d.breakdowns.machineryByStatus).map(([k, v]) => ({ label: `Machinery · ${humanize(k)}`, value: Number(v), color: '#c2410c' })),
                  ]} />
                </Card>
              )}
              {showProcurement && (
                <Card padded>
                  <CardHeader title="Procurement pipeline" subtitle={isDemo ? 'Illustrative demo values' : undefined} />
                  <BarList ariaLabel="Procurement requests by stage" items={Object.entries(d.breakdowns.procurementByStage).map(([k, v]) => ({ label: humanize(k), value: Number(v), color: '#2563eb' }))} />
                </Card>
              )}
              {showWorkload && d.upcomingVisits.length > 0 && (
                <Card padded>
                  <CardHeader title="Upcoming field visits" />
                  <ul className="km-linklist">
                    {d.upcomingVisits.map((v: any) => (
                      <li key={v.id}><strong>{dateOnly(v.scheduledDate)}</strong> · {v.village} · {v.farmer?.name} — <span className="km-muted">{v.purpose}</span></li>
                    ))}
                  </ul>
                </Card>
              )}
              {showWorkload && d.workload.length > 0 && (
                <Card padded>
                  <CardHeader title="Staff & expert workload" />
                  <Table columns={[
                    { key: 'n', header: 'Name', render: (w: any) => w.name },
                    { key: 'c', header: 'Open cases', render: (w: any) => w.openCases, align: 'right' },
                    { key: 'v', header: 'Upcoming visits', render: (w: any) => w.upcomingVisits, align: 'right' },
                    { key: 't', header: 'Open tickets', render: (w: any) => w.openTickets, align: 'right' },
                  ]} rows={d.workload} rowKey={(w: any) => w.id} pageSize={6} />
                </Card>
              )}
              {d.finance && (
                <Card padded>
                  <CardHeader title="Payments by status" subtitle={isDemo ? 'Synthetic invoices — no payment gateway' : undefined} />
                  <BarList ariaLabel="Orders by payment status" items={d.finance.byPaymentStatus.map((p: any) => ({ label: `${humanize(p.status)} (${p.orders})`, value: p.amount }))} format={(v) => formatINR(v, { compact: true })} />
                </Card>
              )}
            </div>
          )}
          {d && showMandal && (
            <Card padded style={{ marginTop: 16 }}>
              <CardHeader title="Mandal-wise activity" subtitle="Records per mandal in the selected scope" />
              <Table columns={[
                { key: 'm', header: 'Mandal', render: (r: any) => r.mandal, sortValue: (r: any) => r.mandal },
                { key: 'f', header: 'Farmers', render: (r: any) => r.farmers, align: 'right', sortValue: (r: any) => r.farmers },
                { key: 'fa', header: 'Farms', render: (r: any) => r.farms, align: 'right', sortValue: (r: any) => r.farms },
                { key: 'a', header: 'Advisory', render: (r: any) => r.advisory, align: 'right', sortValue: (r: any) => r.advisory },
                { key: 'l', header: 'Labour', render: (r: any) => r.labourRequests, align: 'right', sortValue: (r: any) => r.labourRequests },
                { key: 'b', header: 'Machinery', render: (r: any) => r.machineryBookings, align: 'right', sortValue: (r: any) => r.machineryBookings },
                { key: 'v', header: 'Visits', render: (r: any) => r.fieldVisits, align: 'right', sortValue: (r: any) => r.fieldVisits },
                { key: 't', header: 'Tickets', render: (r: any) => r.supportTickets, align: 'right', sortValue: (r: any) => r.supportTickets },
              ]} rows={d.mandalActivity} rowKey={(r: any) => r.mandalId} pageSize={13} initialSort={{ key: 'f', dir: 'desc' }} />
            </Card>
          )}
          {d && showComparison && (
            <Card padded style={{ marginTop: 16 }}>
              <CardHeader title="District comparison" subtitle="Districts appear as operational only after activation" />
              <Table columns={[
                { key: 'd', header: 'District', render: (r: any) => r.district },
                { key: 's', header: 'Status', render: (r: any) => <Badge tone={['ACTIVE', 'ACTIVE_PILOT'].includes(r.operationalStatus) ? 'success' : 'neutral'}>{humanize(r.operationalStatus)}</Badge> },
                { key: 'f', header: 'Farmers', render: (r: any) => r.farmers, align: 'right' },
                { key: 'fa', header: 'Farms', render: (r: any) => r.farms, align: 'right' },
                { key: 'a', header: 'Open advisory', render: (r: any) => r.openAdvisory, align: 'right' },
                { key: 'p', header: 'Pending service', render: (r: any) => r.pendingServiceRequests, align: 'right' },
              ]} rows={d.districtComparison} rowKey={(r: any) => r.districtId} />
            </Card>
          )}
        </>
      )}
    </section>
  );
};
