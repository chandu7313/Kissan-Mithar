import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CornerDownLeft, Search, User, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { FarmerApi, FarmerListItem } from '../../api/farmer.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { PORTAL_NAVIGATION } from '../../rbac/catalog.js';
import { emitIntent, PortalIntent } from './intents.js';

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  permission: string;
  tab: string;
  intent?: PortalIntent;
}

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

/**
 * ⌘K / Ctrl+K command palette: jump to any permitted workspace, run quick
 * actions, or search farmers (when the user holds farmers.view). Results are
 * filtered by the server-resolved permissions.
 */
export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string) => void;
  icons: Record<string, LucideIcon>;
  actions: PaletteAction[];
}> = ({ open, onClose, onNavigate, icons, actions }) => {
  const { access, can } = useAccess();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [farmers, setFarmers] = useState<FarmerListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      setFarmers([]);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // Debounced farmer search
  useEffect(() => {
    if (!open || !can('farmers.view') || q.trim().length < 2) {
      setFarmers([]);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      FarmerApi.listFarmers({ search: q.trim(), limit: 6 })
        .then((r) => setFarmers(r.data || []))
        .catch(() => setFarmers([]))
        .finally(() => setSearching(false));
    }, 220);
    return () => window.clearTimeout(t);
  }, [q, open, can]);

  const items = useMemo<Item[]>(() => {
    const allowed = new Set(access?.navigation ?? []);
    const needle = q.trim().toLowerCase();
    const match = (s: string) => !needle || s.toLowerCase().includes(needle);
    const go = (tab: string, intent?: PortalIntent) => () => {
      onNavigate(tab);
      if (intent) window.setTimeout(() => emitIntent(intent), 30);
      onClose();
    };
    const nav: Item[] = PORTAL_NAVIGATION.filter((n) => allowed.has(n.id) && match(n.label)).map((n) => ({
      id: `nav-${n.id}`,
      group: 'Go to',
      label: n.label,
      hint: n.section,
      icon: icons[n.id] || ArrowRight,
      run: go(n.id),
    }));
    const acts: Item[] = actions
      .filter((a) => can(a.permission) && allowed.has(a.tab) && match(`${a.label} ${a.hint ?? ''}`))
      .map((a) => ({ id: `act-${a.id}`, group: 'Quick actions', label: a.label, hint: a.hint, icon: a.icon || Zap, run: go(a.tab, a.intent) }));
    const people: Item[] = farmers.map((f) => ({
      id: `farmer-${f.id}`,
      group: 'Farmers',
      label: f.name,
      hint: [f.village, f.district, f.primaryCrop].filter(Boolean).join(' · '),
      icon: User,
      run: go('farmers', { type: 'farmers:open', id: f.id }),
    }));
    return [...acts, ...nav, ...people];
  }, [q, access, actions, farmers, icons, can, onNavigate, onClose]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[active]?.run();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  let lastGroup = '';
  return createPortal(
    <div className="ui-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()} style={{ placeItems: 'start center' }}>
      <div className="ui-cmd" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}>
        <div className="ui-cmd__search">
          <Search size={18} color="var(--ui-text-3)" aria-hidden />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={can('farmers.view') ? 'Search farmers, workspaces or actions…' : 'Search workspaces or actions…'}
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="ui-cmd-list"
            aria-activedescendant={items[active] ? `cmd-${items[active].id}` : undefined}
          />
          <span className="ui-kbd">Esc</span>
        </div>
        <div className="ui-cmd__list" id="ui-cmd-list" role="listbox" ref={listRef}>
          {items.length === 0 && (
            <div className="ui-empty" style={{ padding: '2rem 1rem' }}>
              <div className="ui-empty__title">{searching ? 'Searching…' : 'No matches'}</div>
              <div className="ui-empty__text">Try a farmer name, village, phone or a workspace like “Finance”.</div>
            </div>
          )}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const Icon = it.icon;
            return (
              <React.Fragment key={it.id}>
                {header && <div className="ui-cmd__group">{header}</div>}
                <div
                  id={`cmd-${it.id}`}
                  className="ui-cmd__item"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={it.run}
                >
                  <span className="ui-cmd__item-icon">
                    <Icon size={16} aria-hidden />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.87rem' }}>{it.label}</div>
                    {it.hint && <div style={{ fontSize: '0.74rem', color: 'var(--ui-text-3)' }}>{it.hint}</div>}
                  </div>
                  {i === active && <CornerDownLeft size={14} color="var(--ui-text-3)" aria-hidden />}
                </div>
              </React.Fragment>
            );
          })}
          {searching && items.length > 0 && <div className="ui-cmd__group">Searching farmers…</div>}
        </div>
        <div className="ui-cmd__foot">
          <span className="ui-row" style={{ gap: 4 }}>
            <span className="ui-kbd">↑</span>
            <span className="ui-kbd">↓</span> navigate
          </span>
          <span className="ui-row" style={{ gap: 4 }}>
            <span className="ui-kbd">↵</span> open
          </span>
          <span className="ui-row" style={{ gap: 4, marginLeft: 'auto' }}>
            <span className="ui-kbd">⌘</span>
            <span className="ui-kbd">K</span> toggle
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};
