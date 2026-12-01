import React, { useEffect, useMemo, useState } from 'react';
import { Handshake, IndianRupee, Package, ShoppingBasket, Store, Truck, Users } from 'lucide-react';
import type { AgriProductListing, AgriProductRequest } from '../../api/agriBazaar.api.js';
import { OpsApi } from '../../api/districtOps.api.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';
import {
  AreaChart,
  Badge,
  BarList,
  Button,
  Card,
  CardHeader,
  DonutChart,
  EmptyState,
  KpiCard,
  StatusBadge,
  Table,
  TableColumn,
  formatDate,
  formatINR,
  formatNumber,
  humanize,
} from '../ui/index.js';

/*
 * Agri Bazaar admin panels computed from the listings and buyer requests the
 * page loads for the selected data view (PRODUCTION or DEMO). Nothing here is
 * a fixed number: an empty marketplace shows empty states.
 */

const grid = (min: number): React.CSSProperties => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: '1rem' });
const CLOSED_LISTING = new Set(['SOLD', 'CLOSED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'INACTIVE']);
const CLOSED_REQUEST = new Set(['DELIVERED', 'CANCELLED', 'COMPLETED', 'CLOSED']);

function lastMonths(n: number) {
  const out: Array<{ key: string; label: string }> = [];
  const d = new Date();
  d.setDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, label: m.toLocaleString('en-IN', { month: 'short' }) });
  }
  return out;
}
const monthKey = (iso: string) => (iso ? iso.slice(0, 7) : '');

export const BazaarOverview: React.FC<{
  listings: AgriProductListing[];
  requests: AgriProductRequest[];
  loading: boolean;
  onFindMatches: (r: AgriProductRequest) => void;
}> = ({ listings, requests, loading, onFindMatches }) => {
  const stats = useMemo(() => {
    const activeListings = listings.filter((l) => !CLOSED_LISTING.has(l.status)).length;
    const openRequests = requests.filter((r) => !CLOSED_REQUEST.has(r.status)).length;
    const matches = requests.reduce((a, r) => a + (r.matches?.length ?? 0), 0);

    const byCrop = new Map<string, number>();
    for (const l of listings) byCrop.set(l.productName || 'Unnamed', (byCrop.get(l.productName || 'Unnamed') ?? 0) + 1);
    const cropBars = [...byCrop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));

    const byStatus = new Map<string, number>();
    for (const r of requests) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
    const statusSegments = [...byStatus.entries()].map(([label, value]) => ({ label: humanize(label), value }));

    const months = lastMonths(6);
    const series = months.map((m) => ({
      label: m.label,
      listings: listings.filter((l) => monthKey(l.createdAt) === m.key).length,
      requests: requests.filter((r) => monthKey(r.createdAt) === m.key).length,
    }));
    return { activeListings, openRequests, matches, cropBars, statusSegments, series };
  }, [listings, requests]);

  const recent = useMemo(() => [...requests].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 8), [requests]);
  const cols: TableColumn<AgriProductRequest>[] = [
    { key: 'crop', header: 'Requirement', render: (r) => <span style={{ fontWeight: 600 }}>{r.productName}{r.variety ? ` · ${r.variety}` : ''}</span>, sortValue: (r) => r.productName },
    { key: 'buyer', header: 'Buyer', render: (r) => r.buyer?.name ?? '—', sortValue: (r) => r.buyer?.name },
    { key: 'qty', header: 'Quantity', render: (r) => `${formatNumber(r.requiredQuantity)} ${r.quantityUnit ?? ''}`, align: 'right', sortValue: (r) => r.requiredQuantity },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, sortValue: (r) => r.status },
    { key: 'created', header: 'Posted', render: (r) => formatDate(r.createdAt), sortValue: (r) => r.createdAt },
    { key: 'act', header: '', render: (r) => <Button size="sm" variant="soft" onClick={() => onFindMatches(r)}>Find matches</Button>, align: 'right' },
  ];

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <div style={grid(190)}>
        <KpiCard label="Crop listings" value={formatNumber(listings.length)} icon={Package} loading={loading} />
        <KpiCard label="Active listings" value={formatNumber(stats.activeListings)} icon={Store} color="#2563eb" soft="#e6effd" loading={loading} />
        <KpiCard label="Buyer requirements" value={formatNumber(requests.length)} icon={ShoppingBasket} color="#b45309" soft="#fff3d6" loading={loading} />
        <KpiCard label="Open procurement" value={formatNumber(stats.openRequests)} icon={Truck} color="#7c3aed" soft="#efe8fd" loading={loading} />
        <KpiCard label="Matches made" value={formatNumber(stats.matches)} icon={Handshake} loading={loading} />
      </div>
      <div style={grid(320)}>
        <Card padded>
          <CardHeader title="Listings by crop" subtitle="Top crops by number of listings" />
          {stats.cropBars.length ? <BarList items={stats.cropBars} ariaLabel="Listings by crop" /> : <EmptyState title={loading ? 'Loading…' : 'No crop listings yet'} />}
        </Card>
        <Card padded>
          <CardHeader title="Buyer requirements by status" />
          {stats.statusSegments.length ? (
            <DonutChart segments={stats.statusSegments} centerLabel="Requirements" centerValue={formatNumber(requests.length)} ariaLabel="Buyer requirements by status" />
          ) : (
            <EmptyState title={loading ? 'Loading…' : 'No buyer requirements yet'} />
          )}
        </Card>
        <Card padded>
          <CardHeader title="Monthly activity" subtitle="Listings and requirements posted, last 6 months" />
          {stats.series.some((p) => p.listings > 0 || p.requests > 0) ? (
            <AreaChart data={stats.series} xKey="label" series={[{ key: 'listings', label: 'Listings' }, { key: 'requests', label: 'Requirements' }]} height={200} ariaLabel="Monthly listings and requirements" />
          ) : (
            <EmptyState title={loading ? 'Loading…' : 'No activity in the last 6 months'} />
          )}
        </Card>
      </div>
      <Card padded>
        <CardHeader title="Latest buyer requirements" />
        <Table columns={cols} rows={recent} rowKey={(r) => r.id} loading={loading} empty={{ title: 'No buyer requirements yet' }} pageSize={8} />
      </Card>
    </div>
  );
};

