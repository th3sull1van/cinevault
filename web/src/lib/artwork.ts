/**
 * @module web/src/lib/artwork
 * Pure Clean Art + UI Logo selection helpers and local preference persistence.
 */

import type { MediaItem } from "../../../shared/types";

export const CLEAN_ART_STORAGE_KEY = "cinevault_clean_art";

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
