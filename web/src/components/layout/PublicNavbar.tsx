import React, { useState, useEffect, useRef } from 'react';
import {
  Menu, X, Home, ShoppingBag, LayoutGrid, Bot,
  Download, Sprout, Users, Handshake, Phone,
  Globe, ShieldCheck, ChevronRight, Play, Info
} from 'lucide-react';
import { MobileBottomNav } from './MobileBottomNav';
import { LANGUAGES, useI18n, type Lang } from '../../i18n';
import '../../pages/public/LandingPage.css';

interface PublicNavbarProps {
  onAdminLogin?: () => void;
  transparent?: boolean;
  onNavigateSection?: (sectionId: string) => void;
  activeBottomTab?: 'home' | 'bazaar' | 'services' | 'ai' | 'app';
  onNavigateService?: (slug: string) => void;
}

export const PublicNavbar: React.FC<PublicNavbarProps> = ({
  onAdminLogin,
  transparent = false,
  onNavigateSection,
  activeBottomTab = 'home',
  onNavigateService
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [isAtTop, setIsAtTop] = useState(true);
  const { lang: activeLang, setLang: setActiveLang, m } = useI18n();
  const t = m.nav;
  const currentLang = LANGUAGES.find((l) => l.code === activeLang) ?? LANGUAGES[0];
  const lastScrollY = useRef(0);

  const downloadLink = "https://drive.google.com/uc?export=download&id=1LhJ4mMGZG01RkQp0EtcE-4f2xOJh6gKe";

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      setIsAtTop(currentScrollY < 40);

      if (currentScrollY > 150) {
        if (currentScrollY > lastScrollY.current + 5) {
          // Scrolling down
          setIsVisible(false);
          setMobileMenuOpen(false);
        } else if (currentScrollY < lastScrollY.current - 5) {
          // Scrolling up
          setIsVisible(true);
        }
      } else {
        setIsVisible(true);
      }
      lastScrollY.current = currentScrollY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Prevent background scrolling when mobile drawer is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const handleNavClick = (sectionId: string) => {
    setMobileMenuOpen(false);
    if (onNavigateSection) {
      onNavigateSection(sectionId);
    } else {
      if (sectionId === 'home') window.location.href = '/';
      else if (sectionId === 'agri-bazaar') window.location.href = '/agri-bazaar';
      else window.location.href = `/#${sectionId}`;
    }
  };

  return (
    <>
      <header
        className={`landing-navbar ${transparent && isAtTop ? 'navbar-transparent' : 'navbar-solid'}`}
        style={{
          transform: isVisible ? 'translateY(0)' : 'translateY(-100%)',
          transition: 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.25s ease, box-shadow 0.25s ease'
        }}
      >
        <div className="navbar-content">
          {/* Logo / Brand */}
          <a
            href="/"
            className="logo-container"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('home');
            }}
          >
            <img src="/kissan_mithar_logo_v2.png" alt={m.brand.logoAlt} className="logo-image" />
            <div className="logo-text-wrapper">
              <span className="logo-name-top">KISSAN</span>
              <span className="logo-name-bottom">MITHAR</span>
              <span className="logo-slogan">{m.brand.slogan}</span>
            </div>
          </a>

          {/* Desktop Navigation Links */}
          <nav className="desktop-nav" aria-label="Desktop Navigation">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('home');
              }}
            >
              {t.home}
            </a>
            <a
              href="/agri-bazaar"
              className="nav-bazaar-link"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('agri-bazaar');
              }}
            >
              {t.agriBazaar}
            </a>
            <a
              href="/services"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('services');
              }}
            >
              {t.services}
            </a>
            <a
              href="/about"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('about');
              }}
            >
              {t.about}
            </a>


            <a
              href="/partners"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('partners');
              }}
            >
              {t.partners}
            </a>
            <a
              href="/contact"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('contact');
              }}
            >
              {t.contact}
            </a>
          </nav>

          {/* Desktop Actions */}
          <div className="navbar-actions">
            {/* Language select dropdown */}
            <div className="navbar-lang-dropdown">
              <Globe size={14} className="navbar-lang-icon" />
              <select
                value={activeLang}
                onChange={(e) => setActiveLang(e.target.value as Lang)}
                className="navbar-lang-select"
                aria-label={t.selectLanguage}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.code === 'en' ? l.short : l.label}</option>
                ))}
              </select>
            </div>

            <a
              href={downloadLink}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary get-app-btn"
            >
              <Download size={16} />
              <span>{t.downloadApp}</span>
            </a>

            {onAdminLogin && (
              <button
                type="button"
                className="btn-secondary admin-login-btn"
                onClick={onAdminLogin}
              >
                {t.adminLogin}
              </button>
            )}
          </div>

          {/* Mobile Right Bar: Language Pill + Menu Toggle */}
          <div className="mobile-header-actions">
            <button
              type="button"
              className="mobile-lang-chip"
              onClick={() => {
                const i = LANGUAGES.findIndex((l) => l.code === activeLang);
                setActiveLang(LANGUAGES[(i + 1) % LANGUAGES.length].code);
              }}
              title={t.selectLanguage}
              aria-label={t.selectLanguage}
            >
              <Globe size={14} />
              <span>{currentLang.code === 'en' ? currentLang.short : currentLang.label}</span>
            </button>

            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={t.toggleMenu}
            >
              {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {/* Mobile App Drawer & Backdrop */}
        {mobileMenuOpen && (
          <div className="mobile-drawer-overlay" onClick={() => setMobileMenuOpen(false)}>
            <div className="mobile-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="drawer-header">
                <div className="drawer-brand">
                  <img src="/kissan_mithar_logo_v2.png" alt="" className="drawer-logo" />
                  <div>
                    <h3 className="drawer-title">KISSAN MITHAR</h3>
                    <span className="drawer-subtitle">{m.brand.tagline}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="drawer-close-btn"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={t.closeMenu}
                >
                  <X size={20} />
                </button>
              </div>

              {/* Language Selector Inside Drawer */}
              <div className="drawer-lang-selector">
                <span className="drawer-section-label">{t.languageLabel}</span>
                <div className="drawer-lang-row">
                  {LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      lang={l.code}
                      className={`drawer-lang-btn ${activeLang === l.code ? 'active' : ''}`}
                      onClick={() => setActiveLang(l.code)}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Drawer Links */}
              <div className="drawer-nav-list">
                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('home')}
                >
                  <Home size={18} className="drawer-item-icon" />
                  <span>{t.home}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item highlight-item"
                  onClick={() => handleNavClick('agri-bazaar')}
                >
                  <ShoppingBag size={18} className="drawer-item-icon" />
                  <div className="drawer-nav-item-text">
                    <span>{t.agriBazaar}</span>
                    <span className="drawer-badge-hot">{t.marketplace}</span>
                  </div>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('services')}
                >
                  <LayoutGrid size={18} className="drawer-item-icon" />
                  <span>{t.allServices}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('about')}
                >
                  <Info size={18} className="drawer-item-icon" />
                  <span>{t.aboutKissanMithar}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('farmers')}
                >
                  <Sprout size={18} className="drawer-item-icon" />
                  <span>{t.forFarmers}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('experts')}
                >
                  <Users size={18} className="drawer-item-icon" />
                  <span>{t.experts}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>

                <button
                  type="button"
                  className="drawer-nav-item"
                  onClick={() => handleNavClick('contact')}
                >
                  <Phone size={18} className="drawer-item-icon" />
                  <span>{t.contactSupport}</span>
                  <ChevronRight size={16} className="drawer-arrow" />
                </button>
              </div>

              {/* Drawer Actions */}
              <div className="drawer-footer">
                <a
                  href={downloadLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary drawer-download-btn"
                >
                  <Play size={18} fill="white" />
                  <span>{t.downloadApk}</span>
                </a>

                {onAdminLogin && (
                  <button
                    type="button"
                    className="drawer-admin-btn"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onAdminLogin();
                    }}
                  >
                    <ShieldCheck size={16} />
                    <span>{t.adminDeskLogin}</span>
                  </button>
                )}

                <div className="drawer-support-note">
                  {t.needHelp} <strong>{m.brand.helplineDisplay}</strong>
                </div>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Persistent Native-App Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeBottomTab}
        onNavigateSection={onNavigateSection}
        onNavigateHome={() => {
          if (onNavigateSection) onNavigateSection('home');
          else window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onNavigateBazaar={() => {
          if (onNavigateSection) onNavigateSection('agri-bazaar');
          else window.location.href = '/agri-bazaar';
        }}
        onNavigateService={onNavigateService}
      />
    </>
  );
};

export default PublicNavbar;