/* ------------------------------------------------------------- suppliers */

export const SuppliersPanel: React.FC = () => {
  const { isDemo } = useDataEnvironment();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    OpsApi.providers({ pageSize: 200 } as any)
      .then((r) => live && setRows(r.data ?? []))
      .catch((e) => {
        if (!live) return;
        setRows([]);
        setError(e?.response?.data?.error?.message || e?.message || 'Could not load suppliers');
      });
    return () => {
      live = false;
    };
  }, []);

  const cols: TableColumn<any>[] = [
    { key: 'name', header: 'Supplier', render: (r) => <span style={{ fontWeight: 600 }}>{r.displayName}</span>, sortValue: (r) => r.displayName },
    { key: 'type', header: 'Type', render: (r) => humanize(r.providerType), sortValue: (r) => r.providerType },
    { key: 'code', header: 'Code', render: (r) => <code>{r.code}</code> },
    {
      key: 'verified',
      header: 'Verification',
      render: (r) => <Badge tone={r.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}>{humanize(r.verificationStatus)}</Badge>,
      sortValue: (r) => r.verificationStatus,
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, sortValue: (r) => r.status },
  ];

  return (
    <Card padded>
      <CardHeader title="Suppliers & service providers" subtitle={isDemo ? 'Demo providers (synthetic, unverified)' : 'Providers registered for your districts'} icon={Users} />
      {error ? (
        <EmptyState title="Suppliers unavailable" text={error} />
      ) : (
        <Table columns={cols} rows={rows ?? []} rowKey={(r) => r.id} loading={rows === null} empty={{ icon: Users, title: 'No suppliers registered yet' }} />
      )}
    </Card>
  );
};

/* --------------------------------------------------------------- reports */

