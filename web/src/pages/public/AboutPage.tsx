import React, { useEffect } from 'react';
import { PublicNavbar } from '../../components/layout/PublicNavbar.js';
import { AboutSection } from '../../components/public/AboutSection.js';
import './LandingPage.css';
import { useI18n, fmt } from '../../i18n';
import { COMPANY } from '../../config/company';

interface AboutPageProps {
  onNavigateHome: () => void;
  onAdminLogin: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateService?: (slug: string) => void;
  onNavigatePartnerships?: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  onNavigateHome,
  onAdminLogin,
  onNavigateSection,
  onNavigateService,
  onNavigatePartnerships,
}) => {
  const { m } = useI18n();
  const t = m.about;
  const f = m.landing;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = t.metaTitle;
  }, [t.metaTitle]);

  const downloadUrl = COMPANY.appDownloadUrl;

  return (
    <div className="landing-container" style={{ background: '#fbfdfc', minHeight: '100vh' }}>
      {/* Top Navbar */}
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />

      {/* Main About Content (Rendered with crisp, minimal border-radius) */}
      <main style={{ paddingTop: '5.5rem' }}>
        <AboutSection onNavigatePartnerships={onNavigatePartnerships} />
      </main>

      {/* Landing Footer */}
      <footer className="landing-footer" id="contact" style={{ marginTop: '3rem' }}>
        <div className="footer-content">
          <div className="footer-col brand-col">
            <div className="logo-container white">
              <img src="/kissan_mithar_logo_v2.png" alt={m.brand.logoAlt} className="logo-image" />
              <div className="logo-text-wrapper">
                <span className="logo-name-top">KISSAN</span>
                <span className="logo-name-bottom">MITHAR</span>
                <span className="logo-slogan">{m.brand.slogan}</span>
              </div>
            </div>
            <p>
              {f.footerDesc}
            </p>
            <div className="contact-details">
              <strong>{f.footerCompany}</strong><br />
              {t.footerFounder}<br />
              {t.footerHq}<br />
              {f.footerHelpline} <a href="tel:+919392699963">{m.brand.helplineDisplay}</a><br />
              {t.footerEmail} <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>
            </div>
          </div>

          <div className="footer-col">
            <h4>{f.footerServicesHeading}</h4>
            <a href="#services" onClick={(e) => { e.preventDefault(); onNavigateService && onNavigateService('crop-planning'); }}>{f.footerServiceLinks.orchard}</a>
            <a href="#services" onClick={(e) => { e.preventDefault(); onNavigateService && onNavigateService('fertilizer-guide'); }}>{f.footerServiceLinks.nutrition}</a>
            <a href="#services" onClick={(e) => { e.preventDefault(); onNavigateService && onNavigateService('disease-help'); }}>{f.footerServiceLinks.pest}</a>
            <a href="#services" onClick={(e) => { e.preventDefault(); onNavigateService && onNavigateService('expert-consultancy'); }}>{f.footerServiceLinks.scientist}</a>
            <a href="#services" onClick={(e) => { e.preventDefault(); onNavigateService && onNavigateService('weather'); }}>{f.footerServiceLinks.weather}</a>
            <a href="/agri-bazaar" onClick={(e) => { e.preventDefault(); onNavigateSection && onNavigateSection('agri-bazaar'); }}>{f.footerServiceLinks.bazaar}</a>
          </div>

          <div className="footer-col">
            <h4>{f.footerDialectsHeading}</h4>
            <span>• English</span>
            <span lang="te">• తెలుగు (Telugu)</span>
            <span lang="hi">• हिन्दी (Hindi)</span>
            <span lang="kn">• ಕನ್ನಡ (Kannada)</span>
          </div>

          <div className="footer-col">
            <h4>{f.footerLinksHeading}</h4>
            <a href="/" onClick={(e) => { e.preventDefault(); onNavigateHome(); }}>{t.footerHome}</a>
            <a href="/about" style={{ color: '#22c55e', fontWeight: 700 }}>{f.footerLinks.about}</a>
            <a href="/agri-bazaar" onClick={(e) => { e.preventDefault(); onNavigateSection && onNavigateSection('agri-bazaar'); }}>{f.footerLinks.bazaar}</a>
            <a
              href="/partnerships"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigatePartnerships) onNavigatePartnerships();
                else if (onNavigateSection) onNavigateSection('partnerships');
              }}
            >
              {f.footerLinks.partnerships}
            </a>
            <a href={downloadUrl} target="_blank" rel="noopener noreferrer">{f.footerLinks.download}</a>
            <button type="button" className="footer-admin-link" onClick={onAdminLogin}>
              {t.footerStaffPortal} →
            </button>
          </div>
        </div>

        <div className="footer-bottom">
          <p>{fmt(f.footerCopyright, { year: new Date().getFullYear() })}</p>
          <div className="footer-links">
            <a href="/privacy" onClick={(e) => { e.preventDefault(); onNavigateSection?.('privacy'); }}>{t.footerPrivacy}</a>
            <span>•</span>
            <a href="/terms" onClick={(e) => { e.preventDefault(); onNavigateSection?.('terms'); }}>{t.footerTerms}</a>
            <span>•</span>
            <a href="/contact" onClick={(e) => { e.preventDefault(); onNavigateSection?.('contact'); }}>{m.siteFooter.contact}</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
export default AboutPage;
