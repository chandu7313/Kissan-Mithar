import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, History, MapPin } from 'lucide-react';
import { GeoApi, GeoDistrict, GeoMandal, GeoVillage, MasterValues, NEXT, OpsApi, Row } from '../../api/districtOps.api.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import { Badge, Button, formatDate, humanize, Input, SearchInput, Select, StatusBadge, timeAgo } from '../ui/index.js';

// ---------------------------------------------------------------------------
// DEMO indicators
// ---------------------------------------------------------------------------

export const DemoBanner: React.FC = () => {
  const { isDemo } = useDataEnvironment();
  if (!isDemo) return null;
  return (
    <div className="km-demo-banner" role="status">
      <FlaskConical size={16} aria-hidden />
      <strong>DEMO DATA</strong>
      <span>
        You are viewing synthetic demonstration records. Farmers, providers, prices, soil values and diagnoses are not real; contact, SMS and payment actions are
        disabled. Switch to Production in the header for live data.
      </span>
    </div>
  );
};

export const DemoTag: React.FC<{ env?: string | null }> = ({ env }) =>
  env && env !== 'PRODUCTION' ? (
    <Badge tone="violet" title="Synthetic demo record — not real data">
      {env}
    </Badge>
  ) : null;

// ---------------------------------------------------------------------------
// Geography (cached per session)
// ---------------------------------------------------------------------------

let districtCache: Promise<GeoDistrict[]> | null = null;
const mandalCache = new Map<string, Promise<GeoMandal[]>>();
const villageCache = new Map<string, Promise<GeoVillage[]>>();
let masterCache: Promise<MasterValues> | null = null;

export const geoDistricts = () => (districtCache ||= GeoApi.districts().catch((e) => ((districtCache = null), Promise.reject(e))));
export const geoMandals = (districtId: string) => {
  if (!mandalCache.has(districtId)) mandalCache.set(districtId, GeoApi.mandals(districtId));
  return mandalCache.get(districtId)!;
};
export const geoVillages = (mandalId: string) => {
  if (!villageCache.has(mandalId)) villageCache.set(mandalId, GeoApi.villages({ mandalId }));
  return villageCache.get(mandalId)!;
};
export const masterValues = () => (masterCache ||= GeoApi.masterValues().catch((e) => ((masterCache = null), Promise.reject(e))));

export function useMasterValues() {
  const [mv, setMv] = useState<MasterValues>({});
  useEffect(() => {
    masterValues().then(setMv).catch(() => undefined);
  }, []);
  return mv;
}

export interface GeoFilterState {
  districtId: string;
  mandalId: string;
  villageId: string;
}

/** District → mandal → village cascade, limited to districts in the caller's scope. */
export function useGeoFilters() {
  const [districts, setDistricts] = useState<GeoDistrict[]>([]);
  const [mandals, setMandals] = useState<GeoMandal[]>([]);
  const [villages, setVillages] = useState<GeoVillage[]>([]);
  const [geo, setGeo] = useState<GeoFilterState>({ districtId: '', mandalId: '', villageId: '' });

  useEffect(() => {
    geoDistricts()
      .then((all) => {
        const mine = all.filter((d) => d.inScope);
        setDistricts(mine);
        if (mine.length === 1) setGeo((g) => ({ ...g, districtId: mine[0].id }));
      })
      .catch(() => setDistricts([]));
  }, []);
  useEffect(() => {
    setMandals([]);
    if (geo.districtId) geoMandals(geo.districtId).then(setMandals).catch(() => undefined);
  }, [geo.districtId]);
  useEffect(() => {
    setVillages([]);
    if (geo.mandalId) geoVillages(geo.mandalId).then(setVillages).catch(() => undefined);
  }, [geo.mandalId]);

  const set = (patch: Partial<GeoFilterState>) =>
    setGeo((g) => {
      const next = { ...g, ...patch };
      if (patch.districtId !== undefined && patch.districtId !== g.districtId) Object.assign(next, { mandalId: '', villageId: '' });
      if (patch.mandalId !== undefined && patch.mandalId !== g.mandalId) next.villageId = '';
      return next;
    });
  return { districts, mandals, villages, geo, set };
}

export const GeoSelects: React.FC<{ g: ReturnType<typeof useGeoFilters>; compact?: boolean }> = ({ g }) => (
  <>
    <Select aria-label="District" value={g.geo.districtId} onChange={(e) => g.set({ districtId: e.target.value })}>
      {g.districts.length !== 1 && <option value="">All my districts</option>}
      {g.districts.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
          {d.isOperational ? '' : ` (${humanize(d.operationalStatus)})`}
        </option>
      ))}
    </Select>
    <Select aria-label="Mandal" value={g.geo.mandalId} onChange={(e) => g.set({ mandalId: e.target.value })} disabled={!g.geo.districtId}>
      <option value="">All mandals</option>
      {g.mandals.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
          {m.villageCount ? '' : ' (no villages published)'}
        </option>
      ))}
    </Select>
    <Select aria-label="Village" value={g.geo.villageId} onChange={(e) => g.set({ villageId: e.target.value })} disabled={!g.geo.mandalId}>
      <option value="">All villages</option>
      {g.villages.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </Select>
  </>
);

