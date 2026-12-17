import React, { useEffect, useState } from 'react';
import { BookOpen, HandCoins, IndianRupee, LandPlot, Users, Wallet } from 'lucide-react';
import { FarmRecordsApi, FarmRecordsListItem, FarmRecordsSummary } from '../../api/farmRecords.api.js';
import { BarList, Card, CardHeader, EmptyState, KpiCard, SearchInput, Table, TableColumn, formatINR, formatNumber, timeAgo } from '../ui/index.js';
import { cropLabel, label } from './farmRecordLabels.js';

const grid = (min: number): React.CSSProperties => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: '1rem' });
const errorText = (e: any) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'Could not load farm records';

/**
 * Farmers → Farm Records: what farmers record in the app, added up by district and crop,
 * and the farmers whose books are synced. Opening a farmer shows their book in the dossier.
 */
export const FarmRecordsOverview: React.FC<{ onOpenFarmer: (farmerId: string) => void }> = ({ onOpenFarmer }) => {
  const [summary, setSummary] = useState<FarmRecordsSummary | null>(null);
  const [rows, setRows] = useState<FarmRecordsListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    FarmRecordsApi.getSummary()
      .then((s) => live && setSummary(s))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      FarmRecordsApi.listFarmers({ q: search.trim() || undefined, pageSize: 200 })
        .then((r) => {
          if (!live) return;
          setRows(r.items);
          setTotal(r.total);
        })
        .catch((e) => live && setError(errorText(e)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [search]);

  const t = summary?.totals;
  const loading = !summary && !error;

  if (error) return <EmptyState title="Farm records unavailable" text={error} />;
  if (summary && t && t.farmers === 0) {
    return (
      <EmptyState
        icon={BookOpen}
        title="No farm records synced yet"
        text="When logged-in farmers use Farm Records in the app, their record books appear here."
      />
    );
  }

  const columns: TableColumn<FarmRecordsListItem>[] = [
    { key: 'name', header: 'Farmer', render: (r) => <span style={{ fontWeight: 600 }}>{r.farmer.name}</span>, sortValue: (r) => r.farmer.name },
    { key: 'place', header: 'Village / district', render: (r) => [r.farmer.village, r.farmer.district].filter(Boolean).join(', ') || '—', sortValue: (r) => r.farmer.district },
    { key: 'acres', header: 'Acres', align: 'right', render: (r) => formatNumber(r.acres), sortValue: (r) => r.acres },
    { key: 'records', header: 'Records', align: 'right', render: (r) => formatNumber(r.recordsCount), sortValue: (r) => r.recordsCount },
    { key: 'spent', header: 'Spent', align: 'right', render: (r) => formatINR(r.investment), sortValue: (r) => r.investment },
    { key: 'income', header: 'Sale value', align: 'right', render: (r) => formatINR(r.income), sortValue: (r) => r.income },
    {
      key: 'dues',
      header: 'Dues',
      align: 'right',
      render: (r) =>
        r.pendingFromBuyers > 0 || r.owedToShops > 0
          ? [r.pendingFromBuyers > 0 ? `in ${formatINR(r.pendingFromBuyers)}` : null, r.owedToShops > 0 ? `out ${formatINR(r.owedToShops)}` : null].filter(Boolean).join(' · ')
          : '—',
      sortValue: (r) => r.pendingFromBuyers + r.owedToShops,
    },
    { key: 'updated', header: 'Last synced', align: 'right', render: (r) => timeAgo(r.updatedAt), sortValue: (r) => r.updatedAt },
  ];

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <div style={grid(180)}>
        <KpiCard label="Farmers with records" value={formatNumber(t?.farmers)} icon={Users} loading={loading} />
        <KpiCard label="Acres recorded" value={formatNumber(t?.acres)} icon={LandPlot} color="#0d9488" soft="#e0f5f2" loading={loading} />
        <KpiCard label="Records" value={formatNumber(t?.records)} icon={BookOpen} color="#2563eb" soft="#e6effd" loading={loading} />
        <KpiCard label="Total spent" value={formatINR(t?.investment, { compact: true })} icon={Wallet} color="#b45309" soft="#fff3d6" loading={loading} />
        <KpiCard label="Sale value" value={formatINR(t?.income, { compact: true })} icon={IndianRupee} color="#15803d" loading={loading} />
        <KpiCard
          label="Dues (buyers owe / owed to shops)"
          value={t ? `${formatINR(t.pendingFromBuyers, { compact: true })} / ${formatINR(t.owedToShops, { compact: true })}` : '—'}
          icon={HandCoins}
          color="#be123c"
          soft="#fde8ec"
          loading={loading}
        />
      </div>

      {summary && (
        <div style={grid(320)}>
          <Card padded>
            <CardHeader title="By district" subtitle="Farmers with records and acres, from farmer profiles" />
            <BarList
              items={summary.byDistrict.slice(0, 10).map((d) => ({ label: d.district, value: d.farmers, hint: `${formatNumber(d.acres)} ac · spent ${formatINR(d.investment, { compact: true })}` }))}
              format={(v) => `${formatNumber(v)} farmers`}
              ariaLabel="Farmers with records by district"
            />
          </Card>
          <Card padded>
            <CardHeader title="By crop" subtitle="Acres under each crop now; money across all seasons" />
            {summary.byCrop.length ? (
              <BarList
                items={summary.byCrop.slice(0, 10).map((c) => ({ label: cropLabel(c.crop), value: c.acres, hint: `${formatNumber(c.farmers)} farmers · spent ${formatINR(c.investment, { compact: true })}` }))}
                format={(v) => `${formatNumber(v)} ac`}
                ariaLabel="Acres by crop"
              />
            ) : (
              <EmptyState title="No crops recorded" />
            )}
          </Card>
          <Card padded>
            <CardHeader title="Spending by category" subtitle="All farmers" />
            <BarList
              items={Object.entries(summary.byCategory)
                .filter(([, v]) => v > 0)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10)
                .map(([k, v]) => ({ label: label(k), value: v }))}
              format={(v) => formatINR(v, { compact: true })}
              ariaLabel="Spending by category"
            />
          </Card>
        </div>
      )}

      <Card padded>
        <CardHeader
          title="Farmers' record books"
          subtitle={`${formatNumber(total)} farmers${summary?.lastSyncAt ? ` · last sync ${timeAgo(summary.lastSyncAt)}` : ''} · open one to see their records`}
          actions={<SearchInput value={search} onChange={setSearch} placeholder="Search name, village or phone" />}
        />
        <Table
          columns={columns}
          rows={rows ?? []}
          rowKey={(r) => r.farmerId}
          loading={rows === null}
          onRowClick={(r) => onOpenFarmer(r.farmerId)}
          empty={{ title: search ? 'No matching farmers' : 'No farm records synced yet' }}
          pageSize={12}
          initialSort={{ key: 'updated', dir: 'desc' }}
        />
      </Card>
    </div>
  );
};
