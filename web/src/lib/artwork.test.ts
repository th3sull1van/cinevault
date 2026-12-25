import { describe, expect, test } from "bun:test";
import {
  readLogoLangPref,
  resolveEffectiveLogoLang,
  saveLogoLangPref,
  selectCardArtwork,
  selectCatalogGridMode,
} from "./artwork";

describe("Clean Art + UI Logo artwork selector", () => {
  test("prefers clean backdrop + localized logo when cleanArt is enabled", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: true }, true),
    ).toEqual({ imageSlot: "backdrop", overlay: "logo" });
  });

  test("falls back to display-title over clean backdrop when no logo exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: false }, true),
    ).toEqual({ imageSlot: "backdrop", overlay: "display-title" });
  });

  test("avoids double logo when only pre-baked landscape exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: true, hasLogo: true }, true),
    ).toEqual({ imageSlot: "landscape", overlay: "title" });
  });

  test("prefers pre-baked landscape when cleanArt is disabled", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: true }, false),
    ).toEqual({ imageSlot: "landscape", overlay: "title" });
  });

  test("falls back cleanly when no landscape or backdrop artwork exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: false, hasLogo: false }, true),
    ).toEqual({ imageSlot: null, overlay: "display-title" });
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: false, hasLogo: false }, false),
    ).toEqual({ imageSlot: null, overlay: "title" });
  });
});

describe("logo language preference helpers", () => {
  test("resolves auto to active UI locale and keeps explicit tags", () => {
    expect(resolveEffectiveLogoLang("auto", "pt-BR")).toBe("pt-BR");
    expect(resolveEffectiveLogoLang("", "en")).toBe("en");
    expect(resolveEffectiveLogoLang("ja", "pt-BR")).toBe("ja");
    expect(resolveEffectiveLogoLang("default", "en")).toBe("default");
  });

  test("safely reads and saves preference when localStorage is unavailable or mocked", () => {
    const prev = (globalThis as any).localStorage;
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    };
    try {
      expect(readLogoLangPref()).toBe("auto");
      saveLogoLangPref("pt-BR");
      expect(readLogoLangPref()).toBe("pt-BR");
      saveLogoLangPref("ja");
      expect(readLogoLangPref()).toBe("ja");
    } finally {
      (globalThis as any).localStorage = prev;
    }
  });

  test("selects clean 16:9 grid when Clean Art is enabled and classic 2:3 posters when disabled", () => {
    expect(selectCatalogGridMode(true)).toBe("clean-16x9");
    expect(selectCatalogGridMode(false)).toBe("poster-2x3");
  });
});
