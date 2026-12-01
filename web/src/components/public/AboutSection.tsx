import React from 'react';
import './AboutSection.css';
import {
  ArrowDown, ArrowRight, Eye, Target, TrendingUp, Sprout,
  Check, Mail, Phone, Building2, Calendar, FileText,
  Landmark, MapPin, Wheat, Users, Globe, Layers, Handshake,
  Lightbulb, ShieldCheck, Map
} from 'lucide-react';
import { ASSETS } from '../../assets';
import { useI18n } from '../../i18n';
import { COMPANY } from '../../config/company';

interface AboutSectionProps {
  onNavigatePartnerships?: () => void;
}

export const AboutSection: React.FC<AboutSectionProps> = ({ onNavigatePartnerships }) => {
  const t = useI18n().m.about;
  const handleScrollToStory = (e: React.MouseEvent) => {
    e.preventDefault();
    const el = document.getElementById('our-story');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handlePartnerClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onNavigatePartnerships) {
      onNavigatePartnerships();
    } else {
      const el = document.getElementById('partners');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  const handleOpenMap = () => {
    window.open('https://maps.google.com/?q=Telangana,India', '_blank', 'noopener,noreferrer');
  };

  return (
    <section id="about" className="about-section-wrapper">
      <div className="about-container">
        {/* ===================================================
            1. HERO BANNER
            =================================================== */}
        <div className="about-hero-card">
          <div className="about-hero-bg" />
          <div className="about-hero-overlay" />

          {/* Slogan in top right */}
          <div className="about-hero-slogan-decor">
            {t.sloganLines.map((line) => <div key={line}>{line}</div>)}
          </div>

          <div className="about-hero-content">
            <div className="about-hero-badge">
              <Sprout size={14} />
              <span>{t.heroBadge}</span>
            </div>

            <h1 className="about-hero-title">
              {t.heroTitle1}<br />
              {t.heroTitle2} <span className="about-hero-title-highlight">{t.heroTitleHighlight}</span>
            </h1>

            <p className="about-hero-desc">
              {t.heroDesc}
            </p>

            <div className="about-hero-ctas">
              <a href="#our-story" onClick={handleScrollToStory} className="about-btn-primary">
                <span>{t.ourStory}</span>
                <ArrowDown size={16} />
              </a>
              <a href="#partners" onClick={handlePartnerClick} className="about-btn-secondary">
                <span>{t.partnerWithUs}</span>
              </a>
            </div>

            <div className="about-hero-pillars">
              <div className="about-hero-pillar-item">
                <div className="about-pillar-icon green">
                  <Wheat size={17} />
                </div>
                <div className="about-pillar-label">
                  <strong>{t.heroPillars[0][0]}</strong>
                  <span>{t.heroPillars[0][1]}</span>
                </div>
              </div>

              <div className="about-hero-pillar-item">
                <div className="about-pillar-icon orange">
                  <TrendingUp size={17} />
                </div>
                <div className="about-pillar-label">
                  <strong>{t.heroPillars[1][0]}</strong>
                  <span>{t.heroPillars[1][1]}</span>
                </div>
              </div>

              <div className="about-hero-pillar-item">
                <div className="about-pillar-icon blue">
                  <Lightbulb size={17} />
                </div>
                <div className="about-pillar-label">
                  <strong>{t.heroPillars[2][0]}</strong>
                  <span>{t.heroPillars[2][1]}</span>
                </div>
              </div>

              <div className="about-hero-pillar-item">
                <div className="about-pillar-icon purple">
                  <Handshake size={17} />
                </div>
                <div className="about-pillar-label">
                  <strong>{t.heroPillars[3][0]}</strong>
                  <span>{t.heroPillars[3][1]}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================
            2. FOUR CORE PILLARS
            =================================================== */}
        <div className="about-core-pillars-grid">
          {/* Vision */}
          <div className="about-core-pillar-card">
            <div className="about-card-icon-circle vision">
              <Eye size={22} />
            </div>
            <h3>{t.visionTitle}</h3>
            <p>
              {t.visionText}
            </p>
          </div>

          {/* Mission */}
          <div className="about-core-pillar-card">
            <div className="about-card-icon-circle mission">
              <Target size={22} />
            </div>
            <h3>{t.missionTitle}</h3>
            <p>
              {t.missionText}
            </p>
          </div>

          {/* Purpose */}
          <div className="about-core-pillar-card">
            <div className="about-card-icon-circle purpose">
              <TrendingUp size={22} />
            </div>
            <h3>{t.purposeTitle}</h3>
            <p>
              {t.purposeText}
            </p>
          </div>

          {/* Values */}
          <div className="about-core-pillar-card">
            <div className="about-card-icon-circle values">
              <Sprout size={22} />
            </div>
            <h3>{t.valuesTitle}</h3>
            <ul className="about-values-list">
              {t.values.map((value) => (
                <li key={value}>
                  <span className="about-values-check"><Check size={11} strokeWidth={3} /></span>
                  <span>{value}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* ===================================================
            3. OUR STORY
            =================================================== */}
        <div id="our-story" className="about-story-grid">
          <div className="about-story-text">
            <div className="about-tag">
              <span>{t.storyTag}</span>
            </div>
            <h2 className="about-heading">{t.storyTitle}</h2>
            <p className="about-story-desc">
              {t.storyText}
            </p>
            <div>
              <a href="#about" className="about-btn-primary">
                <span>{t.readFullStory}</span>
                <ArrowRight size={16} />
              </a>
            </div>
          </div>

          <div className="about-story-quote-card">
            <div className="about-story-quote-bg" />
            <div className="about-story-quote-overlay" />
            <div className="about-story-quote-inner">
              <div className="about-quote-mark">“</div>
              <p className="about-quote-text">
                {t.storyQuote}
              </p>
            </div>
          </div>
        </div>

        {/* ===================================================
            4. LEADERSHIP & COMPANY SNAPSHOT
            =================================================== */}
        <div className="about-leadership-snapshot-grid">
          {/* Leadership */}
          <div>
            <div className="about-tag">
              <span>{t.leadershipTag}</span>
            </div>
            <h2 className="about-heading">{t.leadershipTitle}</h2>

            <div className="about-founder-composite-card">
              <div className="about-founder-profile-card">
                <img
                  src={ASSETS.ABOUT.FOUNDER}
                  alt={t.founderAlt}
                  className="about-founder-avatar-img"
                />
                <h3 className="about-founder-name">{t.founderName}</h3>
                <div className="about-founder-title">{t.founderRole}</div>
                <p className="about-founder-bio">
                  {t.founderBio}
                </p>
                <div className="about-founder-socials">
                  <a href={`mailto:${COMPANY.supportEmail}`} className="about-social-btn" aria-label={t.email}>
                    <Mail size={15} />
                  </a>
                  <a href={`tel:${COMPANY.helplineTel}`} className="about-social-btn" aria-label={COMPANY.helplineDisplay}>
                    <Phone size={15} />
                  </a>
                </div>
              </div>

              <div className="about-founder-quote-bubble">
                <div className="about-bubble-quote-mark">“</div>
                <p className="about-founder-quote-msg">
                  {t.founderQuote}
                </p>
                <div className="about-founder-signature">
                  <strong>— {t.founderName}</strong>
                  <span>{t.founderSignatureRole}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Company Snapshot */}
          <div>
            <div className="about-tag">
              <span>{t.snapshotTag}</span>
            </div>
            <h2 className="about-heading">{t.snapshotTitle}</h2>

            <div className="about-snapshot-card">
              <div className="about-snapshot-list">
                <div className="about-snapshot-row">
                  <Building2 size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.companyName}</span>
                  <span className="about-snapshot-value">{t.snapshot.companyNameValue}</span>
                </div>

                {COMPANY.incorporationDate && (
                  <div className="about-snapshot-row">
                    <Calendar size={16} className="about-snapshot-icon" />
                    <span className="about-snapshot-label">{t.snapshot.year}</span>
                    <span className="about-snapshot-value">{COMPANY.incorporationDate.slice(0, 4)}</span>
                  </div>
                )}

                {COMPANY.cin && (
                  <div className="about-snapshot-row">
                    <FileText size={16} className="about-snapshot-icon" />
                    <span className="about-snapshot-label">CIN</span>
                    <span className="about-snapshot-value">{COMPANY.cin}</span>
                  </div>
                )}

                <div className="about-snapshot-row">
                  <Landmark size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.type}</span>
                  <span className="about-snapshot-value">{t.snapshot.typeValue}</span>
                </div>

                <div className="about-snapshot-row">
                  <MapPin size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.address}</span>
                  <span className="about-snapshot-value">{t.snapshot.addressValue}</span>
                </div>

                <div className="about-snapshot-row">
                  <Wheat size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.industry}</span>
                  <span className="about-snapshot-value">{t.snapshot.industryValue}</span>
                </div>

                <div className="about-snapshot-row">
                  <Users size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.focus}</span>
                  <span className="about-snapshot-value">{t.snapshot.focusValue}</span>
                </div>

                <div className="about-snapshot-row">
                  <Globe size={16} className="about-snapshot-icon" />
                  <span className="about-snapshot-label">{t.snapshot.website}</span>
                  <span className="about-snapshot-value">
                    <a href="https://www.kissanmithar.com" target="_blank" rel="noopener noreferrer">
                      www.kissanmithar.com
                    </a>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================
            5. OUR IMPACT
            =================================================== */}
        <div className="about-impact-block">
          <div className="about-impact-bg-pattern" />

          <div className="about-impact-header">
            <div className="about-tag">
              <span>{t.impactTag}</span>
            </div>
            <h2 className="about-heading" style={{ marginBottom: 0 }}>
              {t.impactTitle}
            </h2>
          </div>

          <div className="about-impact-grid">
            <div className="about-impact-card">
              <div className="about-impact-top">
                <div className="about-impact-icon green">
                  <Users size={20} />
                </div>
                <div className="about-impact-num">{t.impact[0].value}</div>
              </div>
              <h4 className="about-impact-title">{t.impact[0].title}</h4>
              <p className="about-impact-sub">{t.impact[0].sub}</p>
            </div>

            <div className="about-impact-card">
              <div className="about-impact-top">
                <div className="about-impact-icon orange">
                  <Layers size={20} />
                </div>
                <div className="about-impact-num">{t.impact[1].value}</div>
              </div>
              <h4 className="about-impact-title">{t.impact[1].title}</h4>
              <p className="about-impact-sub">{t.impact[1].sub}</p>
            </div>

            <div className="about-impact-card">
              <div className="about-impact-top">
                <div className="about-impact-icon blue">
                  <MapPin size={20} />
                </div>
                <div className="about-impact-num">{t.impact[2].value}</div>
              </div>
              <h4 className="about-impact-title">{t.impact[2].title}</h4>
              <p className="about-impact-sub">{t.impact[2].sub}</p>
            </div>

            <div className="about-impact-card">
              <div className="about-impact-top">
                <div className="about-impact-icon purple">
                  <Handshake size={20} />
                </div>
                <div className="about-impact-num">{t.impact[3].value}</div>
              </div>
              <h4 className="about-impact-title">{t.impact[3].title}</h4>
              <p className="about-impact-sub">{t.impact[3].sub}</p>
            </div>
          </div>
        </div>

        {/* ===================================================
            6. OUR LOCATION
            =================================================== */}
        <div>
          <div className="about-tag">
            <span>{t.locationTag}</span>
          </div>
          <h2 className="about-heading">{t.locationTitle}</h2>

          <div className="about-location-card">
            {/* Left: Office Building Image */}
            <div className="about-office-image-box">
              <img
                src={ASSETS.ABOUT.OFFICE}
                alt={t.officeAlt}
                className="about-office-image"
              />
            </div>

            {/* Middle: Office Info & View on Map button */}
            <div className="about-office-details">
              <div className="about-office-pin-header">
                <MapPin size={20} />
                <strong>{t.ourOffice}</strong>
              </div>
              <h3 className="about-office-name">{t.officeName}</h3>
              <div className="about-office-city">{t.officeCity}</div>
              <p className="about-office-desc">
                {t.officeDesc}
              </p>
              <div>
                <button
                  type="button"
                  onClick={handleOpenMap}
                  className="about-btn-secondary"
                  style={{ padding: '0.55rem 1rem', fontSize: '0.85rem' }}
                >
                  <Map size={15} />
                  <span>{t.viewOnMap}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>

            {/* Right: Map Illustration */}
            <div className="about-map-box">
              <img
                src={ASSETS.ABOUT.MAP}
                alt={t.mapAlt}
                className="about-map-img"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
