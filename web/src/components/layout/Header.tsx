import React, { useEffect, useState } from 'react';
import { Bell, ExternalLink, HardHat, KeyRound, Leaf, LogOut, Menu, PhoneCall, Search, Sprout, TreeDeciduous, User, Bug } from 'lucide-react';
import { UserSession } from '../../types/index.js';
import { AdminApi, SystemHealthData } from '../../api/admin.api.js';
import { AnalyticsApi, ExecutiveSummary } from '../../api/analytics.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { PORTAL_NAVIGATION } from '../../rbac/catalog.js';
import { Avatar, Dropdown, EmptyState, timeAgo, StatusBadge } from '../ui/index.js';
import { groupOf } from './navConfig.js';
import { useDataEnvironment } from '../../context/DataEnvironmentContext.js';

interface Props {
  session: UserSession;
  activeTab: string;
  onOpenProfile: () => void;
  onLogout: () => void;
  onOpenPalette: () => void;
  onOpenMenu: () => void;
  onNavigate: (tab: string) => void;
}

const SEEN_KEY = 'km_activity_seen_at';

const EVENT_META: Record<string, { icon: typeof Bell; color: string; soft: string; tab: string }> = {
  ORCHARD_PLAN: { icon: TreeDeciduous, color: '#15803d', soft: '#e3f6e8', tab: 'requests' },
  FERTILIZER_GUIDE: { icon: Leaf, color: '#0d9488', soft: '#e0f5f2', tab: 'services' },
  DISEASE_HELP: { icon: Bug, color: '#be123c', soft: '#fde8ec', tab: 'services' },
  LABOUR_REQUEST: { icon: HardHat, color: '#b45309', soft: '#fff3d6', tab: 'labour' },
  CONSULTATION: { icon: PhoneCall, color: '#7c3aed', soft: '#f1eafe', tab: 'consultations' },
};

const readSeen = () => {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
};