export const FilterBar: React.FC<{
  g: ReturnType<typeof useGeoFilters>;
  search: string;
  onSearch: (v: string) => void;
  status?: { value: string; options: string[]; onChange: (v: string) => void; label?: string };
  dates?: { from: string; to: string; onChange: (from: string, to: string) => void };
  extra?: React.ReactNode;
}> = ({ g, search, onSearch, status, dates, extra }) => (
  <div className="km-filterbar">
    <div className="km-filterbar__search">
      <SearchInput value={search} onChange={onSearch} placeholder="Search code, name or subject…" />
    </div>
    <GeoSelects g={g} />
    {status && (
      <Select aria-label={status.label ?? 'Status'} value={status.value} onChange={(e) => status.onChange(e.target.value)}>
        <option value="">{status.label ? `All ${status.label.toLowerCase()}` : 'All statuses'}</option>
        {status.options.map((s) => (
          <option key={s} value={s}>
            {humanize(s)}
          </option>
        ))}
      </Select>
    )}
    {dates && (
      <>
        <Input type="date" aria-label="From date" value={dates.from} onChange={(e) => dates.onChange(e.target.value, dates.to)} />
        <Input type="date" aria-label="To date" value={dates.to} onChange={(e) => dates.onChange(dates.from, e.target.value)} />
      </>
    )}
    {extra}
  </div>
);

// ---------------------------------------------------------------------------
// Detail helpers
// ---------------------------------------------------------------------------

export const Place: React.FC<{ r: Partial<Row> }> = ({ r }) => (
  <span className="km-place">
    <MapPin size={12} aria-hidden /> {[r.villageName, r.mandalName].filter(Boolean).join(', ') || '—'}
  </span>
);

export const KV: React.FC<{ items: Array<[string, React.ReactNode]> }> = ({ items }) => (
  <dl className="km-kv">
    {items.map(([k, v]) => (
      <React.Fragment key={k}>
        <dt>{k}</dt>
        <dd>{v === null || v === undefined || v === '' ? '—' : v}</dd>
      </React.Fragment>
    ))}
  </dl>
);

export const Section: React.FC<{ title: string; children: React.ReactNode; actions?: React.ReactNode }> = ({ title, children, actions }) => (
  <section className="km-drawer-section">
    <div className="km-drawer-section__head">
      <h4>{title}</h4>
      {actions}
    </div>
    {children}
  </section>
);

/** Next-status buttons from the shared state machine; the server re-validates every transition. */
export const StatusActions: React.FC<{
  machine: keyof typeof NEXT;
  status: string;
  busy?: boolean;
  disabled?: boolean;
  onChange: (next: string) => void;
}> = ({ machine, status, busy, disabled, onChange }) => {
  const next = NEXT[machine][status] ?? [];
  if (!next.length) return <span className="km-muted">Final state — no further changes.</span>;
  return (
    <div className="ui-row" style={{ flexWrap: 'wrap', gap: 8 }}>
      {next.map((s) => (
        <Button key={s} size="sm" variant={/(CANCEL|REJECT)/.test(s) ? 'ghost' : 'secondary'} disabled={busy || disabled} onClick={() => onChange(s)}>
          → {humanize(s)}
        </Button>
      ))}
    </div>
  );
};

export const ActivityList: React.FC<{ entityType: string; entityId: string; refreshKey?: number; preloaded?: Row[] }> = ({ entityType, entityId, refreshKey, preloaded }) => {
  const [rows, setRows] = useState<Row[] | null>(preloaded ?? null);
  useEffect(() => {
    if (preloaded && !refreshKey) return;
    OpsApi.activity(entityType, entityId).then(setRows).catch(() => setRows([]));
  }, [entityType, entityId, refreshKey, preloaded]);
  if (!rows) return <span className="km-muted">Loading history…</span>;
  if (!rows.length) return <span className="km-muted">No history yet.</span>;
  return (
    <ol className="km-activity">
      {rows.map((a) => (
        <li key={a.id}>
          <History size={13} aria-hidden />
          <div>
            <div>
              <strong>{humanize(a.action)}</strong>
              {a.fromStatus || a.toStatus ? (
                <span className="km-muted">
                  {' '}
                  {a.fromStatus ? humanize(a.fromStatus) : '—'} → {a.toStatus ? humanize(a.toStatus) : '—'}
                </span>
              ) : null}
            </div>
            {a.note && <div className="km-muted">{a.note}</div>}
            <div className="km-muted" title={formatDate(a.createdAt)}>
              {timeAgo(a.createdAt)}
              {a.actorRole ? ` · ${humanize(a.actorRole)}` : ''}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
};

export const StatusCell: React.FC<{ status: string; env?: string }> = ({ status, env }) => (
  <span className="ui-row" style={{ gap: 6 }}>
    <StatusBadge status={status} />
    <DemoTag env={env} />
  </span>
);

export const useDebounced = <T,>(value: T, ms = 300) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
};

export const dateOnly = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');

export const useMemoOptions = (mv: MasterValues, key: string) => useMemo(() => mv[key] ?? [], [mv, key]);
