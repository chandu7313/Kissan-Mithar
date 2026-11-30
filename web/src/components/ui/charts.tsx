import React, { useEffect, useMemo, useRef, useState } from 'react';

/** Brand-aligned categorical palette (validated for contrast on white). */
export const CHART_COLORS = ['#15803d', '#f59e0b', '#2563eb', '#7c3aed', '#0d9488', '#e11d48', '#65a30d', '#c2410c'];

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const niceMax = (v: number) => {
  if (v <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
};

// ---------------------------------------------------------------- Area / line chart
export interface Series {
  key: string;
  label: string;
  color?: string;
}

export const AreaChart: React.FC<{
  data: Array<Record<string, number | string>>;
  xKey: string;
  series: Series[];
  height?: number;
  stacked?: boolean;
  ariaLabel: string;
}> = ({ data, xKey, series, height = 260, ariaLabel }) => {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 16, right: 16, bottom: 28, left: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const x = (i: number) => pad.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t));

  const paths = useMemo(
    () =>
      series.map((s, si) => {
        const pts = data.map((d, i) => [x(i), y(Number(d[s.key]) || 0)] as const);
        // Smooth curve (monotone-ish cubic)
        const line = pts.reduce((acc, [px, py], i) => {
          if (i === 0) return `M${px},${py}`;
          const [qx, qy] = pts[i - 1];
          const cx = (qx + px) / 2;
          return `${acc} C${cx},${qy} ${cx},${py} ${px},${py}`;
        }, '');
        const area = `${line} L${pts[pts.length - 1]?.[0] ?? 0},${pad.top + innerH} L${pts[0]?.[0] ?? 0},${pad.top + innerH} Z`;
        return { s, color: s.color || CHART_COLORS[si % CHART_COLORS.length], line, area };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, series, width, height, max]
  );

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = (e.target as SVGRectElement).getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1)))));
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="ui-chart" width={width} height={height} role="img" aria-label={ariaLabel}>
        <defs>
          {paths.map((p) => (
            <linearGradient key={p.s.key} id={`grad-${p.s.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={p.color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={p.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="#edf1ed" strokeDasharray={t === 0 ? undefined : '3 4'} />
            <text x={pad.left - 8} y={y(t) + 4} fontSize={11} fill="#8a9a8f" textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <text key={i} x={x(i)} y={height - 8} fontSize={11} fill={hover === i ? '#0f1f14' : '#8a9a8f'} fontWeight={hover === i ? 700 : 500} textAnchor="middle">
            {String(d[xKey])}
          </text>
        ))}
        {paths.map((p) => (
          <g key={p.s.key}>
            <path d={p.area} fill={`url(#grad-${p.s.key})`} />
            <path d={p.line} fill="none" stroke={p.color} strokeWidth={2.4} strokeLinecap="round" />
          </g>
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#c7d2c9" strokeDasharray="4 4" />
            {paths.map((p) => (
              <circle key={p.s.key} cx={x(hover)} cy={y(Number(data[hover][p.s.key]) || 0)} r={4.5} fill="#fff" stroke={p.color} strokeWidth={2.4} />
            ))}
          </g>
        )}
        <rect x={pad.left} y={pad.top} width={Math.max(0, innerW)} height={Math.max(0, innerH)} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover !== null && data[hover] && (
        <div className="ui-chart-tooltip" style={{ left: x(hover), top: pad.top + 8 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>{String(data[hover][xKey])}</div>
          {paths.map((p) => (
            <div key={p.s.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color }} />
              {p.s.label}: <b>{Number(data[hover][p.s.key]) || 0}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Donut
export const DonutChart: React.FC<{
  segments: Array<{ label: string; value: number; color?: string }>;
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string | number;
  ariaLabel: string;
}> = ({ segments, size = 170, thickness = 20, centerLabel, centerValue, ariaLabel }) => {
  const [hover, setHover] = useState<number | null>(null);
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel} style={{ flexShrink: 0 }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef3ee" strokeWidth={thickness} />
        {total > 0 &&
          segments.map((s, i) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color || CHART_COLORS[i % CHART_COLORS.length]}
                strokeWidth={hover === i ? thickness + 4 : thickness}
                strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                style={{ transition: 'stroke-width 0.15s', cursor: 'pointer' }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            );
            offset += len;
            return el;
          })}
        <text x="50%" y="47%" textAnchor="middle" fontSize={size * 0.17} fontWeight={800} fill="#0f1f14" style={{ fontFamily: 'var(--font-heading)' }}>
          {hover !== null ? segments[hover].value : centerValue ?? total}
        </text>
        <text x="50%" y="60%" textAnchor="middle" fontSize={11} fill="#6b7c70">
          {hover !== null ? segments[hover].label : centerLabel}
        </text>
      </svg>
      <div className="ui-stack" style={{ gap: '0.5rem', flex: '1 1 140px', minWidth: 0 }}>
        {segments.map((s, i) => (
          <div key={s.label} className="ui-row ui-row--between" style={{ fontSize: '0.8rem', opacity: hover === null || hover === i ? 1 : 0.5 }} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="ui-row" style={{ gap: 8, minWidth: 0 }}>
              <i style={{ width: 10, height: 10, borderRadius: 3, background: s.color || CHART_COLORS[i % CHART_COLORS.length], flexShrink: 0 }} />
              <span style={{ color: 'var(--ui-text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</span>
            </span>
            <span style={{ fontWeight: 700, color: 'var(--ui-text)', fontVariantNumeric: 'tabular-nums' }}>
              {s.value}
              <span style={{ color: 'var(--ui-text-3)', fontWeight: 500, marginLeft: 6 }}>{total ? Math.round((s.value / total) * 100) : 0}%</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Horizontal bars
export const BarList: React.FC<{ items: Array<{ label: string; value: number; hint?: string; color?: string }>; format?: (v: number) => string; ariaLabel: string }> = ({
  items,
  format = (v) => String(v),
  ariaLabel,
}) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="ui-stack" role="list" aria-label={ariaLabel} style={{ gap: '0.7rem' }}>
      {items.map((it, i) => (
        <div key={it.label} role="listitem">
          <div className="ui-row ui-row--between" style={{ fontSize: '0.8rem', marginBottom: 5 }}>
            <span style={{ color: 'var(--ui-text-2)', fontWeight: 600 }}>
              {it.label}
              {it.hint && <span style={{ color: 'var(--ui-text-3)', fontWeight: 500, marginLeft: 6 }}>{it.hint}</span>}
            </span>
            <span style={{ fontWeight: 700, color: 'var(--ui-text)', fontVariantNumeric: 'tabular-nums' }}>{format(it.value)}</span>
          </div>
          <div className="ui-meter" style={{ height: 9 }}>
            <span style={{ width: `${(it.value / max) * 100}%`, background: it.color || CHART_COLORS[i % CHART_COLORS.length] }} />
          </div>
        </div>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------- Sparkline
export const Sparkline: React.FC<{ values: number[]; color?: string; width?: number; height?: number }> = ({ values, color = '#15803d', width = 96, height = 30 }) => {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / (max - min || 1)) * (height - 6)]);
  const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const id = `spark-${color.replace('#', '')}`;
  return (
    <svg width={width} height={height} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.25} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${d} L${width - 2},${height} L2,${height} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.8} fill={color} />
    </svg>
  );
};
