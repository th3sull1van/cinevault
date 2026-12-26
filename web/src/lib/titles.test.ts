import { describe, expect, test } from "bun:test";
import { collectDistinctTitleBadges, resolveDisplayTitle } from "./titles";

describe("localized title resolution helpers", () => {
  test("resolves exact, base, regional sibling, and default fallback titles", () => {
    const item = {
      title: "A Tristeza",
      originalTitle: "哭悲",
      localizedTitles: {
        "pt-BR": "A Tristeza",
        en: "The Sadness",
        ja: "ザ・サッドネス",
        "zh-TW": "哭悲",
      },
    };

    expect(resolveDisplayTitle(item, "en")).toBe("The Sadness");
    expect(resolveDisplayTitle(item, "en-US")).toBe("The Sadness");
    expect(resolveDisplayTitle(item, "pt-BR")).toBe("A Tristeza");
    expect(resolveDisplayTitle(item, "pt")).toBe("A Tristeza");
    expect(resolveDisplayTitle(item, "ja-JP")).toBe("ザ・サッドネス");
    expect(resolveDisplayTitle(item, "zh-TW")).toBe("哭悲");
    expect(resolveDisplayTitle(item, "zh-CN")).toBe("哭悲");
    expect(resolveDisplayTitle(item, "fr")).toBe("A Tristeza");
  });

  test("falls back cleanly when localizedTitles is empty", () => {
    expect(resolveDisplayTitle({ title: "Fight Club", originalTitle: "Fight Club" }, "en")).toBe("Fight Club");
    expect(resolveDisplayTitle({ title: "", originalTitle: "哭悲" }, "en")).toBe("哭悲");
  });

  test("collects title badges ordered Original -> PT-BR -> EN -> others", () => {
    const badges = collectDistinctTitleBadges({
      title: "A Tristeza",
      originalTitle: "哭悲",
      localizedTitles: {
        ja: "ザ・サッドネス",
        en: "The Sadness",
        "pt-BR": "A Tristeza",
        fr: "The Sadness",
        empty: "   ",
      },
    });

    expect(badges.map((b) => b.code)).toEqual(["original", "pt-BR", "en", "fr", "ja"]);
    expect(badges[0]).toEqual({ code: "original", label: "ORIG", value: "哭悲" });
    expect(badges[1]?.value).toBe("A Tristeza");
    expect(badges[2]?.value).toBe("The Sadness");
  });
});
