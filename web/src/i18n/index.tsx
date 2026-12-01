/**
 * Website language support (public pages only; the admin portal stays English).
 *
 * English messages are bundled. Telugu, Hindi and Kannada are loaded on demand the
 * first time someone picks them, then merged over English so any string that has
 * not been translated yet still shows (in English) instead of breaking the page.
 *
 * Components read strings from the typed `m` object:
 *   const { m, lang, setLang } = useI18n();
 *   <h1>{m.landing.heroTitle}</h1>
 * and fill placeholders with `fmt(m.x.y, { name })` for strings like "Hello {name}".
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { en, Messages } from './messages/en';

export type Lang = 'en' | 'te' | 'hi' | 'kn';

export const LANGUAGES: { code: Lang; label: string; short: string }[] = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'te', label: 'తెలుగు', short: 'తె' },
  { code: 'hi', label: 'हिन्दी', short: 'हि' },
  { code: 'kn', label: 'ಕನ್ನಡ', short: 'ಕ' },
];

export type DeepPartial<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly DeepPartial<U>[] | U[]
    : { [K in keyof T]?: DeepPartial<T[K]> };

export type PartialMessages = DeepPartial<Messages>;

const STORAGE_KEY = 'km.lang';

const loaders: Record<Exclude<Lang, 'en'>, () => Promise<{ default: PartialMessages }>> = {
  te: () => import('./messages/te'),
  hi: () => import('./messages/hi'),
  kn: () => import('./messages/kn'),
};

const isLang = (v: unknown): v is Lang => v === 'en' || v === 'te' || v === 'hi' || v === 'kn';

const readStoredLang = (): Lang => {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return isLang(v) ? v : 'en';
  } catch {
    return 'en';
  }
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep merge where `over` wins. Arrays are replaced as a whole (a translated list
 *  replaces the English list) unless the translated array is empty. */
export function mergeMessages<T>(base: T, over: unknown): T {
  if (over === undefined || over === null) return base;
  if (Array.isArray(base)) {
    return (Array.isArray(over) && over.length > 0 ? over : base) as T;
  }
  if (isPlainObject(base) && isPlainObject(over)) {
    const out: Record<string, unknown> = { ...base };
    for (const key of Object.keys(over)) {
      out[key] = key in base ? mergeMessages((base as Record<string, unknown>)[key], over[key]) : over[key];
    }
    return out as T;
  }
  return (typeof over === typeof base ? over : base) as T;
}

/** Replace {name} placeholders. */
export const fmt = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  m: Messages;
  /** True while a language bundle is still downloading. */
  loading: boolean;
}

const I18nContext = createContext<I18nValue>({
  lang: 'en',
  setLang: () => undefined,
  m: en,
  loading: false,
});

const cache: Partial<Record<Lang, Messages>> = { en };

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(readStoredLang);
  const [messages, setMessages] = useState<Messages>(() => cache[lang] ?? en);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const cached = cache[lang];
    if (cached) {
      setMessages(cached);
      return;
    }

    setLoading(true);
    loaders[lang as Exclude<Lang, 'en'>]()
      .then((mod) => {
        const merged = mergeMessages(en, mod.default);
        cache[lang] = merged;
        if (!cancelled) setMessages(merged);
      })
      .catch((err) => {
        console.error(`Could not load ${lang} translations`, err);
        if (!cancelled) setMessages(en);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* private mode: the choice just won't persist */
    }
  }, []);

  const value = useMemo(() => ({ lang, setLang, m: messages, loading }), [lang, setLang, messages, loading]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = () => useContext(I18nContext);
