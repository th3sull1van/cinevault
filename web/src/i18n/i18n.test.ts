import { describe, expect, test } from "bun:test";
import { WORLD_LANGUAGES } from "../../../shared/languages";
import { en, type TranslationKey } from "./en";
import { detectLocale, isRtlLocale, loadLocale, SUPPORTED_LOCALES, translate } from "./index";

function extractPlaceholders(text: string): string[] {
  return Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]!).sort();
}

describe("i18n locale detection", () => {
  test("exports the 30 most spoken world languages with unique codes", () => {
    expect(SUPPORTED_LOCALES.length).toBe(30);
    expect(new Set(WORLD_LANGUAGES.map((l) => l.code)).size).toBe(30);
    expect(isRtlLocale("ar")).toBe(true);
    expect(isRtlLocale("ur")).toBe(true);
    expect(isRtlLocale("fa")).toBe(true);
    expect(isRtlLocale("en")).toBe(false);
    expect(isRtlLocale("pt-BR")).toBe(false);
  });

  test("prefers stored locale over navigator language", () => {
    expect(detectLocale("pt-BR", "en")).toBe("en");
    expect(detectLocale("en-US", "pt-BR")).toBe("pt-BR");
    expect(detectLocale("en-US", "ja")).toBe("ja");
  });

  test("detects regional and base variants across all 30 locales and defaults others to English", () => {
    expect(detectLocale("pt-BR", null)).toBe("pt-BR");
    expect(detectLocale("pt-PT", null)).toBe("pt-BR");
    expect(detectLocale("pt", null)).toBe("pt-BR");
    expect(detectLocale("zh-CN", null)).toBe("zh-CN");
    expect(detectLocale("zh-Hans", null)).toBe("zh-CN");
    expect(detectLocale("zh-TW", null)).toBe("zh-TW");
    expect(detectLocale("zh-HK", null)).toBe("zh-TW");
    expect(detectLocale("es-MX", null)).toBe("es");
    expect(detectLocale("ar-EG", null)).toBe("ar");
    expect(detectLocale("ja-JP", null)).toBe("ja");
    expect(detectLocale("fil-PH", null)).toBe("tl");
    expect(detectLocale("en-US", null)).toBe("en");
    expect(detectLocale("fr-FR", null)).toBe("fr");
    expect(detectLocale("xx-ZZ", null)).toBe("en");
    expect(detectLocale(undefined, undefined)).toBe("en");
  });
});

describe("i18n translation interpolation and 30-locale parity", () => {
  test("interpolates named placeholders cleanly", () => {
    expect(translate("en", "catalog.searchTitle", { query: "Alien" })).toBe('Results for "Alien"');
    expect(translate("pt-BR", "catalog.searchTitle", { query: "Alien" })).toBe('Resultados para "Alien"');
    expect(translate("en", "details.continueEp", { s: 2, e: 4 })).toBe("Continue S2:E4");
    expect(translate("pt-BR", "details.continueEp", { s: 2, e: 4 })).toBe("Continuar T2:E4");
  });

  test("keeps every key non-empty with identical placeholders across all 30 locales", async () => {
    const enKeys = Object.keys(en) as TranslationKey[];

    for (const lang of WORLD_LANGUAGES) {
      const dict = await loadLocale(lang.code);
      const keys = Object.keys(dict) as TranslationKey[];
      expect(keys.length).toBe(enKeys.length);

      for (const key of enKeys) {
        expect(typeof dict[key]).toBe("string");
        expect(dict[key].trim().length).toBeGreaterThan(0);
        expect(extractPlaceholders(dict[key])).toEqual(extractPlaceholders(en[key]));
      }
    }
  });
});
