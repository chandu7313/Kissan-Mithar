import React from 'react';
import { COMPANY, isIncorporated } from '../../config/company';
import { useI18n, fmt } from '../../i18n';

interface SiteFooterProps {
  onNavigateSection?: (sectionId: string) => void;
  onNavigateHome?: () => void;
}

/** Compact footer for the Contact, Privacy, Terms and 404 pages. Shows the statutory
 *  company details (CIN and registered office once they are set in config/company.ts). */
export const SiteFooter: React.FC<SiteFooterProps> = ({ onNavigateSection, onNavigateHome }) => {
  const { m } = useI18n();
  const t = m.siteFooter;

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    if (id === 'home' && onNavigateHome) onNavigateHome();
    else if (onNavigateSection) onNavigateSection(id);
    else window.location.href = id === 'home' ? '/' : `/${id}`;
  };

  return (
    <footer className="km-site-footer">
      <div className="km-site-footer-inner">
        <div className="km-site-footer-brand">
          <img src="/kissan_mithar_logo_v2.png" alt="" width={36} height={36} />
          <div>
            <strong>{COMPANY.legalName}</strong>
            {isIncorporated() && <span>CIN: {COMPANY.cin}</span>}
            <span>{fmt(t.registeredOffice, { address: COMPANY.registeredOffice })}</span>
          </div>
        </div>

        <nav className="km-site-footer-links" aria-label={t.linksLabel}>
          <a href="/" onClick={go('home')}>{t.home}</a>
          <a href="/about" onClick={go('about')}>{t.about}</a>
          <a href="/contact" onClick={go('contact')}>{t.contact}</a>
          <a href="/privacy" onClick={go('privacy')}>{t.privacy}</a>
          <a href="/terms" onClick={go('terms')}>{t.terms}</a>
          <a href="/delete-account" onClick={go('delete-account')}>Delete Account</a>
        </nav>

        <div className="km-site-footer-contact">
          <a href={`tel:${COMPANY.helplineTel}`}>{COMPANY.helplineDisplay}</a>
          <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>
        </div>
      </div>
      <p className="km-site-footer-legal">
        {fmt(m.landing.footerCopyright, { year: new Date().getFullYear() })}
      </p>
    </footer>
  );
};

export default SiteFooter;
