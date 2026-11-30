import React from 'react';
import { ChevronRight, Inbox, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

// ---------------------------------------------------------------- Button
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft' | 'gold';
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: LucideIcon;
  iconOnly?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', icon: Icon, iconOnly, loading, className, children, disabled, type = 'button', ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx('ui-btn', `ui-btn--${variant}`, size !== 'md' && `ui-btn--${size}`, iconOnly && 'ui-btn--icon', className)}
      {...rest}
    >
      {loading ? <span className="ui-btn__spinner" aria-hidden /> : Icon ? <Icon size={size === 'sm' ? 14 : 16} aria-hidden /> : null}
      {iconOnly ? <span className="ui-sr-only">{children}</span> : children}
    </button>
  )
);
Button.displayName = 'Button';

// ---------------------------------------------------------------- Badge
export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet';
export const Badge: React.FC<{ tone?: Tone; dot?: boolean; children: React.ReactNode; title?: string }> = ({ tone = 'neutral', dot, children, title }) => (
  <span className={`ui-badge ui-badge--${tone}`} title={title}>
    {dot && <span className="ui-badge__dot" />}
    {children}
  </span>
);

/** Maps workflow status strings used across services to a badge tone. */
export function statusTone(status: string | null | undefined): Tone {
  const s = String(status || '').toUpperCase();
  if (/(COMPLETED|DELIVERED|APPROVED|ACCEPTED|SUCCESS|VERIFIED|AVAILABLE|ACTIVE|PLAN_READY|DIAGNOSED|PROCURED)/.test(s)) return 'success';
  if (/(CANCELLED|REJECTED|FAILED|INACTIVE|VERIFICATION_FAILED|CRITICAL)/.test(s)) return 'danger';
  if (/(PENDING|SUBMITTED|NEW|NEEDS_INFORMATION|MAINTENANCE|URGENT|WARNING)/.test(s)) return 'warning';
  if (/(ASSIGNED|IN_PROGRESS|UNDER_REVIEW|SOURCING|SUPPLIER|VERIFICATION|PROCUREMENT|DELIVERY|RENTED|BUSY|NEGOTIATION|SCHEDULED|AUTHORIZED|LABOURERS)/.test(s)) return 'info';
  if (/(REFUNDED)/.test(s)) return 'violet';
  return 'neutral';
}

export const humanize = (s: string | null | undefined) =>
  String(s || '—')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());

export const StatusBadge: React.FC<{ status: string | null | undefined }> = ({ status }) => (
  <Badge tone={statusTone(status)} dot>
    {humanize(status)}
  </Badge>
);

// ---------------------------------------------------------------- Card
export const Card: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { padded?: boolean; interactive?: boolean }
> = ({ padded, interactive, className, ...rest }) => (
  <div className={cx('ui-card', padded && 'ui-card--pad', interactive && 'ui-card--interactive', className)} {...rest} />
);

export const CardHeader: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; icon?: LucideIcon; actions?: React.ReactNode }> = ({
  title,
  subtitle,
  icon: Icon,
  actions,
}) => (
  <div className="ui-card__header">
    <div style={{ minWidth: 0 }}>
      <h3 className="ui-card__title">
        {Icon && <Icon size={17} color="var(--ui-brand)" aria-hidden />}
        {title}
      </h3>
      {subtitle && <p className="ui-card__subtitle">{subtitle}</p>}
    </div>
    {actions && <div className="ui-row">{actions}</div>}
  </div>
);

