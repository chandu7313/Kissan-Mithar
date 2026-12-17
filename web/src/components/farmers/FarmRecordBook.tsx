import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { FarmBookJson, FarmerFarmRecords, FarmRecordsApi } from '../../api/farmRecords.api.js';
import { Badge, BarList, Card, CardHeader, EmptyState, SkeletonRows, Table, TableColumn, formatINR, formatNumber, timeAgo } from '../ui/index.js';
import { cropLabel, incomeOf, label, outstandingOf, recordDay, recordDetails, spendOf } from './farmRecordLabels.js';

type Rec = FarmBookJson['records'][number];

const errorText = (e: any) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'Could not load farm records';

/**
 * One farmer's record book, read-only, as the farmer keeps it in the app.
 * Opening it writes a FARM_RECORDS_VIEWED audit entry (gateway route policy).
 */
export const FarmRecordBook: React.FC<{ farmerId: string }> = ({ farmerId }) => {
  const [data, setData] = useState<FarmerFarmRecords | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    FarmRecordsApi.getFarmer(farmerId)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [farmerId]);

  const row = data?.book ?? null;
  const book = row?.book;

  const where = useMemo(() => {
    const fields = new Map((book?.fields ?? []).map((f) => [f.id, f]));
    const seasons = new Map((book?.fields ?? []).flatMap((f) => f.seasons.map((s) => [s.id, s] as const)));
    const fieldName = (id?: string | null) => {
      const f = id ? fields.get(id) : undefined;
      return f ? `Field ${String(f.number).padStart(2, '0')}${f.nickname ? ` (${f.nickname})` : ''}` : null;
    };
    return (r: Rec) => {
      if (r.shares?.length) return `Shared: ${r.shares.map((s) => fieldName(s.fieldId) ?? 'field').join(', ')}`;
      const season = r.seasonId ? seasons.get(r.seasonId) : undefined;
      return [fieldName(r.fieldId), season ? cropLabel(season.cropId) : null].filter(Boolean).join(' · ') || '—';
    };
  }, [book]);

  if (error) return <EmptyState title="Farm records unavailable" text={error} />;
  if (!data) return <SkeletonRows rows={4} />;
  if (!row || !book) {
    return <EmptyState icon={BookOpen} title="No farm records synced yet" text="Records appear here once the farmer uses Farm Records in the app while logged in." />;
  }

  const profit = row.received - row.investment;
  const records = [...book.records].sort((a, b) => b.date.localeCompare(a.date));
  const categories = Object.entries(row.byCategory || {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => ({ label: label(k), value: v }));

  const columns: TableColumn<Rec>[] = [
    { key: 'date', header: 'Date', render: (r) => recordDay(r.date), sortValue: (r) => r.date },
    { key: 'where', header: 'Field / crop', render: (r) => where(r) },
    { key: 'kind', header: 'Type', render: (r) => label(r.kind), sortValue: (r) => r.kind },
    {
      key: 'details',
      header: 'Details',
      render: (r) => (
        <span title={r.note || r.voiceText || undefined}>
          {recordDetails(r)}
          {r.note && <span style={{ color: 'var(--ui-text-3)' }}> · {r.note}</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (r) => {
        const out = spendOf(r);
        const inn = incomeOf(r);
        if (inn > 0) return <span style={{ color: '#15803d', fontWeight: 600 }}>+{formatINR(inn)}</span>;
        if (out > 0) return formatINR(out);
        return '—';
      },
      sortValue: (r) => incomeOf(r) || spendOf(r),
    },
    {
      key: 'due',
      header: 'Settled',
      render: (r) => {
        const due = outstandingOf(r);
        if (due <= 0) return r.kind === 'sale' || r.kind === 'expense' ? <Badge tone="success">Paid</Badge> : '—';
        return <Badge tone="warning">{r.kind === 'sale' ? 'Buyer owes' : 'Owes shop'} {formatINR(due)}</Badge>;
      },
    },
  ];

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <div style={{ color: 'var(--ui-text-3)', fontSize: '0.8rem' }}>
        Read-only copy of the farmer's record book · last changed on the phone {timeAgo(row.clientUpdatedAt)}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem' }}>
        <Figure label="Total spent" value={formatINR(row.investment)} />
        <Figure label="Sale value" value={formatINR(row.income)} />
        <Figure label="Money received" value={formatINR(row.received)} />
        <Figure label={profit >= 0 ? 'Profit so far' : 'Loss so far'} value={formatINR(Math.abs(profit))} tone={profit >= 0 ? '#15803d' : '#be123c'} />
      </div>
      {(row.pendingFromBuyers > 0 || row.owedToShops > 0) && (
        <div className="ui-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          {row.pendingFromBuyers > 0 && <Badge tone="warning">Buyers owe {formatINR(row.pendingFromBuyers)}</Badge>}
          {row.owedToShops > 0 && <Badge tone="danger">Owes shops {formatINR(row.owedToShops)}</Badge>}
        </div>
      )}

      <Card padded>
        <CardHeader title="Fields" subtitle={`${formatNumber(row.fieldsCount)} fields · ${formatNumber(row.acres)} acres`} />
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          {book.fields.map((f) => {
            const current = f.seasons.find((s) => s.active) ?? f.seasons[f.seasons.length - 1];
            const past = f.seasons.filter((s) => s !== current);
            return (
              <div key={f.id} style={{ fontSize: '0.88rem' }}>
                <strong>Field {String(f.number).padStart(2, '0')}</strong>
                {f.nickname ? ` (${f.nickname})` : ''} · {formatNumber(f.acres)} ac
                {current && ` · ${cropLabel(current.cropId)}, ${label(current.season)} ${current.year}`}
                {f.treeCount ? ` · ${formatNumber(f.treeCount)} trees` : ''}
                {past.length > 0 && (
                  <span style={{ color: 'var(--ui-text-3)' }}>
                    {' '}
                    · earlier: {past.map((s) => `${cropLabel(s.cropId)} ${label(s.season)} ${s.year}`).join(', ')}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {categories.length > 0 && (
        <Card padded>
          <CardHeader title="Spending by category" />
          <BarList items={categories} format={(v) => formatINR(v)} ariaLabel="Spending by category" />
        </Card>
      )}

      <Card padded>
        <CardHeader title="Records" subtitle={`${formatNumber(records.length)} entries, newest first`} />
        <Table columns={columns} rows={records} rowKey={(r) => r.id} pageSize={10} empty={{ title: 'No records yet' }} />
      </Card>
    </div>
  );
};

const Figure: React.FC<{ label: string; value: string; tone?: string }> = ({ label: text, value, tone }) => (
  <Card padded>
    <div style={{ fontSize: '0.75rem', color: 'var(--ui-text-3)', fontWeight: 600 }}>{text}</div>
    <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: 4, color: tone || 'var(--ui-text)' }}>{value}</div>
  </Card>
);
