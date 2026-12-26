/**
 * @module web/src/i18n
 * Lightweight, lazy-loaded internationalization context supporting the 30 most spoken
 * world languages (with `en` and `pt-BR` bundled synchronously and automatic RTL direction).
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isRtlLocale, isSupportedLocale, WORLD_LANGUAGES, type Locale } from "../../../shared/languages";
import { en, type TranslationKey, type Translations } from "./en";
import { ptBR } from "./pt-BR";

export type { Locale };
export { isRtlLocale };
export const SUPPORTED_LOCALES = WORLD_LANGUAGES;

const STORAGE_KEY = "cinevault_locale";

const DICTIONARIES: Partial<Record<Locale, Translations>> = {
  en,
  "pt-BR": ptBR,
};

const LOCALE_LOADERS: Partial<Record<Locale, () => Promise<Translations>>> = {
  "zh-CN": () => import("./locales/zh-CN").then((m) => m.default),
  hi: () => import("./locales/hi").then((m) => m.default),
  es: () => import("./locales/es").then((m) => m.default),
  fr: () => import("./locales/fr").then((m) => m.default),
  ar: () => import("./locales/ar").then((m) => m.default),
  bn: () => import("./locales/bn").then((m) => m.default),
  ru: () => import("./locales/ru").then((m) => m.default),
  ur: () => import("./locales/ur").then((m) => m.default),
  id: () => import("./locales/id").then((m) => m.default),
  de: () => import("./locales/de").then((m) => m.default),
  ja: () => import("./locales/ja").then((m) => m.default),
  sw: () => import("./locales/sw").then((m) => m.default),
  mr: () => import("./locales/mr").then((m) => m.default),
  te: () => import("./locales/te").then((m) => m.default),
  tr: () => import("./locales/tr").then((m) => m.default),
  ta: () => import("./locales/ta").then((m) => m.default),
  vi: () => import("./locales/vi").then((m) => m.default),
  ko: () => import("./locales/ko").then((m) => m.default),
  fa: () => import("./locales/fa").then((m) => m.default),
  it: () => import("./locales/it").then((m) => m.default),
  th: () => import("./locales/th").then((m) => m.default),
  gu: () => import("./locales/gu").then((m) => m.default),
  pl: () => import("./locales/pl").then((m) => m.default),
  uk: () => import("./locales/uk").then((m) => m.default),
  ml: () => import("./locales/ml").then((m) => m.default),
  "zh-TW": () => import("./locales/zh-TW").then((m) => m.default),
  nl: () => import("./locales/nl").then((m) => m.default),
  tl: () => import("./locales/tl").then((m) => m.default),
};

/** Loads and caches a locale dictionary asynchronously (sync-fast for `en` and `pt-BR`). */
export async function loadLocale(locale: Locale): Promise<Translations> {
  const cached = DICTIONARIES[locale];
  if (cached) return cached;
  const loader = LOCALE_LOADERS[locale];
  if (!loader) return en;
  const loaded = await loader();
  DICTIONARIES[locale] = loaded;
  return loaded;
}

/** Detects initial locale from stored preference or browser language across all 30 supported locales. */
export function detectLocale(navigatorLang?: string | null, stored?: string | null): Locale {
  if (stored && isSupportedLocale(stored)) return stored;
  const raw = (navigatorLang ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!raw) return "en";

  // 1. Exact BCP 47 match
  const exact = WORLD_LANGUAGES.find((l) => l.code.toLowerCase() === raw);
  if (exact) return exact.code;

  // 2. Chinese script/region mapping
  if (raw.startsWith("zh")) {
    if (raw.includes("hant") || raw.includes("-tw") || raw.includes("-hk") || raw.includes("-mo")) {
      return "zh-TW";
    }
    return "zh-CN";
  }

  // 3. Base ISO 639-1 match (e.g. pt-PT -> pt-BR, es-MX -> es, fil -> tl)
  const base = raw.split("-")[0] ?? raw;
  if (base === "pt") return "pt-BR";
  if (base === "fil") return "tl";
  const baseMatch = WORLD_LANGUAGES.find((l) => l.code.toLowerCase().split("-")[0] === base);
  if (baseMatch) return baseMatch.code;

  return "en";
}

/** Pure translator with `{param}` interpolation and safe fallback to `en`. */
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

/** Provides active locale, lazy dictionary loading, RTL `dir` sync, setter, and `t()` helper. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectLocale(
      typeof navigator !== "undefined" ? navigator.language : null,
      readStoredLocale(),
    ),
  );
  const [dictVersion, setDictVersion] = useState(0);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
      document.documentElement.dir = isRtlLocale(locale) ? "rtl" : "ltr";
    }
    let cancelled = false;
    if (!DICTIONARIES[locale]) {
      void loadLocale(locale).then(() => {
        if (!cancelled) setDictVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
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
    // dictVersion ensures re-evaluation right after a lazy locale chunk finishes loading
    [locale, dictVersion],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Accesses `{ locale, setLocale, t }` from the nearest `I18nProvider`. */
export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { TranslationKey, Translations };
