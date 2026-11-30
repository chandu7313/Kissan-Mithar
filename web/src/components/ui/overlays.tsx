import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { Button } from './primitives.js';

// ---------------------------------------------------------------- focus trap helper
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function useDialogBehaviour(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') || node?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && node) {
        const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (!items.length) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

// ---------------------------------------------------------------- Modal
export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  footer?: React.ReactNode;
  children?: React.ReactNode;
  closeOnOverlay?: boolean;
}> = ({ open, onClose, title, description, size = 'md', footer, children, closeOnOverlay = true }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="ui-overlay" onMouseDown={(e) => closeOnOverlay && e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`ui-modal${size !== 'md' ? ` ui-modal--${size}` : ''}`} role="dialog" aria-modal="true" aria-labelledby="ui-modal-title">
        <div className="ui-modal__header">
          <div>
            <h2 className="ui-modal__title" id="ui-modal-title">{title}</h2>
            {description && <p className="ui-modal__desc">{description}</p>}
          </div>
          <Button variant="ghost" size="sm" iconOnly icon={X} onClick={onClose}>
            Close
          </Button>
        </div>
        {children && <div className="ui-modal__body">{children}</div>}
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
};

// ---------------------------------------------------------------- Drawer
export const SideDrawer: React.FC<{ open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; width?: number }> = ({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  width,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehaviour(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <>
      <div className="ui-drawer-overlay" onClick={onClose} />
      <aside ref={ref} className="ui-drawer" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} style={width ? { width: `min(${width}px, 100vw)` } : undefined}>
        <div className="ui-modal__header">
          <div style={{ minWidth: 0 }}>
            <h2 className="ui-modal__title">{title}</h2>
            {subtitle && <p className="ui-modal__desc">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="sm" iconOnly icon={X} onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="ui-modal__body" style={{ flex: 1 }}>{children}</div>
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </aside>
    </>,
    document.body
  );
};

// ---------------------------------------------------------------- Toasts
type ToastTone = 'success' | 'error' | 'info' | 'warning';
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  text?: string;
}
interface ToastApi {
  success: (title: string, text?: string) => void;
  error: (title: string, text?: string) => void;
  info: (title: string, text?: string) => void;
  warning: (title: string, text?: string) => void;
}

const ToastContext = createContext<ToastApi>({ success: () => {}, error: () => {}, info: () => {}, warning: () => {} });

const TOAST_META: Record<ToastTone, { icon: typeof Info; bg: string; fg: string }> = {
  success: { icon: CheckCircle2, bg: 'rgba(34,197,94,0.16)', fg: '#4ade80' },
  error: { icon: XCircle, bg: 'rgba(239,68,68,0.18)', fg: '#f87171' },
  info: { icon: Info, bg: 'rgba(59,130,246,0.18)', fg: '#93c5fd' },
  warning: { icon: AlertTriangle, bg: 'rgba(245,158,11,0.2)', fg: '#fbbf24' },
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (tone: ToastTone, title: string, text?: string) => {
      const id = ++seq.current;
      setItems((xs) => [...xs.slice(-3), { id, tone, title, text }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4500);
    },
    [dismiss]
  );
  const api = React.useMemo<ToastApi>(
    () => ({
      success: (t, x) => push('success', t, x),
      error: (t, x) => push('error', t, x),
      info: (t, x) => push('info', t, x),
      warning: (t, x) => push('warning', t, x),
    }),
    [push]
  );
  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="ui-toast-stack" role="region" aria-live="polite" aria-label="Notifications">
          {items.map((t) => {
            const meta = TOAST_META[t.tone];
            const Icon = meta.icon;
            return (
              <div key={t.id} className="ui-toast" role={t.tone === 'error' ? 'alert' : 'status'}>
                <span className="ui-toast__icon" style={{ background: meta.bg, color: meta.fg }}>
                  <Icon size={16} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="ui-toast__title">{t.title}</div>
                  {t.text && <div className="ui-toast__text">{t.text}</div>}
                </div>
                <button className="ui-toast__close" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

/** Gateway error envelope → human message. */
export const errorMessage = (err: any, fallback = 'Something went wrong. Please try again.'): string => {
  const data = err?.response?.data;
  const details = data?.error?.details;
  if (Array.isArray(details) && details.length && details[0]?.message) {
    return details.map((d: any) => d.message).join(' · ');
  }
  return data?.error?.message || data?.message || (err?.message && !/status code/i.test(err.message) ? err.message : null) || fallback;
};

// ---------------------------------------------------------------- Confirm dialog
interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}
type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn>(async () => false);

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback<ConfirmFn>((opts) => new Promise((resolve) => setState({ ...opts, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const danger = state?.tone !== 'primary';
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={Boolean(state)}
        onClose={() => close(false)}
        size="sm"
        title={state?.title}
        footer={
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              {state?.cancelLabel || 'Cancel'}
            </Button>
            <Button variant={danger ? 'danger' : 'primary'} onClick={() => close(true)} data-autofocus>
              {state?.confirmLabel || 'Confirm'}
            </Button>
          </>
        }
      >
        {state?.message && (
          <div className="ui-row" style={{ alignItems: 'flex-start', gap: '0.85rem' }}>
            <span className="ui-confirm__icon" style={{ background: danger ? 'var(--ui-danger-soft)' : 'var(--ui-brand-soft)', color: danger ? 'var(--ui-danger)' : 'var(--ui-brand)', margin: 0 }}>
              <AlertTriangle size={20} />
            </span>
            <div style={{ fontSize: '0.88rem', color: 'var(--ui-text-2)', lineHeight: 1.55 }}>{state.message}</div>
          </div>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
};

export const useConfirm = () => useContext(ConfirmContext);

// ---------------------------------------------------------------- Dropdown menu
export const Dropdown: React.FC<{
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => React.ReactNode;
  align?: 'left' | 'right';
  width?: number;
  children: (close: () => void) => React.ReactNode;
}> = ({ trigger, align = 'right', width = 240, children }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open && (
        <div className="ui-popover" role="menu" style={{ top: 'calc(100% + 8px)', [align]: 0, width }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};
