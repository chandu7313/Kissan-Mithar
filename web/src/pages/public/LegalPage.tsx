import React, { useEffect } from 'react';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import { SiteFooter } from '../../components/public/SiteFooter';
import { PRIVACY_POLICY, TERMS_OF_USE } from '../../data/legalContent';
import { COMPANY } from '../../config/company';
import { useI18n, fmt } from '../../i18n';
import './PublicPages.css';

interface LegalPageProps {
  kind: 'privacy' | 'terms';
  onNavigateHome: () => void;
  onAdminLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateService?: (slug: string) => void;
}

const formatDate = (iso: string, lang: string) => {
  const d = new Date(`${iso}T00:00:00`);
  const locale = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
};

export const LegalPage: React.FC<LegalPageProps> = ({
  kind,
  onNavigateHome,
  onAdminLogin,
  onNavigateSection,
  onNavigateService,
}) => {
  const { m, lang } = useI18n();
  const t = m.legal;
  const doc = kind === 'privacy' ? PRIVACY_POLICY : TERMS_OF_USE;
  const title = kind === 'privacy' ? t.privacyTitle : t.termsTitle;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [kind]);

  useEffect(() => {
    document.title = `${title} | ${m.brand.name}`;
  }, [title, m.brand.name]);

  return (
    <div className="km-page">
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />

      <main className="km-page-main km-legal">
        <p className="km-kicker">{t.kicker}</p>
        <h1>{title}</h1>
        <p className="km-legal-updated">{fmt(t.lastUpdated, { date: formatDate(COMPANY.legalLastUpdated, lang) })}</p>

        {lang !== 'en' && <p className="km-legal-note">{t.englishOnlyNote}</p>}

        <article lang="en" className="km-legal-body">
          <p className="km-legal-intro">{doc.intro}</p>
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {section.paragraphs?.map((p) => <p key={p}>{p}</p>)}
              {section.bullets && (
                <ul>
                  {section.bullets.map((b) => <li key={b}>{b}</li>)}
                </ul>
              )}
              {section.after?.map((p) => <p key={p}>{p}</p>)}
            </section>
          ))}
        </article>

        <div className="km-legal-help">
          <strong>{t.questionsTitle}</strong>
          <p>
            {t.questionsText}{' '}
            <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a> · <a href={`tel:${COMPANY.helplineTel}`}>{COMPANY.helplineDisplay}</a>
          </p>
        </div>
      </main>

      <SiteFooter onNavigateSection={onNavigateSection} onNavigateHome={onNavigateHome} />
    </div>
  );
};

export default LegalPage;
