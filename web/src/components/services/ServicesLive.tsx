import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CheckCircle2, CloudSun, FlaskConical, Inbox, Leaf, Megaphone, Plus, Sprout, Stethoscope } from 'lucide-react';
import { apiClient } from '../../api/client.js';
import { AnalyticsApi, ExecutiveSummary, InsightsApi, TrendsResponse, WeatherSnapshot } from '../../api/analytics.api.js';
import { OpsApi } from '../../api/districtOps.api.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import {
  AreaChart,
  Badge,
  Button,
  Card,
  CardHeader,
  DonutChart,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Select,
  StatusBadge,
  Table,
  TableColumn,
  Textarea,
  formatDate,
  formatNumber,
  humanize,
  timeAgo,
} from '../ui/index.js';

/*
 * Live panels for the Services Desk. Every number and row comes from the API;
 * when there is no data the panel says so instead of showing sample values.
 */

const grid = (min: number): React.CSSProperties => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: '1rem' });
const errorText = (e: any) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'Could not load data';

/* ------------------------------------------------------------------ overview */

export const ServicesOverview: React.FC<{ onOpenTab?: (tab: 'fertilizer' | 'disease' | 'advisory' | 'soil') => void }> = ({ onOpenTab }) => {
  const { isDemo } = useDataEnvironment();
  const [summary, setSummary] = useState<ExecutiveSummary | null>(null);
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    AnalyticsApi.getExecutiveSummary('all')
      .then((s) => live && setSummary(s))
      .catch((e) => live && setError(errorText(e)));
    InsightsApi.getTrends(6)
      .then((t) => live && setTrends(t))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const s = summary?.services;
  const categories = s
    ? [
        { label: 'Crop and orchard planning', value: s.orchards.total },
        { label: 'Fertilizer guidance', value: s.fertilizers.total },
        { label: 'Disease assistance', value: s.diseases.total },
        { label: 'Farm labour', value: s.labour.total },
        { label: 'Expert consultations', value: s.consultations.total },
      ]
    : [];
  const total = s ? s.orchards.total + s.fertilizers.total + s.diseases.total + s.labour.total + s.consultations.total : 0;
  const loading = !summary && !error;

  const recentCols: TableColumn<ExecutiveSummary['recentEvents'][number]>[] = [
    { key: 'service', header: 'Service', render: (r) => r.serviceName || humanize(r.service), sortValue: (r) => r.serviceName },
    { key: 'farmer', header: 'Farmer', render: (r) => <span style={{ fontWeight: 600 }}>{r.farmerName}</span>, sortValue: (r) => r.farmerName },
    { key: 'village', header: 'Village', render: (r) => r.village || '—' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, sortValue: (r) => r.status },
    { key: 'when', header: 'Submitted', render: (r) => timeAgo(r.timestamp), sortValue: (r) => r.timestamp, align: 'right' },
  ];

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {isDemo && (
        <Badge tone="info">Service analytics count production records only; switch to Production to compare.</Badge>
      )}
      {error && <EmptyState title="Service analytics unavailable" text={error} />}
      <div style={grid(190)}>
        <KpiCard label="Total requests" value={formatNumber(total)} icon={Inbox} loading={loading} />
        <KpiCard label="Active" value={formatNumber(s?.totalActive)} icon={Activity} color="#2563eb" soft="#e6effd" loading={loading} />
        <KpiCard label="Completed" value={formatNumber(s?.totalCompleted)} icon={CheckCircle2} loading={loading} />
        <KpiCard label="Fertilizer guidance" value={formatNumber(s?.fertilizers.total)} icon={FlaskConical} color="#b45309" soft="#fff3d6" loading={loading} onClick={() => onOpenTab?.('fertilizer')} />
        <KpiCard label="Disease assistance" value={formatNumber(s?.diseases.total)} icon={Stethoscope} color="#be123c" soft="#fde8ec" loading={loading} onClick={() => onOpenTab?.('disease')} />
      </div>

      <div style={grid(340)}>
        <Card padded>
          <CardHeader title="Requests by category" subtitle="All time, from the service tables" />
          {categories.some((c) => c.value > 0) ? (
            <DonutChart segments={categories} centerLabel="Requests" centerValue={formatNumber(categories.reduce((a, c) => a + c.value, 0))} ariaLabel="Service requests by category" />
          ) : (
            <EmptyState title={loading ? 'Loading…' : 'No service requests yet'} text={loading ? undefined : 'Requests from the farmer app will appear here.'} />
          )}
        </Card>
        <Card padded>
          <CardHeader title="Monthly trend" subtitle="Service requests and consultations, last 6 months" />
          {trends && trends.series.some((p) => p.serviceRequests > 0 || p.consultations > 0) ? (
            <AreaChart
              data={trends.series as any}
              xKey="label"
              series={[
                { key: 'serviceRequests', label: 'Service requests' },
                { key: 'consultations', label: 'Consultations' },
              ]}
              height={220}
              ariaLabel="Monthly service requests and consultations"
            />
          ) : (
            <EmptyState title={trends ? 'No activity in the last 6 months' : 'Loading…'} />
          )}
        </Card>
      </div>

      <Card padded>
        <CardHeader title="Recent service requests" subtitle="Latest submissions across orchard, fertilizer, disease, labour and expert consultation services" />
        <Table
          columns={recentCols}
          rows={summary?.recentEvents ?? []}
          rowKey={(r) => `${r.service}-${r.id}`}
          loading={loading}
          empty={{ title: 'No service requests yet' }}
          pageSize={8}
        />
      </Card>
    </div>
  );
};

