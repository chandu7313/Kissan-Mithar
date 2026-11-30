import React from 'react';
import { ChevronLeft, ChevronRight, LogOut, Search } from 'lucide-react';
import { UserSession } from '../../types/index.js';
import { CollaborationApi } from '../../api/collaboration.api.js';
import { PORTAL_NAVIGATION } from '../../rbac/catalog.js';
import { useAccess } from '../../context/AccessContext.js';
import { Avatar } from '../ui/index.js';
import { NAV_GROUPS, NAV_ICONS } from './navConfig.js';

interface Props {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  session?: UserSession;
  onLogout?: () => void;
  onOpenPalette: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<Props> = ({
  activeTab,
  setActiveTab,
  session,
  onLogout,
  onOpenPalette,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}) => {
  const { access, can } = useAccess();
  const [collabCount, setCollabCount] = React.useState<number | undefined>(undefined);
  const canAccessCollaborations = can('collaborations.view');

  React.useEffect(() => {
    if (!canAccessCollaborations) return;
    CollaborationApi.getStats()
      .then((s) => setCollabCount(s?.kpis?.newRequests || undefined))
      .catch(() => {});
  }, [canAccessCollaborations]);

  const allowed = new Set(access?.navigation ?? []);
  const labels = new Map(PORTAL_NAVIGATION.map((n) => [n.id, n.label]));
  const badges: Record<string, number | undefined> = { collaborations: collabCount };
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  const groups = NAV_GROUPS.map((g) => ({ ...g, ids: g.ids.filter((id) => allowed.has(id)) })).filter((g) => g.ids.length);

  return (
    <>
      {mobileOpen && <div className="km-scrim" onClick={onCloseMobile} aria-hidden />}
      <aside className={`km-sidebar${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-open' : ''}`} aria-label="Primary navigation">
        <button className="km-collapse" onClick={onToggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        <div className="km-sidebar__brand">
          <img src="/kissan_mithar_logo_v2.png" alt="Kissan Mithar" className="km-sidebar__logo" />
          <div className="km-sidebar__name-wrap" style={{ minWidth: 0 }}>
            <div className="km-sidebar__name">Kissan Mithar</div>
            <div className="km-sidebar__role" title={access?.roleName}>{access?.roleName || 'Staff Portal'}</div>
          </div>
        </div>

        <button className="km-sidebar__search" onClick={onOpenPalette} title="Search (⌘K)">
          <Search size={15} aria-hidden />
          <span>Search…</span>
          <span className="ui-kbd">{isMac ? '⌘K' : 'Ctrl K'}</span>
        </button>

        <nav className="km-nav">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="km-nav__section">{g.label}</div>
              {g.ids.map((id) => {
                const Icon = NAV_ICONS[id];
                const label = labels.get(id) || id;
                const badge = badges[id];
                return (
                  <button
                    key={id}
                    className="km-nav__item"
                    aria-current={activeTab === id ? 'page' : undefined}
                    title={collapsed ? label : undefined}
                    onClick={() => {
                      setActiveTab(id);
                      onCloseMobile();
                    }}
                  >
                    {Icon && <Icon size={18} aria-hidden />}
                    <span className="km-nav__label">{label}</span>
                    {badge ? <span className="km-nav__badge" aria-label={`${badge} new`}>{badge}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="km-sidebar__foot">
          <div className="km-user">
            <Avatar name={session?.name || access?.name} size={34} />
            <div className="km-user__meta">
              <div className="km-user__name">{session?.name || access?.name || 'Staff member'}</div>
              <div className="km-user__role">{access?.email || session?.email}</div>
            </div>
            {onLogout && (
              <button className="km-icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out">
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
