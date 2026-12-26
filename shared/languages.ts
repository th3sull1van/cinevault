/**
 * @module shared/languages
 * Single source of truth for the 30 most spoken world languages (canonical BCP 47 codes),
 * shared across UI i18n, logo language selectors, TMDB metadata sync, and per-language titles.
 */

export interface WorldLanguage {
  code: string;
  tmdbCode: string;
  label: string;
  short: string;
  rtl?: boolean;
}

export const WORLD_LANGUAGES = [
  { code: "en", tmdbCode: "en-US", label: "English", short: "EN" },
  { code: "zh-CN", tmdbCode: "zh-CN", label: "中文 (简体)", short: "ZH" },
  { code: "hi", tmdbCode: "hi-IN", label: "हिन्दी", short: "HI" },
  { code: "es", tmdbCode: "es-ES", label: "Español", short: "ES" },
  { code: "fr", tmdbCode: "fr-FR", label: "Français", short: "FR" },
  { code: "ar", tmdbCode: "ar-SA", label: "العربية", short: "AR", rtl: true },
  { code: "bn", tmdbCode: "bn-BD", label: "বাংলা", short: "BN" },
  { code: "pt-BR", tmdbCode: "pt-BR", label: "Português (BR)", short: "PT-BR" },
  { code: "ru", tmdbCode: "ru-RU", label: "Русский", short: "RU" },
  { code: "ur", tmdbCode: "ur-PK", label: "اردو", short: "UR", rtl: true },
  { code: "id", tmdbCode: "id-ID", label: "Bahasa Indonesia", short: "ID" },
  { code: "de", tmdbCode: "de-DE", label: "Deutsch", short: "DE" },
  { code: "ja", tmdbCode: "ja-JP", label: "日本語", short: "JA" },
  { code: "sw", tmdbCode: "sw-KE", label: "Kiswahili", short: "SW" },
  { code: "mr", tmdbCode: "mr-IN", label: "मराठी", short: "MR" },
  { code: "te", tmdbCode: "te-IN", label: "తెలుగు", short: "TE" },
  { code: "tr", tmdbCode: "tr-TR", label: "Türkçe", short: "TR" },
  { code: "ta", tmdbCode: "ta-IN", label: "தமிழ்", short: "TA" },
  { code: "vi", tmdbCode: "vi-VN", label: "Tiếng Việt", short: "VI" },
  { code: "ko", tmdbCode: "ko-KR", label: "한국어", short: "KO" },
  { code: "fa", tmdbCode: "fa-IR", label: "فارسی", short: "FA", rtl: true },
  { code: "it", tmdbCode: "it-IT", label: "Italiano", short: "IT" },
  { code: "th", tmdbCode: "th-TH", label: "ไทย", short: "TH" },
  { code: "gu", tmdbCode: "gu-IN", label: "ગુજરાતી", short: "GU" },
  { code: "pl", tmdbCode: "pl-PL", label: "Polski", short: "PL" },
  { code: "uk", tmdbCode: "uk-UA", label: "Українська", short: "UK" },
  { code: "ml", tmdbCode: "ml-IN", label: "മലയാളം", short: "ML" },
  { code: "zh-TW", tmdbCode: "zh-TW", label: "繁體中文", short: "ZH-TW" },
  { code: "nl", tmdbCode: "nl-NL", label: "Nederlands", short: "NL" },
  { code: "tl", tmdbCode: "tl-PH", label: "Tagalog", short: "TL" },
] as const satisfies ReadonlyArray<WorldLanguage>;

export type Locale = (typeof WORLD_LANGUAGES)[number]["code"];

export const WORLD_LANGUAGE_CODES: readonly Locale[] = WORLD_LANGUAGES.map((l) => l.code);

const LANGUAGE_MAP = new Map<string, WorldLanguage>(
  WORLD_LANGUAGES.map((l) => [l.code.toLowerCase(), l]),
);

const RTL_CODES = new Set<string>(
  WORLD_LANGUAGES.filter((l) => "rtl" in l && l.rtl).map((l) => l.code.toLowerCase()),
);

/** Returns true when `code` matches one of the 30 supported locales. */
export function isSupportedLocale(code: string | null | undefined): code is Locale {
  if (!code) return false;
  return LANGUAGE_MAP.has(code.trim().toLowerCase());
}

/** Returns true when the locale uses right-to-left script (`ar`, `ur`, `fa`). */
export function isRtlLocale(code: string | null | undefined): boolean {
  if (!code) return false;
  const clean = code.trim().toLowerCase();
  if (RTL_CODES.has(clean)) return true;
  const base = clean.split("-")[0] ?? "";
  return RTL_CODES.has(base);
}

/** Returns the native display label for a language code, falling back to upper-case code. */
export function getLanguageLabel(code: string): string {
  const clean = code.trim().toLowerCase();
  const exact = LANGUAGE_MAP.get(clean);
  if (exact) return exact.label;
  const base = clean.split("-")[0] ?? "";
  const baseMatch = LANGUAGE_MAP.get(base);
  if (baseMatch) return baseMatch.label;
  return code.toUpperCase();
}