/* ---------------------------------------------------------------- advisories */

interface Advisory {
  id: string;
  crop: string;
  title: string;
  description: string;
  alertLevel: string;
  season: string;
  publishedAt: string;
  expert?: { name: string; specialization?: string } | null;
}

const ALERT_TONE: Record<string, 'neutral' | 'warning' | 'danger'> = { NORMAL: 'neutral', WARNING: 'warning', CRITICAL: 'danger' };

export const AdvisoriesPanel: React.FC<{ createOpen: boolean; onCreateOpenChange: (open: boolean) => void }> = ({ createOpen, onCreateOpenChange }) => {
  const { isDemo } = useDataEnvironment();
  const [rows, setRows] = useState<Advisory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ crop: '', title: '', description: '', alertLevel: 'NORMAL', season: 'ALL_SEASON' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiClient
      .get('/advisories', { params: { limit: 50 } })
      .then((r) => setRows(r.data?.data ?? []))
      .catch((e) => {
        setRows([]);
        setError(errorText(e));
      });
  }, []);
  useEffect(load, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await apiClient.post('/advisories', form);
      onCreateOpenChange(false);
      setForm({ crop: '', title: '', description: '', alertLevel: 'NORMAL', season: 'ALL_SEASON' });
      load();
    } catch (err) {
      setSaveError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {createOpen && (
        <Card padded>
          <CardHeader title="Publish crop advisory" subtitle="Saved to the advisories table and shown to farmers in the app" icon={Megaphone} />
          {isDemo ? (
            <EmptyState title="Switch to Production to publish" text="Advisories are only published from the Production view." action={<Button onClick={() => onCreateOpenChange(false)}>Close</Button>} />
          ) : (
            <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem' }}>
              <div style={grid(200)}>
                <Field label="Crop" required>
                  <Input value={form.crop} onChange={(e) => setForm({ ...form, crop: e.target.value })} required />
                </Field>
                <Field label="Alert level">
                  <Select value={form.alertLevel} onChange={(e) => setForm({ ...form, alertLevel: e.target.value })}>
                    <option value="NORMAL">Normal</option>
                    <option value="WARNING">Warning</option>
                    <option value="CRITICAL">Critical</option>
                  </Select>
                </Field>
                <Field label="Season">
                  <Select value={form.season} onChange={(e) => setForm({ ...form, season: e.target.value })}>
                    <option value="ALL_SEASON">All seasons</option>
                    <option value="KHARIF">Kharif</option>
                    <option value="RABI">Rabi</option>
                    <option value="ZAID">Zaid</option>
                  </Select>
                </Field>
              </div>
              <Field label="Title" required>
                <Input value={form.title} minLength={3} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
              </Field>
              <Field label="Advisory" required hint="Cite the source for any dose or product rate.">
                <Textarea rows={5} minLength={10} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
              </Field>
              {saveError && <div style={{ color: '#b91c1c', fontSize: '0.85rem' }}>{saveError}</div>}
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                <Button type="button" variant="ghost" onClick={() => onCreateOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Publishing…' : 'Publish advisory'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      <Card padded>
        <CardHeader
          title="Published advisories"
          subtitle={isDemo ? 'Advisories are shared with farmers and are shown from production records' : 'Latest 50 advisories'}
          icon={Leaf}
          actions={!createOpen && <Button icon={Plus} onClick={() => onCreateOpenChange(true)}>New advisory</Button>}
        />
        {error && <EmptyState title="Advisories unavailable" text={error} />}
        {!error && rows === null && <EmptyState title="Loading…" />}
        {!error && rows?.length === 0 && <EmptyState icon={Leaf} title="No advisories published yet" text="Publish one with “New advisory”." />}
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          {rows?.map((a) => (
            <div key={a.id} style={{ border: '1px solid var(--ui-border, #e5e7eb)', borderRadius: 12, padding: '0.9rem 1rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <strong>{a.title}</strong>
                <Badge tone={ALERT_TONE[a.alertLevel] ?? 'neutral'}>{humanize(a.alertLevel)}</Badge>
                <Badge>{a.crop}</Badge>
                <Badge>{humanize(a.season)}</Badge>
              </div>
              <p style={{ margin: '0.4rem 0', color: 'var(--ui-muted, #475569)', whiteSpace: 'pre-wrap' }}>{a.description}</p>
              <div style={{ fontSize: '0.8rem', color: 'var(--ui-muted, #64748b)' }}>
                {formatDate(a.publishedAt)}
                {a.expert?.name ? ` · ${a.expert.name}` : ''}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

/* -------------------------------------------------------------- soil reports */

export const SoilReportsPanel: React.FC = () => {
  const { isDemo } = useDataEnvironment();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    OpsApi.soilTests({ pageSize: 100 } as any)
      .then((r) => live && setRows(r.data ?? []))
      .catch((e) => {
        if (!live) return;
        setRows([]);
        setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, []);

  const cols: TableColumn<any>[] = [
    { key: 'code', header: 'Test', render: (r) => <code>{r.code}</code>, sortValue: (r) => r.code },
    { key: 'farmer', header: 'Farmer', render: (r) => r.farm?.farmer?.name ?? '—', sortValue: (r) => r.farm?.farmer?.name },
    { key: 'soil', header: 'Soil type', render: (r) => humanize(r.farm?.soilType ?? r.soilType) || '—' },
    { key: 'ph', header: 'pH', render: (r) => r.ph ?? '—', align: 'right', sortValue: (r) => r.ph },
    { key: 'oc', header: 'OC %', render: (r) => r.organicCarbonPct ?? '—', align: 'right', sortValue: (r) => r.organicCarbonPct },
    { key: 'tested', header: 'Tested', render: (r) => formatDate(r.testedAt), sortValue: (r) => r.testedAt },
    {
      key: 'source',
      header: 'Source',
      render: (r) =>
        r.labVerified ? <Badge tone="success">Lab-verified</Badge> : <Badge tone="warning">{r.testingSourceType === 'SYNTHETIC_DEMO' ? 'Synthetic' : 'Unverified'}</Badge>,
    },
    { key: 'review', header: 'Review', render: (r) => <StatusBadge status={r.reviewStatus} />, sortValue: (r) => r.reviewStatus },
  ];

  return (
    <Card padded>
      <CardHeader title="Soil test reports" subtitle={isDemo ? 'Demo soil tests (synthetic, never lab-verified)' : 'Soil tests recorded for your districts'} icon={Sprout} />
      {error ? (
        <EmptyState title="Soil reports unavailable" text={error} />
      ) : (
        <Table columns={cols} rows={rows ?? []} rowKey={(r) => r.id} loading={rows === null} empty={{ icon: Sprout, title: 'No soil tests recorded yet' }} />
      )}
    </Card>
  );
};

/* ----------------------------------------------------------- weather & mandi */

interface MandiPrice {
  id: string;
  commodity: string;
  variety?: string | null;
  market: string;
  district: string;
  minPrice: number;
  maxPrice: number;
  modalPrice: number;
  priceDate: string;
}

const HYDERABAD = { lat: 17.385, lon: 78.4867 };

export const WeatherMandiPanel: React.FC = () => {
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [prices, setPrices] = useState<MandiPrice[] | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    InsightsApi.getWeather(HYDERABAD.lat, HYDERABAD.lon)
      .then((w) => live && setWeather(w))
      .catch((e) => live && setWeatherError(errorText(e)));
    apiClient
      .get('/mandi-prices', { params: { limit: 50 } })
      .then((r) => live && setPrices(r.data?.data ?? []))
      .catch((e) => {
        if (!live) return;
        setPrices([]);
        setPriceError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, []);

  const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const priceCols: TableColumn<MandiPrice>[] = useMemo(
    () => [
      { key: 'commodity', header: 'Commodity', render: (r) => <span style={{ fontWeight: 600 }}>{r.commodity}{r.variety ? ` · ${r.variety}` : ''}</span>, sortValue: (r) => r.commodity },
      { key: 'market', header: 'Market', render: (r) => `${r.market}, ${r.district}`, sortValue: (r) => r.market },
      { key: 'modal', header: 'Modal', render: (r) => inr(r.modalPrice), align: 'right', sortValue: (r) => r.modalPrice },
      { key: 'range', header: 'Min – max', render: (r) => `${inr(r.minPrice)} – ${inr(r.maxPrice)}`, align: 'right' },
      { key: 'date', header: 'Price date', render: (r) => formatDate(r.priceDate), sortValue: (r) => r.priceDate },
    ],
    []
  );

  return (
    <div style={grid(360)}>
      <Card padded>
        <CardHeader
          title="Weather — Hyderabad"
          subtitle="7-day forecast from Open-Meteo"
          icon={CloudSun}
          actions={weather && <Badge tone={weather.source === 'simulated' ? 'warning' : 'success'}>{weather.source === 'simulated' ? 'Simulated — live feed unavailable' : 'Live'}</Badge>}
        />
        {weatherError && <EmptyState title="Weather unavailable" text={weatherError} />}
        {!weather && !weatherError && <EmptyState title="Loading…" />}
        {weather && (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>
              {Math.round(weather.current.tempC)}°C <span style={{ fontSize: '0.95rem', fontWeight: 500 }}>{weather.current.conditionText}</span>
            </div>
            <div style={{ display: 'grid', gap: '0.4rem' }}>
              {weather.forecast.map((d) => (
                <div key={d.date} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.9rem' }}>
                  <span style={{ minWidth: 90, fontWeight: 600 }}>{d.dayName}</span>
                  <span style={{ flex: 1, color: 'var(--ui-muted, #64748b)' }}>{d.conditionText}</span>
                  <span>{Math.round(d.maxTempC)}° / {Math.round(d.minTempC)}°</span>
                  <span style={{ minWidth: 48, textAlign: 'right' }}>{d.rainProbability ?? 0}%</span>
                </div>
              ))}
            </div>
            {weather.agricultureAlerts?.length > 0 && (
              <div style={{ display: 'grid', gap: '0.4rem' }}>
                {weather.agricultureAlerts.map((a) => (
                  <div key={a.id} style={{ fontSize: '0.85rem' }}>
                    <Badge tone={a.severity === 'HIGH' || a.severity === 'CRITICAL' ? 'danger' : 'warning'}>{humanize(a.severity)}</Badge> <strong>{a.title}</strong> — {a.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>
      <Card padded>
        <CardHeader title="Mandi prices" subtitle="Prices recorded in the platform (₹ per quintal)" />
        {priceError ? (
          <EmptyState title="Mandi prices unavailable" text={priceError} />
        ) : (
          <Table columns={priceCols} rows={prices ?? []} rowKey={(r) => r.id} loading={prices === null} empty={{ title: 'No mandi prices recorded yet', text: 'Prices appear here once they are imported from a verified market source.' }} pageSize={10} />
        )}
      </Card>
    </div>
  );
};
