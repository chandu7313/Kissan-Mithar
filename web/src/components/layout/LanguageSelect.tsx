import React from 'react';
import { Globe } from 'lucide-react';
import { LANGUAGES, useI18n, type Lang } from '../../i18n';
import './LanguageSelect.css';

/** Compact language picker for public pages that don't use PublicNavbar (e.g. Agri Bazaar). */
export const LanguageSelect: React.FC<{ className?: string }> = ({ className }) => {
  const { lang, setLang, m } = useI18n();
  return (
    <label className={`km-lang-select${className ? ` ${className}` : ''}`}>
      <Globe size={14} aria-hidden="true" />
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        aria-label={m.nav.selectLanguage}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.code === 'en' ? l.short : l.label}
          </option>
        ))}
      </select>
    </label>
  );
};

export default LanguageSelect;
