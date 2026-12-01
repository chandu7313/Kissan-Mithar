import React, { useEffect } from 'react';
import './LandingPage.css';
import {
  MapPin, ShieldCheck, Star, Play, ArrowRight,
  Users, Award, Tractor, Handshake, Sprout,
  Briefcase, Package, CloudSun, Bot, Leaf,
  ShoppingCart, Sparkles, CheckCircle2, Languages, BadgeCheck, Lock, Heart, Landmark
} from 'lucide-react';

import { ASSETS } from '../../assets';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import { PartnershipSection } from '../../components/public/PartnershipSection';
import { useI18n, fmt } from '../../i18n';
import { COMPANY } from '../../config/company';

const FACT_ICONS = [Heart, Leaf, Languages, BadgeCheck, Handshake, MapPin];
const COMMITMENT_ICONS = [Heart, Leaf, Languages];
const PROMISE_ICONS = [Languages, ShieldCheck, Lock];

interface LandingPageProps {
  onAdminLogin: () => void;
  onNavigateService?: (slug: string) => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigatePartnerships?: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onAdminLogin,
  onNavigateService,
  onNavigateSection,
  onNavigatePartnerships,
}) => {
  useEffect(() => {
    const path = window.location.pathname;
    let targetId = '';

    if (path === '/about') targetId = 'about';
    else if (path === '/services') targetId = 'services';
    else if (path === '/contact') targetId = 'contact';
    else if (path === '/farmers') targetId = 'farmers';
    else if (path === '/experts') targetId = 'experts';
    else if (path === '/partners') targetId = 'partners';

    if (targetId) {
      setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
      }, 300);
    }
  }, []);

  const downloadUrl = COMPANY.appDownloadUrl;
  const { m } = useI18n();
  const t = m.landing;

  const services = [
    {
      slug: 'crop-planning',
      image: ASSETS.SERVICES.ORCHARD_PLANNING,
      icon: <Leaf size={22} />,
      popular: true,
      span: 4
    },
    {
      slug: 'expert-consultancy',
      image: ASSETS.SERVICES.EXPERT_CONSULTANCY,
      icon: <Briefcase size={22} />,
      span: 4
    },
    {
      slug: 'fertilizer-guide',
      image: ASSETS.SERVICES.FERTILIZERS,
      icon: <Package size={22} />,
      span: 4
    },
    {
      slug: 'disease-help',
      image: ASSETS.SERVICES.DISEASE_HELP,
      icon: <ShieldCheck size={22} />,
      span: 3
    },
    {
      slug: 'weather',
      image: ASSETS.SERVICES.WEATHER,
      icon: <CloudSun size={22} />,
      span: 3
    },
    {
      slug: 'farm-labour',
      image: ASSETS.SERVICES.LABOUR,
      icon: <Users size={22} />,
      span: 3
    },
    {
      slug: 'farm-machinery',
      image: ASSETS.SERVICES.MACHINERY,
      icon: <Tractor size={22} />,
      span: 3
    },
    {
      slug: 'crop-connect',
      image: ASSETS.SERVICES.CROP_CONNECT,
      icon: <ShoppingCart size={22} />,
      span: 3
    },
    {
      slug: 'ai-farming-assistant',
      image: ASSETS.SERVICES.AI_ASSISTANT,
      icon: <Bot size={22} />,
      span: 3
    },
    {
      slug: 'govt-schemes',
      image: '/assets/services/photos/crop-planning-2-sm.webp',
      icon: <Landmark size={22} />,
      span: 3
    }
  ].map((svc) => {
    const card = t.serviceCards[svc.slug as keyof typeof t.serviceCards];
    return { ...svc, title: card.title, desc: card.desc, tags: card.tags.length ? card.tags : undefined };
  });

  return (
    <div className="landing-container">
      {/* App-like Top Bar + Mobile Bottom Tab Bar */}
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={true}
        onNavigateSection={onNavigateSection}
        activeBottomTab="home"
        onNavigateService={onNavigateService}
      />

      {/* Hero Section */}
      <section className="hero-section" id="home">
        <div className="hero-gradient-overlay" />

        <div className="hero-container">
          {/* Left Text Block */}
          <div className="hero-text-block">
            <div className="hero-app-badge">
              <Sparkles size={14} className="badge-sparkle-icon" />
              <span>{t.heroBadge}</span>
            </div>

            <h1 className="hero-main-title">
              {t.heroTitle1}<br />
              {t.heroTitle2}<br />
              <span className="hero-title-highlight">{t.heroTitleHighlight}</span>
            </h1>

            <p className="hero-main-desc">
              {t.heroDesc}
            </p>

            <div className="hero-cta-group">
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hero-btn-primary"
              >
                <Play size={18} fill="white" />
                <span>{t.downloadApp}</span>
              </a>
              <a
                href="#services"
                className="hero-btn-secondary"
                onClick={(e) => {
                  e.preventDefault();
                  const el = document.getElementById('services');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                <span>{t.exploreServices}</span>
                <ArrowRight size={18} />
              </a>
            </div>

            <div className="hero-trust-badge">
              <CheckCircle2 size={18} color="#166534" aria-hidden="true" />
              <span className="hero-trust-text">{t.trustText}</span>
            </div>
          </div>

          {/* Right AI Bot Card (Desktop Floating Mascot / Mobile In-App Search Widget) */}
          <div id="ai-assistant-widget" className="hero-ai-card">
            {/* The AI Bot Image */}
            <div className="hero-ai-bot-avatar">
              <img src="/assets/ai-bot.png" alt={t.aiImageAlt} className="ai-bot-animated" />
            </div>

            <div className="hero-ai-card-content">
              <div className="hero-ai-header">
                <div className="hero-ai-icon-pulse">
                  <Bot size={20} />
                </div>
                <div>
                  <h4 className="hero-ai-title">{t.aiTitle}</h4>
                  <span className="hero-ai-subtitle">{t.aiSubtitle}</span>
                </div>
              </div>

              <div
                className="hero-ai-search-bar"
                onClick={() => onNavigateService && onNavigateService('ai-farming-assistant')}
              >
                <p className="hero-ai-placeholder">
                  {t.aiPlaceholder}
                </p>
                <button
                  type="button"
                  className="hero-ai-submit"
                  aria-label={t.aiAsk}
                >
                  <ArrowRight size={18} />
                </button>
              </div>

              <div className="hero-ai-tags">
                <button
                  type="button"
                  className="hero-ai-tag-pill"
                  onClick={() => onNavigateService && onNavigateService('fertilizer-guide')}
                >
                  🌱 {t.aiTagFertilizer}
                </button>
                <button
                  type="button"
                  className="hero-ai-tag-pill"
                  onClick={() => onNavigateService && onNavigateService('disease-help')}
                >
                  🔍 {t.aiTagLeafSpot}
                </button>
                <button
                  type="button"
                  className="hero-ai-tag-pill"
                  onClick={() => onNavigateService && onNavigateService('weather')}
                >
                  🌦️ {t.aiTagRain}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Stats Bar */}
      <section className="stats-bar">
        <div className="stats-bar-inner">
          {t.facts.map((fact, i) => {
            const Icon = FACT_ICONS[i % FACT_ICONS.length];
            return (
              <div key={fact.label} className="stat-item">
                <div className="stat-icon"><Icon size={22} /></div>
                <div className="stat-text">
                  <div className="stat-number">{fact.value}</div>
                  <div className="stat-label">{fact.label}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Services Section */}
      <section id="services" className="bento-section-wrapper">
        <div className="bento-header-grid">
          <div className="bento-header-text">
            <div className="services-badge">
              <Leaf size={16} fill="#166534" /> {t.servicesBadge}
            </div>
            <h2 className="bento-header-title">{t.servicesTitle1}<br />{t.servicesTitle2}</h2>
            <p className="bento-header-desc">
              {t.servicesDesc}
            </p>
          </div>
        </div>

        <div className="bento-grid">
          {services.map((service, idx) => (
            <div
              key={idx}
              className={`bento-card bento-span-${service.span} ${service.slug ? 'cursor-pointer hover-lift' : ''}`}
              onClick={() => onNavigateService && service.slug && onNavigateService(service.slug)}
            >
              <div className="bento-image-wrapper">
                {service.popular && (
                  <div className="popular-badge"><Star size={12} fill="#166534" /> {t.popular}</div>
                )}
                <img src={service.image} alt={service.title} loading="lazy" />
              </div>
              <div className="bento-content">
                <div>
                  <div className="bento-top-row">
                    <div className="bento-icon-wrapper">
                      {service.icon}
                    </div>
                    <div className="bento-arrow">
                      <ArrowRight size={16} />
                    </div>
                  </div>
                  <h3 className="bento-title">{service.title}</h3>
                  <p className="bento-desc">{service.desc}</p>
                </div>
                {service.tags && (
                  <div className="bento-tags">
                    {service.tags.map((tag, tIdx) => (
                      <span key={tIdx} className="bento-tag">{tag}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Our Commitment Card */}
          <div className="commitment-card bento-span-3">
            <div className="commitment-content">
              <div className="commitment-badge"><Leaf size={12} fill="#166534" /> {t.commitmentBadge}</div>
              <h3 className="commitment-title">{t.commitmentTitle1}<br />{t.commitmentTitle2}</h3>
              <div className="commitment-stats">
                {t.commitmentFacts.map((fact, i) => {
                  const Icon = COMMITMENT_ICONS[i % COMMITMENT_ICONS.length];
                  return (
                    <div key={fact.label} className="commitment-stat">
                      <div className="commitment-stat-icon"><Icon size={24} /></div>
                      <div className="commitment-stat-text">
                        <strong>{fact.value}</strong>
                        <span>{fact.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="commitment-image">
              <Sprout size={120} color="#166534" strokeWidth={1} style={{ opacity: 0.12 }} />
            </div>
          </div>
        </div>
      </section>

      {/* Seed to Sale Journey Section */}
      <section id="about" className="journey-section">
        <div className="section-header">
          <div className="section-badge"><Sprout size={14} /> {t.journeyBadge}</div>
          <h2 className="section-title">{t.journeyTitle}</h2>
          <p className="section-subtitle">
            {t.journeySubtitle}
          </p>
        </div>

        <div className="journey-image-wrapper">
          <img
            src={ASSETS.WORKFLOW_IMAGE}
            alt={t.journeyImageAlt}
            className="journey-workflow-img"
            loading="lazy"
          />
        </div>
      </section>

      {/* How it Works Section */}
      <section id="experts" className="how-it-works-section">
        {/* Soft Decorative Botanical Leaf Accents in corners */}
        <div className="how-it-works-leaf-decor leaf-top-left" aria-hidden="true">
          <svg viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M-20 20C20 40 45 85 50 140C72 75 130 50 175 42C130 26 85 5 42 -10C30 10 2 15 -20 20Z" fill="#a3d6b0" fillOpacity="0.45" />
            <path d="M12 65C38 80 60 112 65 155C86 102 135 80 168 74C130 58 98 42 60 30C50 44 28 54 12 65Z" fill="#78bf8b" fillOpacity="0.32" />
          </svg>
        </div>
        <div className="how-it-works-leaf-decor leaf-top-right" aria-hidden="true">
          <svg viewBox="0 0 180 180" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M200 20C160 40 135 85 130 140C108 75 50 50 5 42C50 26 95 5 138 -10C150 10 178 15 200 20Z" fill="#a3d6b0" fillOpacity="0.45" />
            <path d="M168 65C142 80 120 112 115 155C94 102 45 80 12 74C50 58 82 42 120 30C130 44 152 54 168 65Z" fill="#78bf8b" fillOpacity="0.32" />
          </svg>
        </div>
        <div className="how-it-works-leaf-decor leaf-bottom-left" aria-hidden="true">
          <svg viewBox="0 0 160 160" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M-15 145C30 120 52 75 56 18C78 82 138 110 182 115C138 132 94 154 50 170C40 148 8 142 -15 145Z" fill="#a3d6b0" fillOpacity="0.35" />
          </svg>
        </div>
        <div className="how-it-works-leaf-decor leaf-bottom-right" aria-hidden="true">
          <svg viewBox="0 0 160 160" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M175 145C130 120 108 75 104 18C82 82 22 110 -22 115C22 132 66 154 110 170C120 148 152 142 175 145Z" fill="#a3d6b0" fillOpacity="0.35" />
          </svg>
        </div>

        <div className="how-it-works-header">
          <div className="how-it-works-badge">
            <Tractor size={16} className="how-it-works-badge-icon" />
            <span>{t.howBadge}</span>
          </div>
          <h2 className="how-it-works-title">{t.howTitle}</h2>
          <p className="how-it-works-subtitle">
            {t.howSubtitle}
          </p>
        </div>

        <div className="how-it-works-cards">
          {/* Step 1 */}
          <div className="how-it-works-card">
            <div className="how-it-works-number">1</div>
            <div className="how-it-works-visual">
              <img
                src={ASSETS.STEPS.DOWNLOAD}
                alt={t.howSteps[0].title}
                className="step-illustration-img"
              />
            </div>
            <h3 className="how-it-works-card-title">{t.howSteps[0].title}</h3>
            <p className="how-it-works-card-desc">
              {t.howSteps[0].desc}
            </p>
          </div>

          {/* Step 2 */}
          <div className="how-it-works-card">
            <div className="how-it-works-number">2</div>
            <div className="how-it-works-visual">
              <img
                src={ASSETS.STEPS.FARM_SETUP}
                alt={t.howSteps[1].title}
                className="step-illustration-img"
              />
            </div>
            <h3 className="how-it-works-card-title">{t.howSteps[1].title}</h3>
            <p className="how-it-works-card-desc">
              {t.howSteps[1].desc}
            </p>
          </div>

          {/* Step 3 */}
          <div className="how-it-works-card">
            <div className="how-it-works-number">3</div>
            <div className="how-it-works-visual">
              <img
                src={ASSETS.STEPS.CHOOSE_SERVICE}
                alt={t.howSteps[2].title}
                className="step-illustration-img"
              />
            </div>
            <h3 className="how-it-works-card-title">{t.howSteps[2].title}</h3>
            <p className="how-it-works-card-desc">
              {t.howSteps[2].desc}
            </p>
          </div>

          {/* Step 4 */}
          <div className="how-it-works-card">
            <div className="how-it-works-number">4</div>
            <div className="how-it-works-visual">
              <img
                src={ASSETS.STEPS.GROW_EARN}
                alt={t.howSteps[3].title}
                className="step-illustration-img"
              />
            </div>
            <h3 className="how-it-works-card-title">{t.howSteps[3].title}</h3>
            <p className="how-it-works-card-desc">
              {t.howSteps[3].desc}
            </p>
          </div>
        </div>
      </section>

      {/* Mobile App Promotion Section */}
      <section id="farmers" className="app-promo-section">
        <div className="app-promo-inner">
          {/* Left Text Column */}
          <div className="app-promo-text-col">
            <div className="section-badge"><Sparkles size={14} /> {t.appBadge}</div>
            <h2 className="app-promo-headline">
              {t.appTitle1}<br />
              {t.appTitle2}
            </h2>
            <p className="app-promo-sub">
              {t.appSub}
            </p>

            <div className="app-features-grid">
              {t.appFeatures.map((feature) => (
                <div key={feature} className="app-feature-item">
                  <CheckCircle2 size={18} className="feat-check" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>

            <div className="app-download-actions">
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="app-play-button"
              >
                <img
                  src="https://upload.wikimedia.org/wikipedia/commons/7/78/Google_Play_Store_badge_EN.svg"
                  alt={t.playBadgeAlt}
                  className="play-badge-img"
                />
              </a>

              <div className="app-qr-card">
                <img
                  src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=https%3A%2F%2Fplay.google.com"
                  alt={t.qrAlt}
                  className="qr-code-img"
                />
                <div className="qr-text">
                  <strong>{t.scanQr}</strong>
                  <span>{t.directApk}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Phone Mockup Column */}
          <div className="app-promo-visual-col">
            <img
              src={ASSETS.MOBILE_APP}
              alt={t.appImageAlt}
              className="app-promo-phone-mockup"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section id="partners" className="stories-section">
        <div className="section-header left-align">
          <div className="header-row">
            <h2 className="section-title">{t.promiseTitle}</h2>
            <div className="verified-farmers-pill">
              <Heart size={16} />
              <span>{t.promiseBadge}</span>
            </div>
          </div>
          <p className="section-subtitle">{t.promiseSubtitle}</p>
        </div>

        <div className="stories-grid">
          {t.promises.map((promise, i) => {
            const Icon = PROMISE_ICONS[i % PROMISE_ICONS.length];
            return (
              <div key={promise.title} className="story-card">
                <div className="stat-icon" style={{ marginBottom: '0.75rem' }}><Icon size={22} /></div>
                <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.1rem' }}>{promise.title}</h3>
                <p className="story-quote" style={{ fontStyle: 'normal' }}>{promise.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Partnership Opportunities Section */}
      <PartnershipSection
        onNavigatePartnerships={
          onNavigatePartnerships ||
          (() => {
            window.location.href = '/partnerships';
          })
        }
      />

      {/* FAQ */}
      <section className="landing-faq" id="faq" aria-labelledby="landing-faq-title">
        <h2 id="landing-faq-title" className="section-title">{t.faqTitle}</h2>
        <div className="landing-faq-list">
          {t.faqs.map((item, i) => (
            <details key={item.q} open={i === 0}>
              <summary>{item.q}</summary>
              <p>{fmt(item.a, { helpline: COMPANY.helplineDisplay })}</p>
            </details>
          ))}
        </div>
        <p className="landing-faq-more">
          {t.faqMore}{' '}
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              if (onNavigateSection) onNavigateSection('privacy');
              else window.location.href = '/privacy';
            }}
          >
            {m.siteFooter.privacy}
          </a>
        </p>
      </section>

      {/* CTA Section */}
      <section className="cta-section">
        <div className="cta-container">
          <div className="cta-content">
            <h2>{t.ctaTitle}</h2>
            <p>{t.ctaDesc}</p>
          </div>
          <div className="cta-buttons">
            <a
              href={downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-light"
            >
              <Play size={18} fill="#166534" />
              <span>{t.downloadApp}</span>
            </a>
            <a
              href="#contact"
              className="btn-dark"
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById('contact');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              {t.ctaContact}
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="landing-footer" id="contact">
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
              {t.footerDesc}
            </p>
            <div className="contact-details">
              <strong>{t.footerCompany}</strong><br />
              {t.footerFounder}<br />
              {t.footerHq}<br />
              {t.footerHelpline} <a href="tel:+919392699963">{m.brand.helplineDisplay}</a>
            </div>
          </div>

          <div className="footer-col">
            <h4>{t.footerServicesHeading}</h4>
            <a href="#services" onClick={() => onNavigateService && onNavigateService('crop-planning')}>{t.footerServiceLinks.orchard}</a>
            <a href="#services" onClick={() => onNavigateService && onNavigateService('fertilizer-guide')}>{t.footerServiceLinks.nutrition}</a>
            <a href="#services" onClick={() => onNavigateService && onNavigateService('disease-help')}>{t.footerServiceLinks.pest}</a>
            <a href="#services" onClick={() => onNavigateService && onNavigateService('expert-consultancy')}>{t.footerServiceLinks.scientist}</a>
            <a href="#services" onClick={() => onNavigateService && onNavigateService('weather')}>{t.footerServiceLinks.weather}</a>
            <a href="/agri-bazaar">{t.footerServiceLinks.bazaar}</a>
          </div>

          <div className="footer-col">
            <h4>{t.footerDialectsHeading}</h4>
            <span>• English</span>
            <span lang="te">• తెలుగు (Telugu)</span>
            <span lang="hi">• हिन्दी (Hindi)</span>
            <span lang="kn">• ಕನ್ನಡ (Kannada)</span>
          </div>

          <div className="footer-col">
            <h4>{t.footerLinksHeading}</h4>
            <a
              href="/about"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigateSection) onNavigateSection('about');
                else window.location.href = '/about';
              }}
            >
              {t.footerLinks.about}
            </a>
            <a href="#experts">{t.footerLinks.agronomists}</a>
            <a href="/agri-bazaar">{t.footerLinks.bazaar}</a>
            <a
              href="/partnerships"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigatePartnerships) onNavigatePartnerships();
                else window.location.href = '/partnerships';
              }}
            >
              {t.footerLinks.partnerships}
            </a>
            <a href={downloadUrl} target="_blank" rel="noopener noreferrer">{t.footerLinks.download}</a>
            <button type="button" className="footer-admin-link" onClick={onAdminLogin}>
              {t.footerLinks.admin} &rarr;
            </button>
          </div>
        </div>

        <div className="footer-bottom">
          <p>{fmt(t.footerCopyright, { year: new Date().getFullYear() })}</p>
          <div className="footer-links">
            {(['privacy', 'terms', 'contact'] as const).map((id, i) => (
              <React.Fragment key={id}>
                {i > 0 && <span>•</span>}
                <a
                  href={`/${id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    if (onNavigateSection) onNavigateSection(id);
                    else window.location.href = `/${id}`;
                  }}
                >
                  {m.siteFooter[id]}
                </a>
              </React.Fragment>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
