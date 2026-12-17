import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DistrictDashboard } from '../../components/districtOps/DistrictDashboard.js';
import {
  Activity,
  ArrowRight,
  Bug,
  CloudRain,
  CloudSun,
  Droplets,
  HardHat,
  Leaf,
  MapPin,
  Megaphone,
  PhoneCall,
  RefreshCw,
  ShoppingCart,
  Sprout,
  Sun,
  TreeDeciduous,
  UserPlus,
  Users,
  Wind,
} from 'lucide-react';
import { AnalyticsApi, ExecutiveSummary, InsightsApi, TrendsResponse, WeatherSnapshot } from '../../api/analytics.api.js';
import { FarmerApi, FarmerListItem } from '../../api/farmer.api.js';
import { useAccess } from '../../context/AccessContext.js';
import {
  AreaChart,
  Avatar,
  BarList,
  Button,
  Card,
  CardHeader,
  DonutChart,
  EmptyState,
  KpiCard,
  Segmented,
  Skeleton,
  StatusBadge,
  Table,
  Timeline,
  emitIntent,
  errorMessage,
  formatDate,
  formatNumber,
  timeAgo,
} from '../../components/ui/index.js';

interface Props {
  onNavigateToRequests: () => void;
  onNavigateToConsultations: () => void;
  onNavigateToFarmers: () => void;
  onNavigateToServices: () => void;
  onNavigateToBazaar: () => void;
  onNavigate?: (tab: string) => void;
}

type Range = '7d' | '30d' | '90d' | 'all';

const CITIES = [
  { key: 'hyd', label: 'Hyderabad, TS', lat: 17.385, lon: 78.4867 },
  { key: 'wgl', label: 'Warangal, TS', lat: 17.9689, lon: 79.5941 },
  { key: 'gnt', label: 'Guntur, AP', lat: 16.3067, lon: 80.4365 },
  { key: 'blr', label: 'Bengaluru Rural, KA', lat: 13.2257, lon: 77.575 },
  { key: 'pune', label: 'Pune, MH', lat: 18.5204, lon: 73.8567 },
];

const EVENT_META: Record<string, { icon: typeof Leaf; color: string; soft: string; tab: string }> = {
  ORCHARD_PLAN: { icon: TreeDeciduous, color: '#15803d', soft: '#e3f6e8', tab: 'requests' },
  FERTILIZER_GUIDE: { icon: Leaf, color: '#0d9488', soft: '#e0f5f2', tab: 'services' },
  DISEASE_HELP: { icon: Bug, color: '#be123c', soft: '#fde8ec', tab: 'services' },
  LABOUR_REQUEST: { icon: HardHat, color: '#b45309', soft: '#fff3d6', tab: 'labour' },
  CONSULTATION: { icon: PhoneCall, color: '#7c3aed', soft: '#f1eafe', tab: 'consultations' },
};

/** Collapse each service's status map into a common pipeline. */
const PIPELINE: Array<{ label: string; color: string; match: RegExp }> = [
  { label: 'New', color: '#f59e0b', match: /^(SUBMITTED|SCHEDULED)$/ },
  { label: 'In progress', color: '#2563eb', match: /(UNDER_REVIEW|ASSIGNED|APPROVED|IN_PROGRESS|LABOURERS_ASSIGNED)/ },
  { label: 'Resolved', color: '#15803d', match: /(PLAN_READY|DIAGNOSED|COMPLETED)/ },
  { label: 'Cancelled', color: '#94a3b8', match: /(CANCELLED)/ },
];

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const weatherIcon = (text = '') => (/rain|storm|shower/i.test(text) ? CloudRain : /cloud|overcast/i.test(text) ? CloudSun : Sun);

