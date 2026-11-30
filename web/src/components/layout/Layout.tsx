import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, Megaphone, Sprout, Tractor, UserCheck, UserPlus } from 'lucide-react';
import { Sidebar } from './Sidebar.js';
import { Header } from './Header.js';
import { ProfileModal } from '../profile/ProfileModal.js';
import { UserSession } from '../../types/index.js';
import { CommandPalette, PaletteAction } from '../ui/index.js';
import { NAV_ICONS } from './navConfig.js';

interface Props {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  session: UserSession;
  onSessionChange: (session: UserSession) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const COLLAPSE_KEY = 'km_sidebar_collapsed';

/** Quick actions offered by the command palette (filtered by permission + workspace access). */
const PALETTE_ACTIONS: PaletteAction[] = [
  { id: 'add-farmer', label: 'Register a farmer', hint: 'Farmers', icon: UserPlus, permission: 'farmers.create', tab: 'farmers', intent: { type: 'farmers:add' } },
  { id: 'add-machinery', label: 'Add machinery to the fleet', hint: 'Farm Machinery', icon: Tractor, permission: 'field_services.create', tab: 'machinery', intent: { type: 'machinery:add' } },
  { id: 'add-group', label: 'Register a labour group', hint: 'Farm Labour', icon: UserCheck, permission: 'field_services.create', tab: 'labour', intent: { type: 'labour-groups:add' } },
  { id: 'add-advisory', label: 'Publish a crop advisory', hint: 'Services Desk', icon: Sprout, permission: 'agriculture.create', tab: 'services', intent: { type: 'advisory:add' } },
  { id: 'broadcast', label: 'Send a farmer broadcast', hint: 'Marketing', icon: Megaphone, permission: 'marketing.publish', tab: 'notifications', intent: { type: 'broadcast:compose' } },
  { id: 'finance', label: 'Review payment reconciliations', hint: 'Finance', icon: Landmark, permission: 'finance.approve', tab: 'finance' },
];

export const Layout: React.FC<Props> = ({ activeTab, setActiveTab, session, onLogout, children }) => {
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage unavailable */
      }
      return !c;
    });

  // Global shortcuts: ⌘K / Ctrl+K and "/" open the command palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigate = useCallback(
    (tab: string) => {
      setActiveTab(tab);
      setMobileOpen(false);
    },
    [setActiveTab]
  );

  return (
    <div className="km-shell">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={navigate}
        session={session}
        onLogout={onLogout}
        onOpenPalette={() => setPaletteOpen(true)}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="km-content">
        <Header
          session={session}
          activeTab={activeTab}
          onOpenProfile={() => setIsProfileModalOpen(true)}
          onLogout={onLogout}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenMenu={() => setMobileOpen(true)}
          onNavigate={navigate}
        />
        <main className="km-main" id="main-content">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={navigate} icons={NAV_ICONS} actions={PALETTE_ACTIONS} />

      <ProfileModal session={session} isOpen={isProfileModalOpen} onClose={() => setIsProfileModalOpen(false)} onLogout={onLogout} />
    </div>
  );
};
