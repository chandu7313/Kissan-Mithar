import React, { useEffect } from 'react';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import { SiteFooter } from '../../components/public/SiteFooter';
import { useI18n } from '../../i18n';
import './PublicPages.css';

interface NotFoundPageProps {
  onNavigateHome: () => void;
  onAdminLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateService?: (slug: string) => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onNavigateHome,
  onAdminLogin,
  onNavigateSection,
  onNavigateService,
}) => {
  const { m } = useI18n();
  const t = m.notFound;

  useEffect(() => {
    document.title = `${t.title} | ${m.brand.name}`;
    // Tell crawlers this URL is not a real page.
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [t.title, m.brand.name]);

  return (
    <div className="km-page">
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />
      <main className="km-page-main km-not-found">
        <p className="km-not-found-code">404</p>
        <h1>{t.title}</h1>
        <p className="km-lede">{t.text}</p>
        <div className="km-not-found-actions">
          <button type="button" className="km-btn km-btn-primary" onClick={onNavigateHome}>{t.home}</button>
          <button type="button" className="km-btn" onClick={() => onNavigateSection?.('services')}>{t.services}</button>
          <button type="button" className="km-btn" onClick={() => onNavigateSection?.('contact')}>{t.contact}</button>
        </div>
      </main>
      <SiteFooter onNavigateSection={onNavigateSection} onNavigateHome={onNavigateHome} />
    </div>
  );
};

export default NotFoundPage;