export const DashboardPage: React.FC<Props> = (props) => {
  const { access, can } = useAccess();
  const [range, setRange] = useState<Range>('30d');
  const [months, setMonths] = useState<'6' | '12'>('6');
  const [summary, setSummary] = useState<ExecutiveSummary | null>(null);
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [farmers, setFarmers] = useState<FarmerListItem[]>([]);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [city, setCity] = useState(CITIES[0].key);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);

  const nav = useCallback(
    (tab: string) => {
      if (!access?.navigation?.includes(tab)) return undefined;
      return () => {
        if (props.onNavigate) return props.onNavigate(tab);
        const map: Record<string, () => void> = {
          farmers: props.onNavigateToFarmers,
          services: props.onNavigateToServices,
          requests: props.onNavigateToRequests,
          consultations: props.onNavigateToConsultations,
          'agri-bazaar': props.onNavigateToBazaar,
        };
        map[tab]?.();
      };
    },
    [access, props]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, t, f] = await Promise.all([
        AnalyticsApi.getExecutiveSummary(range),
        InsightsApi.getTrends(Number(months)),
        can('farmers.view') ? FarmerApi.listFarmers({ limit: 6, sortBy: 'createdAt', sortOrder: 'desc' }).then((r) => r.data || []) : Promise.resolve([]),
      ]);
      setSummary(s);
      setTrends(t);
      setFarmers(f);
      setRefreshedAt(new Date());
    } catch (err) {
      setError(errorMessage(err, 'Could not load dashboard data'));
    } finally {
      setLoading(false);
    }
  }, [range, months, can]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const c = CITIES.find((x) => x.key === city)!;
    setWeather(null);
    InsightsApi.getWeather(c.lat, c.lon)
      .then(setWeather)
      .catch(() => setWeather(null));
  }, [city]);

  const pipeline = useMemo(() => {
    if (!summary) return [];
    const merged: Record<string, number> = {};
    const svc = summary.services;
    for (const group of [svc.orchards, svc.fertilizers, svc.diseases, svc.labour]) {
      for (const [status, n] of Object.entries(group.byStatus || {})) merged[status] = (merged[status] || 0) + n;
    }
    return PIPELINE.map((p) => ({
      label: p.label,
      color: p.color,
      value: Object.entries(merged)
        .filter(([s]) => p.match.test(s))
        .reduce((a, [, n]) => a + n, 0),
    }));
  }, [summary]);

  const spark = (key: 'farmers' | 'serviceRequests' | 'consultations' | 'bazaar') => trends?.series.map((p) => p[key]) ?? [];
  const firstName = (access?.name || '').split(' ')[0];
  const WIcon = weatherIcon(weather?.current?.conditionText);

  const quickActions = [
    can('farmers.create') && { label: 'Register farmer', icon: UserPlus, tab: 'farmers', intent: { type: 'farmers:add' as const } },
    can('agriculture.create') && { label: 'Publish advisory', icon: Sprout, tab: 'services', intent: { type: 'advisory:add' as const } },
    can('marketing.publish') && { label: 'Send broadcast', icon: Megaphone, tab: 'notifications', intent: { type: 'broadcast:compose' as const } },
  ].filter(Boolean) as Array<{ label: string; icon: typeof Leaf; tab: string; intent: any }>;

  return (
    <div className="ui-page">
      {/* Hero */}
      <section
        className="ui-card"
        style={{
          position: 'relative',
          overflow: 'hidden',
          border: 'none',
          minHeight: 190,
          color: '#fff',
          background:
            'linear-gradient(100deg, rgba(6,32,18,0.92) 0%, rgba(10,48,28,0.78) 46%, rgba(10,48,28,0.34) 100%), url(/assets/dashboard_hero_bg.jpg) center 62%/cover no-repeat, linear-gradient(135deg,#0b2b1a,#166534)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', justifyContent: 'space-between', alignItems: 'stretch', padding: '1.6rem 1.75rem' }}>
          <div style={{ minWidth: 260, flex: '1 1 420px' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#86efac' }}>
              {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.9rem', fontWeight: 800, margin: '0.35rem 0 0.4rem', letterSpacing: '-0.02em', color: '#fff' }}>
              {greeting()}{firstName ? `, ${firstName}` : ''} 👋
            </h1>
            <p style={{ margin: 0, color: '#cfe3d6', fontSize: '0.92rem', maxWidth: 520 }}>
              {summary
                ? `${formatNumber(summary.services.totalActive)} service requests need attention and ${formatNumber(summary.farmers.newInPeriod)} farmers joined in the ${summary.periodLabel.toLowerCase()}.`
                : 'Here is what is happening across Kissan Mithar today.'}
            </p>
            {quickActions.length > 0 && (
              <div className="ui-row" style={{ marginTop: '1.1rem', flexWrap: 'wrap' }}>
                {quickActions.map((a) => (
                  <Button
                    key={a.label}
                    variant={a === quickActions[0] ? 'gold' : 'secondary'}
                    icon={a.icon}
                    onClick={() => {
                      nav(a.tab)?.();
                      window.setTimeout(() => emitIntent(a.intent), 40);
                    }}
                    style={a === quickActions[0] ? undefined : { background: 'rgba(255,255,255,0.1)', color: '#fff', borderColor: 'rgba(255,255,255,0.22)', boxShadow: 'none' }}
                  >
                    {a.label}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {/* Live weather */}
          <div
            style={{
              flex: '0 1 300px',
              minWidth: 240,
              borderRadius: 16,
              padding: '1rem 1.1rem',
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.18)',
              backdropFilter: 'blur(10px)',
            }}
          >
            <div className="ui-row ui-row--between">
              <span className="ui-row" style={{ gap: 6, fontSize: '0.8rem', color: '#d7e8dc' }}>
                <MapPin size={14} />
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  aria-label="Weather location"
                  style={{ background: 'transparent', border: 'none', color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  {CITIES.map((c) => (
                    <option key={c.key} value={c.key} style={{ color: '#0f1f14' }}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </span>
              {weather?.source === 'simulated' && (
                <span title="Live forecast provider unreachable — showing an estimate" style={{ fontSize: '0.66rem', fontWeight: 700, background: 'rgba(251,191,36,0.25)', color: '#fde68a', padding: '2px 7px', borderRadius: 999 }}>
                  ESTIMATE
                </span>
              )}
            </div>
            {weather ? (
              <>
                <div className="ui-row" style={{ marginTop: '0.6rem', gap: '0.8rem' }}>
                  <WIcon size={38} color="#fde68a" aria-hidden />
                  <div>
                    <div style={{ fontFamily: 'var(--font-heading)', fontSize: '2rem', fontWeight: 800, lineHeight: 1 }}>{Math.round(weather.current.tempC)}°C</div>
                    <div style={{ fontSize: '0.8rem', color: '#d7e8dc' }}>{weather.current.conditionText}</div>
                  </div>
                </div>
                <div className="ui-row" style={{ marginTop: '0.75rem', gap: '1rem', fontSize: '0.76rem', color: '#d7e8dc' }}>
                  <span className="ui-row" style={{ gap: 4 }}>
                    <Droplets size={13} /> {weather.current.humidity}%
                  </span>
                  <span className="ui-row" style={{ gap: 4 }}>
                    <Wind size={13} /> {Math.round(weather.current.windKph)} km/h
                  </span>
                  <span className="ui-row" style={{ gap: 4 }}>
                    <CloudRain size={13} /> {weather.forecast?.[0]?.rainProbability ?? 0}%
                  </span>
                </div>
                {weather.agricultureAlerts?.[0] && (
                  <div style={{ marginTop: '0.7rem', fontSize: '0.74rem', background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: '0.45rem 0.6rem', color: '#fef3c7' }}>
                    ⚠ {weather.agricultureAlerts[0].title}
                  </div>
                )}
              </>
            ) : (
              <div className="ui-stack" style={{ marginTop: '0.8rem' }}>
                <Skeleton width={120} height={30} style={{ background: 'rgba(255,255,255,0.15)' }} />
                <Skeleton width={180} height={12} style={{ background: 'rgba(255,255,255,0.15)' }} />
              </div>
            )}
          </div>
        </div>
      </section>

      <DistrictDashboard onNavigate={props.onNavigate} />

      {/* Controls */}
      <div className="ui-row ui-row--between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.15rem', margin: 0, color: 'var(--ui-text)' }}>Platform overview</h2>
          <div style={{ fontSize: '0.76rem', color: 'var(--ui-text-3)' }}>{refreshedAt ? `Live data · updated ${timeAgo(refreshedAt)}` : 'Loading live data…'}</div>
        </div>
        <div className="ui-row">
          <Segmented<Range>
            ariaLabel="Time range"
            value={range}
            onChange={setRange}
            options={[
              { key: '7d', label: '7 days' },
              { key: '30d', label: '30 days' },
              { key: '90d', label: '90 days' },
              { key: 'all', label: 'All time' },
            ]}
          />
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()} loading={loading}>
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <Card padded style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b' }}>
          {error}{' '}
          <button className="ui-link" onClick={() => void load()}>
            Retry
          </button>
        </Card>
      )}

      {/* KPIs */}
      <div className="ui-grid ui-grid--kpi">
        <KpiCard
          label="Registered farmers"
          value={formatNumber(summary?.farmers.total)}
          icon={Users}
          color="#15803d"
          soft="#e3f6e8"
          changePct={trends?.deltas.farmers.changePct}
          changeNote={`${trends?.deltas.farmers.current ?? 0} new in 30 days`}
          trend={spark('farmers')}
          loading={loading && !summary}
          onClick={nav('farmers')}
        />
        <KpiCard
          label="Active service requests"
          value={formatNumber(summary?.services.totalActive)}
          icon={Activity}
          color="#2563eb"
          soft="#e6effd"
          changePct={trends?.deltas.serviceRequests.changePct}
          changeNote="new requests vs prev. 30d"
          trend={spark('serviceRequests')}
          loading={loading && !summary}
          onClick={nav('services')}
        />
        <KpiCard
          label="Consultations"
          value={formatNumber(summary?.services.consultations.total)}
          icon={PhoneCall}
          color="#7c3aed"
          soft="#efe8fd"
          changePct={trends?.deltas.consultations.changePct}
          trend={spark('consultations')}
          loading={loading && !summary}
          onClick={nav('consultations')}
        />
        <KpiCard
          label="Agri Bazaar activity"
          value={formatNumber((summary?.bazaar.activeListings ?? 0) + (summary?.bazaar.activeProcurementRequests ?? 0))}
          icon={ShoppingCart}
          color="#b45309"
          soft="#fff3d6"
          changePct={trends?.deltas.bazaar.changePct}
          changeNote="listings + buyer requests"
          trend={spark('bazaar')}
          loading={loading && !summary}
          onClick={nav('agri-bazaar')}
        />
      </div>

      {/* Growth + pipeline */}
      <div className="ui-grid ui-grid--main-side">
        <Card>
          <CardHeader
            title="Platform growth"
            subtitle="New registrations and requests per month"
            actions={
              <Segmented<'6' | '12'>
                ariaLabel="Months"
                value={months}
                onChange={setMonths}
                options={[
                  { key: '6', label: '6M' },
                  { key: '12', label: '12M' },
                ]}
              />
            }
          />
          <div className="ui-card__body">
            <div className="ui-legend" style={{ marginBottom: '0.75rem' }}>
              <span><i style={{ background: '#15803d' }} />Farmers</span>
              <span><i style={{ background: '#2563eb' }} />Service requests</span>
              <span><i style={{ background: '#7c3aed' }} />Consultations</span>
            </div>
            {trends ? (
              <AreaChart
                ariaLabel="Monthly platform growth"
                data={trends.series as any}
                xKey="label"
                series={[
                  { key: 'farmers', label: 'Farmers', color: '#15803d' },
                  { key: 'serviceRequests', label: 'Service requests', color: '#2563eb' },
                  { key: 'consultations', label: 'Consultations', color: '#7c3aed' },
                ]}
              />
            ) : (
              <Skeleton height={260} radius={12} />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Service pipeline" subtitle="Orchard, fertilizer, disease & labour requests" />
          <div className="ui-card__body">
            {summary ? (
              pipeline.some((p) => p.value > 0) ? (
                <DonutChart ariaLabel="Service requests by stage" segments={pipeline} centerLabel="requests" />
              ) : (
                <EmptyState icon={Sprout} title="No service requests yet" />
              )
            ) : (
              <Skeleton height={170} radius={12} />
            )}
          </div>
        </Card>
      </div>

      {/* Mix, marketplace, activity */}
      <div className="ui-grid ui-grid--3">
        <Card>
          <CardHeader title="Service mix" subtitle={summary?.periodLabel} />
          <div className="ui-card__body">
            {summary ? (
              <BarList
                ariaLabel="Requests by service"
                items={[
                  { label: 'Orchard surveys', value: summary.services.orchards.total, color: '#15803d' },
                  { label: 'Fertilizer guidance', value: summary.services.fertilizers.total, color: '#0d9488' },
                  { label: 'Disease help', value: summary.services.diseases.total, color: '#be123c' },
                  { label: 'Labour requests', value: summary.services.labour.total, color: '#b45309' },
                  { label: 'Consultations', value: summary.services.consultations.total, color: '#7c3aed' },
                ]}
              />
            ) : (
              <Skeleton height={200} />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Agri Bazaar funnel" subtitle="Supply ↔ demand matching" />
          <div className="ui-card__body">
            {summary ? (
              <BarList
                ariaLabel="Marketplace funnel"
                items={[
                  { label: 'Produce listings', value: summary.bazaar.totalListings, hint: `${summary.bazaar.activeListings} active`, color: '#15803d' },
                  { label: 'Buyer requests', value: summary.bazaar.totalProcurementRequests, hint: `${summary.bazaar.activeProcurementRequests} open`, color: '#f59e0b' },
                  { label: 'Supplier matches', value: summary.bazaar.totalMatches, color: '#2563eb' },
                ]}
              />
            ) : (
              <Skeleton height={200} />
            )}
            {summary && (
              <div className="ui-row" style={{ marginTop: '1.1rem', gap: '1.25rem', fontSize: '0.78rem', color: 'var(--ui-text-3)' }}>
                <span>
                  <b style={{ color: 'var(--ui-text)', fontSize: '1rem' }}>{summary.staff.totalExperts}</b> agronomists
                </span>
                <span>
                  <b style={{ color: 'var(--ui-text)', fontSize: '1rem' }}>{summary.farmers.activeDevices30d}</b> active app devices
                </span>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Recent activity" subtitle="Latest farmer requests" />
          <div className="ui-card__body" style={{ paddingTop: '0.5rem' }}>
            {!summary ? (
              <Skeleton height={200} />
            ) : summary.recentEvents.length === 0 ? (
              <EmptyState icon={Activity} title="No recent activity" />
            ) : (
              <Timeline
                items={summary.recentEvents.slice(0, 6).map((e) => {
                  const meta = EVENT_META[e.service] || EVENT_META.ORCHARD_PLAN;
                  return {
                    id: `${e.service}-${e.id}`,
                    icon: meta.icon,
                    color: meta.color,
                    soft: meta.soft,
                    title: `${e.serviceName} · ${e.farmerName}`,
                    meta: `${e.village} · ${timeAgo(e.timestamp)}`,
                    trailing: <StatusBadge status={e.status} />,
                    onClick: nav(meta.tab),
                  };
                })}
              />
            )}
          </div>
        </Card>
      </div>

      {can('farmers.view') && (
        <Card>
          <CardHeader
            title="Newest farmers"
            subtitle="Most recent registrations"
            icon={Users}
            actions={
              nav('farmers') && (
                <Button variant="ghost" size="sm" onClick={nav('farmers')}>
                  View directory <ArrowRight size={14} />
                </Button>
              )
            }
          />
          <Table
            rows={farmers}
            rowKey={(f) => f.id}
            loading={loading && farmers.length === 0}
            onRowClick={(f) => {
              nav('farmers')?.();
              window.setTimeout(() => emitIntent({ type: 'farmers:open', id: f.id }), 40);
            }}
            empty={{ title: 'No farmers registered yet', icon: Users }}
            pageSize={6}
            columns={[
              {
                key: 'name',
                header: 'Farmer',
                render: (f) => (
                  <div className="ui-row">
                    <Avatar name={f.name} size={32} />
                    <div>
                      <div className="ui-cell-primary">{f.name}</div>
                      <div className="ui-cell-sub">{f.phoneNumber}</div>
                    </div>
                  </div>
                ),
              },
              { key: 'loc', header: 'Location', render: (f) => [f.village, f.district].filter(Boolean).join(', ') || '—' },
              { key: 'crop', header: 'Primary crop', render: (f) => f.primaryCrop || '—' },
              { key: 'land', header: 'Land', align: 'right', render: (f) => (f.landAcres ? `${f.landAcres} ac` : '—') },
              { key: 'joined', header: 'Joined', render: (f) => formatDate(f.createdAt) },
            ]}
          />
        </Card>
      )}
    </div>
  );
};

export default DashboardPage;
