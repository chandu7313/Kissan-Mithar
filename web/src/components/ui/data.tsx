import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Minus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Card, EmptyState, SkeletonRows, Skeleton } from './primitives.js';
import { Sparkline } from './charts.js';

// ---------------------------------------------------------------- KPI card
export const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  color?: string;
  soft?: string;
  changePct?: number | null;
  changeNote?: string;
  trend?: number[];
  loading?: boolean;
  onClick?: () => void;
}> = ({ label, value, icon: Icon, color = '#15803d', soft = '#e8f6ec', changePct, changeNote = 'vs prev. 30 days', trend, loading, onClick }) => {
  const dir = changePct === null || changePct === undefined ? null : changePct > 0 ? 'up' : changePct < 0 ? 'down' : 'flat';
  const DeltaIcon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  return (
    <Card
      interactive={Boolean(onClick)}
      onClick={onClick}
      onKeyDown={(e) => onClick && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick())}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      className="ui-kpi"
      style={{ ['--kpi-glow' as any]: `${color}1f` }}
    >
      <div className="ui-kpi__top">
        <span className="ui-kpi__label">{label}</span>
        <span className="ui-kpi__icon" style={{ background: soft, color }}>
          <Icon size={18} aria-hidden />
        </span>
      </div>
      {loading ? <Skeleton width={90} height={30} /> : <div className="ui-kpi__value">{value}</div>}
      <div className="ui-kpi__foot">
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minWidth: 0 }}>
          {dir && (
            <span className={`ui-delta ui-delta--${dir}`}>
              <DeltaIcon size={13} aria-hidden />
              {Math.abs(changePct as number)}%
            </span>
          )}
          {dir === null && changePct === null && <span className="ui-delta ui-delta--flat">New</span>}
          {(dir || changePct === null) && <span className="ui-delta__note">{changeNote}</span>}
        </span>
        {trend && trend.length > 1 && <Sparkline values={trend} color={color} />}
      </div>
    </Card>
  );
};

// ---------------------------------------------------------------- Timeline
export const Timeline: React.FC<{
  items: Array<{ id: string; icon: LucideIcon; color: string; soft: string; title: React.ReactNode; meta: React.ReactNode; trailing?: React.ReactNode; onClick?: () => void }>;
}> = ({ items }) => (
  <div className="ui-timeline">
    {items.map((it) => {
      const Icon = it.icon;
      return (
        <div
          key={it.id}
          className="ui-timeline__item"
          onClick={it.onClick}
          style={{ cursor: it.onClick ? 'pointer' : undefined }}
          role={it.onClick ? 'button' : undefined}
          tabIndex={it.onClick ? 0 : undefined}
          onKeyDown={(e) => it.onClick && e.key === 'Enter' && it.onClick()}
        >
          <span className="ui-timeline__dot" style={{ background: it.soft, color: it.color }}>
            <Icon size={15} aria-hidden />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="ui-timeline__title">{it.title}</div>
            <div className="ui-timeline__meta">{it.meta}</div>
          </div>
          {it.trailing}
        </div>
      );
    })}
  </div>
);

// ---------------------------------------------------------------- Data table
export interface TableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  loading,
  onRowClick,
  empty,
  initialSort,
  pageSize = 12,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  loading?: boolean;
  onRowClick?: (r: T) => void;
  empty?: { title: string; text?: string; icon?: LucideIcon; action?: React.ReactNode };
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  pageSize?: number;
}) {
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const f = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = f(a) ?? '';
      const vb = f(b) ?? '';
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === 'asc' ? r : -r;
    });
  }, [rows, sort, columns]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pages);
  const visible = sorted.slice((current - 1) * pageSize, current * pageSize);

  if (loading) return <SkeletonRows rows={6} />;
  if (!rows.length) return <EmptyState title={empty?.title || 'Nothing here yet'} text={empty?.text} icon={empty?.icon} action={empty?.action} />;

  return (
    <>
      <div className="ui-table-wrap">
        <table className="ui-table">
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} style={{ width: c.width, textAlign: c.align }} aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {c.sortValue ? (
                      <button
                        onClick={() => {
                          setSort(active && sort!.dir === 'asc' ? { key: c.key, dir: 'desc' } : { key: c.key, dir: 'asc' });
                          setPage(1);
                        }}
                      >
                        {c.header}
                        {active ? sort!.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} /> : <ChevronDown size={12} style={{ opacity: 0.3 }} />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr
                key={rowKey(r)}
                className={onRowClick ? 'is-clickable' : undefined}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={(e) => onRowClick && e.key === 'Enter' && onRowClick(r)}
              >
                {columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align }} className={c.align === 'right' ? 'num' : undefined}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="ui-row ui-row--between" style={{ padding: '0.75rem 1rem', borderTop: '1px solid var(--ui-border)', fontSize: '0.8rem', color: 'var(--ui-text-3)' }}>
          <span>
            Showing {(current - 1) * pageSize + 1}–{Math.min(current * pageSize, sorted.length)} of {sorted.length}
          </span>
          <span className="ui-row" style={{ gap: 4 }}>
            <button className="ui-btn ui-btn--secondary ui-btn--sm" disabled={current === 1} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <span style={{ padding: '0 0.5rem', fontWeight: 600, color: 'var(--ui-text-2)' }}>
              {current} / {pages}
            </span>
            <button className="ui-btn ui-btn--secondary ui-btn--sm" disabled={current === pages} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </span>
        </div>
      )}
    </>
  );
}
