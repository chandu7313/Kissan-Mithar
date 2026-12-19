import React, { useState, useEffect } from 'react';
import { UserSession, OrchardRequest } from './types/index.js';
import { AuthStore } from './services/authStore.js';
import { AuthApi } from './api/auth.api.js';
import { Layout } from './components/layout/Layout.js';
import { LoginPage } from './pages/admin/LoginPage.js';
import { DashboardPage } from './pages/admin/DashboardPage.js';
import { RequestsListPage } from './pages/admin/RequestsListPage.js';
import { RequestDetailPage } from './pages/admin/RequestDetailPage.js';
import { ReportBuilderPage } from './pages/admin/ReportBuilderPage.js';
import { ConsultationsPage } from './pages/admin/ConsultationsPage.js';
import { ExpertsPage } from './pages/admin/ExpertsPage.js';
import { AgriBazaarAdminPage } from './pages/admin/AgriBazaarAdminPage.js';
import { AgriBazaarPage } from './pages/bazaar/AgriBazaarPage.js';
import { FarmersPage } from './pages/admin/FarmersPage.js';
import { FarmRecordsPage } from './pages/admin/FarmRecordsPage.js';
import { VoiceClipsPage } from './pages/admin/VoiceClipsPage.js';
import { ServicesPage } from './pages/admin/ServicesPage.js';
import { LabourAdminPage } from './pages/admin/LabourAdminPage.js';
import { MachineryAdminPage } from './pages/admin/MachineryAdminPage.js';
import { NotificationsPage } from './pages/admin/NotificationsPage.js';
import { ReportsPage } from './pages/admin/ReportsPage.js';
import { StaffPage } from './pages/admin/StaffPage.js';
import { SystemHealthPage } from './pages/admin/SystemHealthPage.js';
import { CollaborationAdminPage } from './pages/admin/CollaborationAdminPage.js';
import { SocketProvider } from './context/SocketContext.js';
import { LandingPage } from './pages/public/LandingPage.js';
import { ServiceDetailPage } from './pages/public/ServiceDetailPage.js';
import { PartnershipsPage } from './pages/public/PartnershipsPage.js';
import { AboutPage } from './pages/public/AboutPage.js';
import { LegalPage } from './pages/public/LegalPage.js';
import { ContactPage } from './pages/public/ContactPage.js';
import { DeleteAccountPage } from './pages/public/DeleteAccountPage.js';
import { NotFoundPage } from './pages/public/NotFoundPage.js';
import { AccessProvider, useAccess } from './context/AccessContext.js';
import { AccessDenied, AccessLoading, PaneErrorBoundary } from './components/rbac/Can.js';
import { canOpenTab } from './rbac/catalog.js';
import { emitIntent } from './components/ui/intents.js';
import { AccessControlPage } from './pages/admin/AccessControlPage.js';
import { FinancePage } from './pages/admin/FinancePage.js';
import { DistrictOperationsPage } from './pages/admin/DistrictOperationsPage.js';
import { DistrictsAdminPage } from './pages/admin/DistrictsAdminPage.js';
import { DataEnvironmentProvider, useDataEnvironment } from './context/DataEnvironmentContext.js';
import { useI18n } from './i18n/index.js';

/** Reads the workspace tab from /admin/<tab> so direct URLs are guarded too. */
const tabFromPath = (): string | null => {
  const m = window.location.pathname.match(/^\/admin\/([a-z0-9-]+)\/?$/);
  return m ? m[1] : null;
};

