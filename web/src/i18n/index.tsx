/**
 * @module web/src/i18n
 * Lightweight, zero-dependency internationalization context supporting `en` (default) and `pt-BR`.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type TranslationKey, type Translations } from "./en";
import { ptBR } from "./pt-BR";

export type Locale = "en" | "pt-BR";

export const SUPPORTED_LOCALES: ReadonlyArray<{ code: Locale; label: string; short: string }> = [
  { code: "en", label: "English", short: "EN" },
  { code: "pt-BR", label: "Português (BR)", short: "PT-BR" },
];

const STORAGE_KEY = "cinevault_locale";

const DICTIONARIES: Record<Locale, Translations> = {
  en,
  "pt-BR": ptBR,
};

/** Detects initial locale from stored preference or browser language, defaulting to `"en"`. */
export function detectLocale(navigatorLang?: string | null, stored?: string | null): Locale {
  if (stored === "en" || stored === "pt-BR") return stored;
  const lang = (navigatorLang ?? "").toLowerCase();
  if (lang.startsWith("pt")) return "pt-BR";
  return "en";
}

/** Pure translator with `{param}` interpolation. */
export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[locale] ?? en;
  const template = dict[key] ?? en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const val = params[name];
    return val !== undefined ? String(val) : match;
  });
}

export type TranslateFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  setLocale: () => {},
  t: (key, params) => translate("en", key, params),
});

function readStoredLocale(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

/** Provides active locale, setter, and `t()` helper to the React tree. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectLocale(
      typeof navigator !== "undefined" ? navigator.language : null,
      readStoredLocale(),
    ),
  );

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, []);

  const t = useCallback<TranslateFn>(
    (key, params) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Accesses `{ locale, setLocale, t }` from the nearest `I18nProvider`. */
export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { TranslationKey, Translations };