export const Header: React.FC<Props> = ({ session, activeTab, onOpenProfile, onLogout, onOpenPalette, onOpenMenu, onNavigate }) => {
  const { access, can } = useAccess();
  const [health, setHealth] = useState<SystemHealthData | null>(null);
  const [events, setEvents] = useState<ExecutiveSummary['recentEvents']>([]);
  const [seenAt, setSeenAt] = useState<number>(readSeen);
  const canSeeHealth = can('system.health.view');
  const canSeeActivity = can('dashboard.view');
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  // Infrastructure telemetry (system.health.view only)
  useEffect(() => {
    if (!canSeeHealth) {
      setHealth(null);
      return;
    }
    let alive = true;
    const load = () => AdminApi.getSystemHealth().then((d) => alive && setHealth(d)).catch(() => {});
    load();
    const t = window.setInterval(() => !document.hidden && activeTab !== 'system' && load(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [canSeeHealth, activeTab]);

  // Real platform activity feed (service requests etc.)
  useEffect(() => {
    if (!canSeeActivity) return;
    let alive = true;
    const load = () =>
      AnalyticsApi.getExecutiveSummary('7d')
        .then((s) => alive && setEvents(s?.recentEvents ?? []))
        .catch(() => {});
    load();
    const t = window.setInterval(() => !document.hidden && load(), 90_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [canSeeActivity]);

  const unread = events.filter((e) => new Date(e.timestamp).getTime() > seenAt).length;
  const markSeen = () => {
    const now = Date.now();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* storage unavailable */
    }
  };

  const title = PORTAL_NAVIGATION.find((n) => n.id === activeTab)?.label || 'Workspace';
  const healthy = health?.status === 'operational';

  return (
    <header className="km-header">
      <button className="km-hbtn km-menu-btn" onClick={onOpenMenu} aria-label="Open navigation">
        <Menu size={18} />
      </button>

      <div className="km-header__title">
        <div className="km-header__crumb">{groupOf(activeTab)}</div>
        <div className="km-header__h">{title}</div>
      </div>

      <div className="km-header__spacer" />

      <EnvironmentSwitch />

      <button className="km-search-trigger" onClick={onOpenPalette} aria-label="Open search">
        <Search size={16} aria-hidden />
        <span>{can('farmers.view') ? 'Search farmers, actions…' : 'Search workspaces…'}</span>
        <span className="ui-kbd">{isMac ? '⌘K' : 'Ctrl K'}</span>
      </button>

      {health && (
        <button
          className="km-status-pill"
          onClick={() => onNavigate('system')}
          style={{ background: healthy ? '#e3f6e8' : '#fff3d6', color: healthy ? '#166534' : '#92400e', border: 'none', cursor: 'pointer' }}
          title={`Database ${health.database.status} · ${health.database.latencyMs} ms`}
        >
          <i />
          {healthy ? `All systems · ${health.database.latencyMs} ms` : 'Degraded'}
        </button>
      )}

      {canSeeActivity && (
        <Dropdown
          width={360}
          trigger={(p) => (
            <button
              className="km-hbtn"
              {...p}
              onClick={() => {
                p.onClick();
              }}
              aria-label={unread ? `${unread} new activity items` : 'Activity'}
            >
              <Bell size={17} />
              {unread > 0 && <span className="km-hbtn__dot">{unread > 9 ? '9+' : unread}</span>}
            </button>
          )}
        >
          {(close) => (
            <div>
              <div className="ui-row ui-row--between" style={{ padding: '0.5rem 0.6rem 0.4rem' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ui-text)' }}>Platform activity</strong>
                {unread > 0 && (
                  <button className="ui-link" style={{ fontSize: '0.76rem' }} onClick={markSeen}>
                    Mark all as read
                  </button>
                )}
              </div>
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
                {events.length === 0 ? (
                  <EmptyState icon={Sprout} title="All quiet" text="New farmer service requests from the last 7 days appear here." />
                ) : (
                  events.slice(0, 12).map((e) => {
                    const meta = EVENT_META[e.service] || EVENT_META.ORCHARD_PLAN;
                    const Icon = meta.icon;
                    const isNew = new Date(e.timestamp).getTime() > seenAt;
                    const allowed = access?.navigation?.includes(meta.tab);
                    return (
                      <button
                        key={`${e.service}-${e.id}`}
                        className="ui-menu-item"
                        style={{ alignItems: 'flex-start', padding: '0.6rem', background: isNew ? '#f4fbf6' : undefined }}
                        disabled={!allowed}
                        onClick={() => {
                          onNavigate(meta.tab);
                          close();
                        }}
                      >
                        <span className="ui-timeline__dot" style={{ background: meta.soft, color: meta.color, width: 30, height: 30 }}>
                          <Icon size={14} />
                        </span>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span style={{ display: 'block', fontWeight: 650, color: 'var(--ui-text)', fontSize: '0.82rem' }}>
                            {e.serviceName} · {e.farmerName}
                          </span>
                          <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--ui-text-3)', marginTop: 2 }}>
                            {e.village} · {timeAgo(e.timestamp)}
                          </span>
                        </span>
                        <StatusBadge status={e.status} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </Dropdown>
      )}

      <Dropdown
        width={250}
        trigger={(p) => (
          <button className="km-profile-btn" {...p} aria-label="Account menu">
            <Avatar name={session.name} size={30} />
            <span className="km-profile-btn__meta" style={{ textAlign: 'left', lineHeight: 1.15 }}>
              <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--ui-text)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {session.name}
              </span>
              <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--ui-text-3)' }}>{access?.roleName}</span>
            </span>
          </button>
        )}
      >
        {(close) => (
          <>
            <div style={{ padding: '0.55rem 0.65rem 0.6rem' }}>
              <div style={{ fontWeight: 700, color: 'var(--ui-text)', fontSize: '0.86rem' }}>{session.name}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ui-text-3)' }}>{access?.email || session.email}</div>
            </div>
            <div className="ui-menu-sep" />
            <button
              className="ui-menu-item"
              role="menuitem"
              onClick={() => {
                onOpenProfile();
                close();
              }}
            >
              <User size={15} /> My profile
            </button>
            {access?.navigation?.includes('access-control') && (
              <button
                className="ui-menu-item"
                role="menuitem"
                onClick={() => {
                  onNavigate('access-control');
                  close();
                }}
              >
                <KeyRound size={15} /> Users, roles & access
              </button>
            )}
            <a className="ui-menu-item" role="menuitem" href="/" target="_blank" rel="noreferrer">
              <ExternalLink size={15} /> Open farmer website
            </a>
            <div className="ui-menu-sep" />
            <button className="ui-menu-item ui-menu-item--danger" role="menuitem" onClick={onLogout}>
              <LogOut size={15} /> Sign out
            </button>
          </>
        )}
      </Dropdown>
    </header>
  );
};

/** PRODUCTION ↔ DEMO data switch. The selection is sent with every API call; services never mix environments. */
const EnvironmentSwitch: React.FC = () => {
  const { env, setEnv } = useDataEnvironment();
  return (
    <div className={`km-env-switch${env === 'DEMO' ? ' is-demo' : ''}`} role="group" aria-label="Data environment">
      {(['PRODUCTION', 'DEMO'] as const).map((e) => (
        <button key={e} type="button" aria-pressed={env === e} className={env === e ? 'is-active' : ''} onClick={() => setEnv(e)} title={e === 'DEMO' ? 'Show synthetic demo records' : 'Show live production records'}>
          {e === 'DEMO' ? 'Demo data' : 'Production'}
        </button>
      ))}
    </div>
  );
};