export const App: React.FC = () => {
  const [session, setSession] = useState<UserSession | null>(AuthStore.getSession());
  // null → use the landing tab resolved from the server-side access profile
  const [activeTab, setActiveTab] = useState<string | null>(tabFromPath());
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<OrchardRequest | null>(null);
  
  // Tracks if Report Builder is open and where it was opened from
  const [reportBuilderSource, setReportBuilderSource] = useState<'list' | 'detail' | null>(null);

  // Determine initial view based on URL
  const getInitialView = () => {
    const path = window.location.pathname;
    if (path.startsWith('/admin') || path.startsWith('/admin-login') || path === '/login') return 'app';
    if (path.startsWith('/agri-bazaar') || path === '/services/crop-connect') return 'agri-bazaar';
    if (path.startsWith('/partnerships') || path === '/partners') return 'partnerships';
    if (path === '/about' || path.startsWith('/about')) return 'about';
    if (path.startsWith('/services/')) return 'service-detail';
    if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
    if (path === '/terms' || path === '/terms-of-use') return 'terms';
    if (path === '/delete-account' || path === '/account-deletion') return 'delete-account';
    if (path === '/contact') return 'contact';
    // Landing page and the sections it scrolls to; anything else is a 404.
    if (['/', '/index.html', '/services', '/farmers', '/experts', '/home'].includes(path)) return 'landing';
    return 'not-found';
  };

  // App routing state (Landing vs Admin Dashboard vs Service Detail vs Agri Bazaar vs Partnerships vs About)
  type View =
    | 'landing' | 'app' | 'service-detail' | 'agri-bazaar' | 'partnerships' | 'about'
    | 'privacy' | 'terms' | 'delete-account' | 'contact' | 'not-found';
  const [view, setView] = useState<View>(getInitialView());
  const [serviceSlug, setServiceSlug] = useState<string>(
    window.location.pathname.startsWith('/services/') ? window.location.pathname.split('/services/')[1] : ''
  );

  // The chosen language applies to the public site only; the admin portal stays English.
  const { lang } = useI18n();
  useEffect(() => {
    document.documentElement.lang = view === 'app' ? 'en' : lang;
  }, [view, lang]);

  // Keep URL in sync with state
  useEffect(() => {
    if (view === 'landing') {
      const validLandingPaths = ['/', '/services', '/farmers', '/experts'];
      if (!validLandingPaths.includes(window.location.pathname)) {
        window.history.replaceState({}, '', '/');
      }
    } else if (view === 'about') {
      if (window.location.pathname !== '/about') {
        window.history.replaceState({}, '', '/about');
      }
    } else if (view === 'agri-bazaar') {
      if (!window.location.pathname.startsWith('/agri-bazaar') && window.location.pathname !== '/services/crop-connect') {
        window.history.replaceState({}, '', '/agri-bazaar');
      }
    } else if (view === 'partnerships') {
      if (window.location.pathname !== '/partnerships' && window.location.pathname !== '/partners') {
        window.history.replaceState({}, '', '/partnerships');
      }
    } else if (view === 'service-detail') {
      const expectedPath = `/services/${serviceSlug}`;
      if (window.location.pathname !== expectedPath) {
        window.history.replaceState({}, '', expectedPath);
      }
    } else if (view === 'app') {
      if (!session && window.location.pathname !== '/admin-login') {
        window.history.replaceState({}, '', '/admin-login');
      } else if (session) {
        const target = activeTab ? `/admin/${activeTab}` : '/admin';
        if (window.location.pathname !== target) window.history.replaceState({}, '', target);
      }
    }
  }, [view, session, serviceSlug, activeTab]);

  // Sync state with browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const newView = getInitialView();
      setView(newView);
      if (newView === 'app') setActiveTab(tabFromPath());
      if (newView === 'service-detail') {
        setServiceSlug(window.location.pathname.split('/services/')[1] || '');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToAdminLogin = () => {
    setView('app');
    window.history.pushState({}, '', '/admin-login');
  };

  const navigateToHome = () => {
    window.history.pushState({}, '', '/');
    setView('landing');
    window.scrollTo({ top: 0 });
  };

  const navigateToPartnerships = () => {
    setView('partnerships');
    window.history.pushState({}, '', '/partnerships');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToService = (slug: string) => {
    if (slug === 'crop-connect' || slug === 'agri-bazaar') {
      setView('agri-bazaar');
      window.history.pushState({}, '', '/agri-bazaar');
      return;
    }
    setServiceSlug(slug);
    setView('service-detail');
    window.history.pushState({}, '', `/services/${slug}`);
  };

  const navigateToAbout = () => {
    setView('about');
    window.history.pushState({}, '', '/about');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToSection = (sectionId: string) => {
    if (sectionId === 'privacy' || sectionId === 'terms' || sectionId === 'contact' || sectionId === 'delete-account') {
      setView(sectionId);
      window.history.pushState({}, '', `/${sectionId}`);
      window.scrollTo({ top: 0 });
      return;
    }
    if (sectionId === 'about') {
      navigateToAbout();
      return;
    }
    if (sectionId === 'agri-bazaar') {
      setView('agri-bazaar');
      window.history.pushState({}, '', '/agri-bazaar');
      return;
    }
    if (sectionId === 'partners' || sectionId === 'partnerships') {
      navigateToPartnerships();
      return;
    }
    setView('landing');
    const path = sectionId === 'home' ? '/' : `/${sectionId}`;
    window.history.pushState({}, '', path);
    
    setTimeout(() => {
      const el = document.getElementById(sectionId === 'home' ? 'home' : sectionId);
      if (el) {
        // Need a slight offset for sticky navbar if needed
        const y = el.getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top: y, behavior: 'smooth' });
      } else if (sectionId === 'home') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 100);
  };

  const handleLogout = () => {
    const currentSession = session;
    navigateToHome();
    AuthStore.clearSession();
    setSession(null);
    setActiveTab(null);
    setSelectedRequest(null);
    setReportBuilderSource(null);
    if (currentSession) {
      void AuthApi.logout(currentSession);
    }
  };

  /** Server says the session is no longer valid (expired, deactivated, deleted). */
  const handleAccessRevoked = (reason: string) => {
    AuthStore.clearSession();
    setSession(null);
    setActiveTab(null);
    setSelectedRequest(null);
    setReportBuilderSource(null);
    setLoginNotice(reason);
    setView('app');
    window.history.replaceState({}, '', '/admin-login');
  };

  if (view === 'about') {
    return (
      <AboutPage
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
        onNavigatePartnerships={navigateToPartnerships}
      />
    );
  }

  if (view === 'agri-bazaar') {
    return (
      <AgriBazaarPage
        session={session}
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateAdminDesk={() => {
          setActiveTab('agri-bazaar');
          setView('app');
        }}
      />
    );
  }

  if (view === 'partnerships') {
    return (
      <PartnershipsPage
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
      />
    );
  }

  if (view === 'service-detail') {
    return <ServiceDetailPage slug={serviceSlug} onNavigateHome={navigateToHome} onNavigateService={navigateToService} onAdminLogin={navigateToAdminLogin} onNavigateSection={navigateToSection} />;
  }

  if (view === 'privacy' || view === 'terms') {
    return (
      <LegalPage
        kind={view}
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
      />
    );
  }

  if (view === 'delete-account') {
    return (
      <DeleteAccountPage
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
      />
    );
  }

  if (view === 'contact') {
    return (
      <ContactPage
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
      />
    );
  }

  if (view === 'not-found') {
    return (
      <NotFoundPage
        onNavigateHome={navigateToHome}
        onAdminLogin={navigateToAdminLogin}
        onNavigateSection={navigateToSection}
        onNavigateService={navigateToService}
      />
    );
  }

  // Always show landing page if view === 'landing'
  if (view === 'landing') {
    return (
      <LandingPage
        onAdminLogin={navigateToAdminLogin}
        onNavigateService={navigateToService}
        onNavigateSection={navigateToSection}
        onNavigatePartnerships={navigateToPartnerships}
      />
    );
  }

  // If viewing app but not logged in (e.g. clicked Admin Login)
  if (!session) {
    return (
      <LoginPage 
        notice={loginNotice}
        onLoginSuccess={(s) => {
          setLoginNotice(null);
          setSession(s);
          // Landing tab is decided by the server-resolved access profile, not the client
          setActiveTab(null);
          setView('app');
          window.history.pushState({}, '', '/admin');
        }} 
        onBackToHome={navigateToHome}
      />
    );
  }

  const handleSelectRequest = (req: OrchardRequest) => {
    setSelectedRequest(req);
    setReportBuilderSource(null);
  };

  const handleOpenReportBuilderFromList = (req: OrchardRequest) => {
    setSelectedRequest(req);
    setReportBuilderSource('list');
  };

  const handleOpenReportBuilderFromDetail = (req: OrchardRequest) => {
    setSelectedRequest(req);
    setReportBuilderSource('detail');
  };

  const handleBackToRequests = () => {
    setSelectedRequest(null);
    setReportBuilderSource(null);
  };

  const handleReportBuilderBack = () => {
    if (reportBuilderSource === 'list') {
      // Go all the way back to the list
      setSelectedRequest(null);
      setReportBuilderSource(null);
    } else {
      // Just close builder, go back to detail page
      setReportBuilderSource(null);
    }
  };

  return (
    <AccessProvider sessionToken={session.token} onRevoked={handleAccessRevoked}>
      <DataEnvironmentProvider>
      <SocketProvider>
        <PortalWorkspace
          session={session}
          activeTab={activeTab}
          setActiveTab={(tab) => {
            setActiveTab(tab);
            setSelectedRequest(null);
            setReportBuilderSource(null);
          }}
          onSessionChange={(s) => setSession(s)}
          onLogout={handleLogout}
          selectedRequest={selectedRequest}
          reportBuilderSource={reportBuilderSource}
          onSelectRequest={handleSelectRequest}
          onOpenReportBuilderFromList={handleOpenReportBuilderFromList}
          onOpenReportBuilderFromDetail={handleOpenReportBuilderFromDetail}
          onBackToRequests={handleBackToRequests}
          onReportBuilderBack={handleReportBuilderBack}
        />
      </SocketProvider>
      </DataEnvironmentProvider>
    </AccessProvider>
  );
};

interface WorkspaceProps {
  session: UserSession;
  activeTab: string | null;
  setActiveTab: (tab: string) => void;
  onSessionChange: (s: UserSession) => void;
  onLogout: () => void;
  selectedRequest: OrchardRequest | null;
  reportBuilderSource: 'list' | 'detail' | null;
  onSelectRequest: (req: OrchardRequest) => void;
  onOpenReportBuilderFromList: (req: OrchardRequest) => void;
  onOpenReportBuilderFromDetail: (req: OrchardRequest) => void;
  onBackToRequests: () => void;
  onReportBuilderBack: () => void;
}

/**
 * Authenticated portal shell. Every workspace is guarded by the permissions
 * the API gateway resolved for this user. Workspaces the user may not open
 * are never mounted (so they never fetch data), and a manually typed URL for
 * a forbidden workspace renders Access Denied. Nothing renders until the
 * access profile has loaded.
 */
const PortalWorkspace: React.FC<WorkspaceProps> = (props) => {
  const { session, setActiveTab, selectedRequest, reportBuilderSource } = props;
  const { access, loading, error: accessError, refresh } = useAccess();
  // Switching PRODUCTION ↔ DEMO remounts every workspace so no record from the other environment stays on screen
  const { env } = useDataEnvironment();
  const [visited, setVisited] = useState<Set<string>>(new Set());

  const permissions = access?.permissions ?? [];
  const activeTab = props.activeTab ?? access?.defaultTab ?? null;
  const allowed = (tab: string) => canOpenTab(permissions, tab);

  useEffect(() => {
    if (activeTab && allowed(activeTab) && !visited.has(activeTab)) {
      setVisited((prev) => new Set(prev).add(activeTab));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, access]);

  // Reflect the server-resolved landing tab in the URL (/admin/<tab>)
  useEffect(() => {
    if (!props.activeTab && access?.defaultTab) setActiveTab(access.defaultTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access?.defaultTab]);

  const go = (tab: string) => {
    if (allowed(tab)) setActiveTab(tab);
  };

  const pane = (tab: string, node: React.ReactNode) =>
    allowed(tab) && visited.has(tab) ? (
      <div key={tab} style={{ display: activeTab === tab ? 'block' : 'none', height: '100%' }}>
        <PaneErrorBoundary>{node}</PaneErrorBoundary>
      </div>
    ) : null;

  const renderContent = () => {
    if (loading) return <AccessLoading />;
    if (!access) {
      // Fail closed: without a verified profile nothing protected is rendered
      return (
        <AccessDenied
          title="Unable to verify your access"
          message={accessError || 'The access service could not be reached. Please retry in a moment.'}
          onGoHome={() => void refresh()}
        />
      );
    }
    if (!activeTab) {
      return <AccessDenied title="No workspace assigned" message="Your account has no portal permissions yet. Ask the Founder / Super Admin to assign a role." />;
    }
    if (!allowed(activeTab)) {
      return (
        <AccessDenied
          onGoHome={access.defaultTab ? () => setActiveTab(access.defaultTab as string) : undefined}
        />
      );
    }

    return (
      <React.Fragment key={env}>
        {pane(
          'dashboard',
          <DashboardPage
            onNavigateToRequests={() => go('requests')}
            onNavigateToConsultations={() => go('consultations')}
            onNavigateToFarmers={() => go('farmers')}
            onNavigateToServices={() => go('services')}
            onNavigateToBazaar={() => go('agri-bazaar')}
            onNavigate={go}
          />
        )}
        {pane('farmers', <FarmersPage />)}
        {pane(
          'farm-records',
          <FarmRecordsPage
            onOpenFarmer={(id) => {
              go('farmers');
              emitIntent({ type: 'farmers:open', id, tab: 'records' });
            }}
          />
        )}
        {pane('services', <ServicesPage onNavigateToOrchards={() => go('requests')} />)}
        {pane('consultations', <ConsultationsPage />)}
        {pane('labour', <LabourAdminPage onNavigateToMachinery={() => go('machinery')} />)}
        {pane('machinery', <MachineryAdminPage onNavigateToLabour={() => go('labour')} />)}
        {pane(
          'requests',
          reportBuilderSource && selectedRequest ? (
            <ReportBuilderPage request={selectedRequest} onBack={props.onReportBuilderBack} />
          ) : selectedRequest ? (
            <RequestDetailPage
              request={selectedRequest}
              onBack={props.onBackToRequests}
              onOpenReportBuilder={props.onOpenReportBuilderFromDetail}
            />
          ) : (
            <RequestsListPage
              onSelectRequest={props.onSelectRequest}
              onOpenReportBuilder={props.onOpenReportBuilderFromList}
            />
          )
        )}
        {pane('notifications', <NotificationsPage />)}
        {pane('reports', <ReportsPage />)}
        {pane('experts', <ExpertsPage />)}
        {pane('staff', <StaffPage />)}
        {pane('voice-clips', <VoiceClipsPage />)}
        {pane('system', <SystemHealthPage />)}
        {pane('agri-bazaar', <AgriBazaarAdminPage />)}
        {pane('collaborations', <CollaborationAdminPage session={session} />)}
        {pane('finance', <FinancePage />)}
        {pane('access-control', <AccessControlPage />)}
        {pane('district-ops', <DistrictOperationsPage />)}
        {pane('districts', <DistrictsAdminPage />)}
      </React.Fragment>
    );
  };

  return (
    <Layout
      activeTab={activeTab ?? ''}
      setActiveTab={setActiveTab}
      session={session}
      onSessionChange={props.onSessionChange}
      onLogout={props.onLogout}
    >
      {renderContent()}
    </Layout>
  );
};

export default App;
