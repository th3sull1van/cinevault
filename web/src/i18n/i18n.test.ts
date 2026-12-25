import { describe, expect, test } from "bun:test";
import { en, type TranslationKey } from "./en";
import { detectLocale, translate } from "./index";
import { ptBR } from "./pt-BR";

function extractPlaceholders(text: string): string[] {
  return Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]!).sort();
}

describe("i18n locale detection", () => {
  test("prefers stored locale over navigator language", () => {
    expect(detectLocale("pt-BR", "en")).toBe("en");
    expect(detectLocale("en-US", "pt-BR")).toBe("pt-BR");
  });

  test("detects Portuguese variants and defaults all others to English", () => {
    expect(detectLocale("pt-BR", null)).toBe("pt-BR");
    expect(detectLocale("pt-PT", null)).toBe("pt-BR");
    expect(detectLocale("pt", null)).toBe("pt-BR");
    expect(detectLocale("en-US", null)).toBe("en");
    expect(detectLocale("fr-FR", null)).toBe("en");
    expect(detectLocale(undefined, undefined)).toBe("en");
  });
});

describe("i18n translation interpolation and parity", () => {
  test("interpolates named placeholders cleanly", () => {
    expect(translate("en", "catalog.searchTitle", { query: "Alien" })).toBe('Results for "Alien"');
    expect(translate("pt-BR", "catalog.searchTitle", { query: "Alien" })).toBe('Resultados para "Alien"');
    expect(translate("en", "details.continueEp", { s: 2, e: 4 })).toBe("Continue S2:E4");
    expect(translate("pt-BR", "details.continueEp", { s: 2, e: 4 })).toBe("Continuar T2:E4");
  });

  test("keeps every key non-empty with identical placeholders in en and pt-BR", () => {
    const enKeys = Object.keys(en) as TranslationKey[];
    const ptKeys = Object.keys(ptBR) as TranslationKey[];
    expect(ptKeys.length).toBe(enKeys.length);

    for (const key of enKeys) {
      expect(en[key].trim().length).toBeGreaterThan(0);
      expect(ptBR[key].trim().length).toBeGreaterThan(0);
      expect(extractPlaceholders(ptBR[key])).toEqual(extractPlaceholders(en[key]));
    }
  });
});