// ---------------------------------------------------------------- Page header
export const PageHeader: React.FC<{
  title: string;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  crumbs?: string[];
  actions?: React.ReactNode;
}> = ({ title, subtitle, icon: Icon, crumbs, actions }) => (
  <header className="ui-page-header">
    <div className="ui-page-header__lead">
      {Icon && (
        <div className="ui-page-header__icon" aria-hidden>
          <Icon size={22} />
        </div>
      )}
      <div style={{ minWidth: 0 }}>
        {crumbs && crumbs.length > 0 && (
          <nav className="ui-page-header__crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <React.Fragment key={c}>
                {i > 0 && <ChevronRight size={12} aria-hidden />}
                <span>{c}</span>
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="ui-page-header__title">{title}</h1>
        {subtitle && <p className="ui-page-header__subtitle">{subtitle}</p>}
      </div>
    </div>
    {actions && <div className="ui-page-header__actions">{actions}</div>}
  </header>
);

// ---------------------------------------------------------------- Tabs & segmented
export interface TabItem<K extends string> {
  key: K;
  label: string;
  count?: number;
  icon?: LucideIcon;
}
export function Tabs<K extends string>({ items, value, onChange, ariaLabel }: { items: TabItem<K>[]; value: K; onChange: (k: K) => void; ariaLabel?: string }) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((t) => {
        const Icon = t.icon;
        return (
          <button key={t.key} role="tab" aria-selected={value === t.key} className="ui-tab" onClick={() => onChange(t.key)} type="button">
            {Icon && <Icon size={15} aria-hidden />}
            {t.label}
            {t.count !== undefined && <span className="ui-tab__count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<K extends string>({ options, value, onChange, ariaLabel }: { options: Array<{ key: K; label: string }>; value: K; onChange: (k: K) => void; ariaLabel?: string }) {
  return (
    <div className="ui-segmented" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<K extends string>({ options, value, onChange }: { options: Array<{ key: K; label: string; count?: number }>; value: K; onChange: (k: K) => void }) {
  return (
    <div className="ui-row" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
      {options.map((o) => (
        <button key={o.key} type="button" className="ui-chip" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}
          {o.count !== undefined && <span style={{ opacity: 0.7 }}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Form fields
export const Field: React.FC<{ label: string; required?: boolean; hint?: string; error?: string | null; className?: string; children: React.ReactNode; htmlFor?: string }> = ({
  label,
  required,
  hint,
  error,
  className,
  children,
  htmlFor,
}) => (
  <div className={cx('ui-field', className)}>
    <label className="ui-field__label" htmlFor={htmlFor}>
      {label}
      {required && <em aria-hidden>*</em>}
    </label>
    {children}
    {error ? <span className="ui-field__error" role="alert">{error}</span> : hint ? <span className="ui-field__hint">{hint}</span> : null}
  </div>
);

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cx('ui-input', className)} {...p} />
));
Input.displayName = 'Input';

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, ...p }) => <select className={cx('ui-select', className)} {...p} />;
export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...p }) => <textarea className={cx('ui-textarea', className)} {...p} />;

export const SearchInput: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string }> = ({ value, onChange, placeholder = 'Search…', ariaLabel }) => (
  <div className="ui-input-group">
    <Search size={16} aria-hidden />
    <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={ariaLabel || placeholder} type="search" />
  </div>
);

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }> = ({ checked, onChange, label, disabled }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} className="ui-switch" disabled={disabled} onClick={() => onChange(!checked)} />
);

// ---------------------------------------------------------------- Empty / skeleton / avatar / meter
export const EmptyState: React.FC<{ icon?: LucideIcon; title: string; text?: string; action?: React.ReactNode }> = ({ icon: Icon = Inbox, title, text, action }) => (
  <div className="ui-empty">
    <div className="ui-empty__icon">
      <Icon size={24} aria-hidden />
    </div>
    <div className="ui-empty__title">{title}</div>
    {text && <div className="ui-empty__text">{text}</div>}
    {action && <div style={{ marginTop: '0.5rem' }}>{action}</div>}
  </div>
);

export const Skeleton: React.FC<{ width?: number | string; height?: number | string; radius?: number; style?: React.CSSProperties }> = ({ width = '100%', height = 14, radius = 8, style }) => (
  <div className="ui-skeleton" style={{ width, height, borderRadius: radius, ...style }} aria-hidden />
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="ui-stack" style={{ padding: '1rem 1.25rem' }} aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="ui-row" style={{ gap: '1rem' }}>
        <Skeleton width={36} height={36} radius={12} />
        <div style={{ flex: 1 }} className="ui-stack">
          <Skeleton width={`${50 + ((i * 13) % 35)}%`} height={12} />
          <Skeleton width={`${25 + ((i * 7) % 20)}%`} height={10} />
        </div>
        <Skeleton width={80} height={22} radius={999} />
      </div>
    ))}
  </div>
);

const AVATAR_COLORS = ['#15803d', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#1d4ed8', '#4d7c0f', '#c2410c'];
export const Avatar: React.FC<{ name?: string | null; size?: number }> = ({ name, size = 34 }) => {
  const label = (name || '?').trim();
  const initials = label
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  const color = AVATAR_COLORS[[...label].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span className="ui-avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: color }} aria-hidden>
      {initials || '?'}
    </span>
  );
};

export const Meter: React.FC<{ value: number; max?: number; color?: string; label?: string }> = ({ value, max = 100, color, label }) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="ui-meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <span style={{ width: `${pct}%`, background: color }} />
    </div>
  );
};

// ---------------------------------------------------------------- formatting helpers
export const formatINR = (n: number | null | undefined, opts: { compact?: boolean } = {}) => {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  if (opts.compact && Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(n >= 1e7 ? 0 : 1)}L`;
  return `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};

export const formatNumber = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'));

export const timeAgo = (iso: string | Date | null | undefined) => {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const formatDate = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
