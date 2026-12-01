import React, { useEffect } from 'react';
import { Phone, Mail, MapPin, Clock, ShieldCheck, Handshake, ArrowRight } from 'lucide-react';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import { SiteFooter } from '../../components/public/SiteFooter';
import { COMPANY } from '../../config/company';
import { useI18n } from '../../i18n';
import './PublicPages.css';

interface ContactPageProps {
  onNavigateHome: () => void;
  onAdminLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateService?: (slug: string) => void;
}

export const ContactPage: React.FC<ContactPageProps> = ({
  onNavigateHome,
  onAdminLogin,
  onNavigateSection,
  onNavigateService,
}) => {
  const { m } = useI18n();
  const t = m.contact;
  const G = COMPANY.grievanceOfficer;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = `${t.title} | ${m.brand.name}`;
  }, [t.title, m.brand.name]);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigateSection?.(id);
  };

  return (
    <div className="km-page">
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />

      <main className="km-page-main">
        <p className="km-kicker">{t.kicker}</p>
        <h1>{t.title}</h1>
        <p className="km-lede">{t.lede}</p>

        <div className="km-contact-grid">
          <a className="km-contact-card km-contact-primary" href={`tel:${COMPANY.helplineTel}`}>
            <Phone size={22} aria-hidden="true" />
            <span className="km-contact-label">{t.helpline}</span>
            <strong>{COMPANY.helplineDisplay}</strong>
            <span className="km-contact-note">{t.helplineNote}</span>
          </a>

          <a className="km-contact-card" href={`mailto:${COMPANY.supportEmail}`}>
            <Mail size={22} aria-hidden="true" />
            <span className="km-contact-label">{t.email}</span>
            <strong>{COMPANY.supportEmail}</strong>
            <span className="km-contact-note">{t.emailNote}</span>
          </a>

          <div className="km-contact-card">
            <Clock size={22} aria-hidden="true" />
            <span className="km-contact-label">{t.hours}</span>
            <strong>{t.hoursValue}</strong>
            <span className="km-contact-note">{t.hoursNote}</span>
          </div>

          <div className="km-contact-card">
            <MapPin size={22} aria-hidden="true" />
            <span className="km-contact-label">{t.office}</span>
            <strong>{COMPANY.legalName}</strong>
            <span className="km-contact-note">{COMPANY.registeredOffice}</span>
          </div>
        </div>

        <div className="km-contact-two">
          <section className="km-panel">
            <ShieldCheck size={22} aria-hidden="true" />
            <h2>{t.grievanceTitle}</h2>
            <p>{t.grievanceText}</p>
            <dl>
              <div><dt>{t.grievanceName}</dt><dd>{G.name}</dd></div>
              <div><dt>{t.email}</dt><dd><a href={`mailto:${G.email}`}>{G.email}</a></dd></div>
              <div><dt>{t.phone}</dt><dd><a href={`tel:${COMPANY.helplineTel}`}>{G.phoneDisplay}</a></dd></div>
            </dl>
            <p className="km-contact-small">{t.grievanceTimeline}</p>
          </section>

          <section className="km-panel">
            <Handshake size={22} aria-hidden="true" />
            <h2>{t.partnerTitle}</h2>
            <p>{t.partnerText}</p>
            <a href="/partnerships" className="km-link" onClick={go('partnerships')}>
              {t.partnerCta} <ArrowRight size={16} aria-hidden="true" />
            </a>
            <h2 className="km-panel-sub">{t.bazaarTitle}</h2>
            <p>{t.bazaarText}</p>
            <a href="/agri-bazaar" className="km-link" onClick={go('agri-bazaar')}>
              {t.bazaarCta} <ArrowRight size={16} aria-hidden="true" />
            </a>
          </section>
        </div>
      </main>

      <SiteFooter onNavigateSection={onNavigateSection} onNavigateHome={onNavigateHome} />
    </div>
  );
};

export default ContactPage;