export const BazaarReports: React.FC<{ requests: AgriProductRequest[]; loading: boolean }> = ({ requests, loading }) => {
  const r = useMemo(() => {
    const delivered = requests.filter((x) => x.status === 'DELIVERED');
    const quoted = requests.filter((x) => x.finalQuotePrice && x.procurementCost);
    const tradeValue = delivered.reduce((a, x) => a + (x.finalQuotePrice ?? 0) * (x.verifiedQuantity ?? x.requiredQuantity ?? 0), 0);
    const volume = delivered.reduce((a, x) => a + (x.verifiedQuantity ?? x.requiredQuantity ?? 0), 0);
    const margin = quoted.length ? quoted.reduce((a, x) => a + ((x.finalQuotePrice! - x.procurementCost!) / x.procurementCost!) * 100, 0) / quoted.length : null;
    const withMatch = requests.filter((x) => (x.matches?.length ?? 0) > 0).length;
    return { delivered: delivered.length, tradeValue, volume, margin, matchRate: requests.length ? (withMatch / requests.length) * 100 : null };
  }, [requests]);

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <div style={grid(210)}>
        <KpiCard label="Delivered trade value" value={formatINR(r.tradeValue, { compact: true })} icon={IndianRupee} loading={loading} />
        <KpiCard label="Delivered requirements" value={formatNumber(r.delivered)} icon={Truck} loading={loading} />
        <KpiCard label="Delivered volume" value={formatNumber(Math.round(r.volume))} icon={Package} loading={loading} />
        <KpiCard label="Average quoted margin" value={r.margin === null ? '—' : `${r.margin.toFixed(1)}%`} icon={IndianRupee} color="#7c3aed" soft="#efe8fd" loading={loading} />
        <KpiCard label="Requirements with a match" value={r.matchRate === null ? '—' : `${r.matchRate.toFixed(0)}%`} icon={Handshake} loading={loading} />
      </div>
      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ui-muted, #64748b)' }}>
        Computed from the buyer requirements in the current view. Trade value uses the final quote × verified (or required) quantity of delivered requirements.
      </p>
    </div>
  );
};

/* ------------------------------------------------------------ procurement */

const PROCUREMENT_STAGES = new Set(['SUPPLIER_IDENTIFIED', 'VERIFICATION_IN_PROGRESS', 'PROCUREMENT_IN_PROGRESS', 'DELIVERY_IN_PROGRESS', 'DELIVERED']);

export const ProcurementPanel: React.FC<{ requests: AgriProductRequest[]; loading: boolean; onEdit: (r: AgriProductRequest) => void }> = ({ requests, loading, onEdit }) => {
  const rows = useMemo(() => requests.filter((r) => PROCUREMENT_STAGES.has(r.status)), [requests]);
  const inFlight = rows.filter((r) => r.status !== 'DELIVERED');
  const committed = inFlight.reduce((a, r) => a + (r.procurementCost ?? 0) * (r.verifiedQuantity ?? r.requiredQuantity ?? 0), 0);
  const volume = inFlight.reduce((a, r) => a + (r.verifiedQuantity ?? r.requiredQuantity ?? 0), 0);

  const cols: TableColumn<AgriProductRequest>[] = [
    { key: 'crop', header: 'Requirement', render: (r) => <span style={{ fontWeight: 600 }}>{r.productName}{r.variety ? ` · ${r.variety}` : ''}</span>, sortValue: (r) => r.productName },
    { key: 'buyer', header: 'Buyer', render: (r) => r.buyer?.name ?? '—', sortValue: (r) => r.buyer?.name },
    { key: 'qty', header: 'Quantity', render: (r) => `${formatNumber(r.verifiedQuantity ?? r.requiredQuantity)} ${r.quantityUnit ?? ''}`, align: 'right' },
    { key: 'cost', header: 'Procurement cost', render: (r) => (r.procurementCost ? formatINR(r.procurementCost) : '—'), align: 'right', sortValue: (r) => r.procurementCost },
    { key: 'quote', header: 'Quote', render: (r) => (r.finalQuotePrice ? formatINR(r.finalQuotePrice) : '—'), align: 'right', sortValue: (r) => r.finalQuotePrice },
    { key: 'status', header: 'Stage', render: (r) => <StatusBadge status={r.status} />, sortValue: (r) => r.status },
    { key: 'act', header: '', render: (r) => <Button size="sm" variant="soft" onClick={() => onEdit(r)}>Update</Button>, align: 'right' },
  ];

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <div style={grid(210)}>
        <KpiCard label="In procurement" value={formatNumber(inFlight.length)} icon={Truck} loading={loading} />
        <KpiCard label="Delivered" value={formatNumber(rows.length - inFlight.length)} icon={Package} loading={loading} />
        <KpiCard label="Volume in flight" value={formatNumber(Math.round(volume))} icon={ShoppingBasket} loading={loading} />
        <KpiCard label="Committed procurement cost" value={formatINR(committed, { compact: true })} icon={IndianRupee} loading={loading} />
      </div>
      <Card padded>
        <CardHeader title="Procurement pipeline" subtitle="Buyer requirements from supplier identification to delivery" icon={Truck} />
        <Table columns={cols} rows={rows} rowKey={(r) => r.id} loading={loading} empty={{ icon: Truck, title: 'Nothing in procurement yet' }} />
      </Card>
    </div>
  );
};
