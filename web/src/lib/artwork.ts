/**
 * @module web/src/lib/artwork
 * Pure Clean Art + UI Logo selection helpers, BCP 47 logo language options, and preference persistence.
 */

import type { MediaItem } from "../../../shared/types";

export const CLEAN_ART_STORAGE_KEY = "cinevault_clean_art";
export const LOGO_LANG_STORAGE_KEY = "cinevault_logo_lang";

export interface LogoLangOption {
  code: string;
  label?: string;
}

export const LOGO_LANG_OPTIONS: LogoLangOption[] = [
  { code: "auto" },
  { code: "pt-BR", label: "Português (BR) — pt-BR" },
  { code: "en", label: "English — en" },
  { code: "es", label: "Español — es" },
  { code: "ja", label: "日本語 — ja" },
  { code: "fr", label: "Français — fr" },
  { code: "de", label: "Deutsch — de" },
  { code: "it", label: "Italiano — it" },
  { code: "ko", label: "한국어 — ko" },
  { code: "default" },
];

export interface CardArtworkChoice {
  imageSlot: "backdrop" | "landscape" | null;
  overlay: "logo" | "display-title" | "title";
}

/** Reads the Clean Art + UI Logo preference from `localStorage` (defaults to `true`). */
export function readCleanArtPref(): boolean {
  try {
    if (typeof localStorage === "undefined") return true;
    const raw = localStorage.getItem(CLEAN_ART_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
    return true;
  } catch {
    return true;
  }
}

/** Persists the Clean Art + UI Logo preference to `localStorage`. */
export function saveCleanArtPref(enabled: boolean): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(CLEAN_ART_STORAGE_KEY, enabled ? "1" : "0");
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/** Reads the preferred logo language tag (`"auto"`, `"pt-BR"`, `"en"`, `"default"`, ...). */
export function readLogoLangPref(): string {
  try {
    if (typeof localStorage === "undefined") return "auto";
    const raw = localStorage.getItem(LOGO_LANG_STORAGE_KEY)?.trim();
    return raw || "auto";
  } catch {
    return "auto";
  }
}

/** Persists the preferred logo language tag to `localStorage`. */
export function saveLogoLangPref(pref: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOGO_LANG_STORAGE_KEY, pref.trim() || "auto");
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/** Resolves `"auto"` to the active UI locale; returns explicit BCP 47 / `"default"` tags unchanged. */
export function resolveEffectiveLogoLang(pref: string, uiLocale: string): string {
  const clean = pref.trim();
  if (!clean || clean === "auto") return uiLocale;
  return clean;
}

/**
 * Selects the optimal card image slot and overlay mode.
 * - Clean Art ON: prefers textless `backdrop` + transparent localized `logo` (or display title).
 *   Falls back to `landscape` with subtle title only when no backdrop exists (avoids double logos).
 * - Clean Art OFF: prefers classic `landscape.jpg`, falling back to `backdrop` + `logo`.
 */
export function selectCardArtwork(
  item: Pick<MediaItem, "hasBackdrop" | "hasLandscape" | "hasLogo">,
  cleanArt: boolean,
): CardArtworkChoice {
  if (cleanArt) {
    if (item.hasBackdrop) {
      return {
        imageSlot: "backdrop",
        overlay: item.hasLogo ? "logo" : "display-title",
      };
    }
    if (item.hasLandscape) {
      return { imageSlot: "landscape", overlay: "title" };
    }
    return { imageSlot: null, overlay: "display-title" };
  }

  if (item.hasLandscape) {
    return { imageSlot: "landscape", overlay: "title" };
  }
  if (item.hasBackdrop) {
    return {
      imageSlot: "backdrop",
      overlay: item.hasLogo ? "logo" : "display-title",
    };
  }
  return { imageSlot: null, overlay: "title" };
}

/** Selects the catalog grid presentation matching the Clean Art preference. */
export function selectCatalogGridMode(cleanArt: boolean): "clean-16x9" | "poster-2x3" {
  return cleanArt ? "clean-16x9" : "poster-2x3";
}
