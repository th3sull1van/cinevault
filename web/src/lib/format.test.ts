import { describe, expect, test } from "bun:test";
import {
  formatDurationMin,
  formatMpaaBadge,
  formatRatingBadge,
  formatShowSeasonsSummary,
  formatTimestamp,
  progressPercent,
  splitMediaTitle,
} from "./format";

describe("format utilities", () => {
  test("formats Brazilian age ratings with outlined colored borders", () => {
    expect(formatMpaaBadge("BR-L")).toEqual({
      label: "L",
      bg: "rgba(12, 159, 73, 0.16)",
      border: "#16B857",
      fg: "#4ADE80",
    });
    expect(formatMpaaBadge("LIVRE")).toEqual({
      label: "L",
      bg: "rgba(12, 159, 73, 0.16)",
      border: "#16B857",
      fg: "#4ADE80",
    });
    expect(formatMpaaBadge("BR-10")).toEqual({
      label: "10",
      bg: "rgba(0, 149, 217, 0.16)",
      border: "#0EA5E9",
      fg: "#38BDF8",
    });
    expect(formatMpaaBadge("BR-12")).toEqual({
      label: "12",
      bg: "rgba(244, 194, 13, 0.16)",
      border: "#F4C20D",
      fg: "#FDE047",
    });
    expect(formatMpaaBadge("BR-14")).toEqual({
      label: "14",
      bg: "rgba(247, 127, 0, 0.16)",
      border: "#F97316",
      fg: "#FB923C",
    });
    expect(formatMpaaBadge("BR-16")).toEqual({
      label: "16",
      bg: "rgba(229, 9, 20, 0.16)",
      border: "#EF4444",
      fg: "#F87171",
    });
    expect(formatMpaaBadge("18")).toEqual({
      label: "18",
      bg: "rgba(10, 10, 12, 0.85)",
      border: "#A1A1AA",
      fg: "#FFFFFF",
    });
    expect(formatMpaaBadge("PG-13")).toEqual({
      label: "PG-13",
      bg: "rgba(255, 255, 255, 0.08)",
      border: "rgba(255, 255, 255, 0.36)",
      fg: "#F4F4F5",
    });
    expect(formatMpaaBadge(null)).toBeNull();
  });

  test("formats rating badges across 10- and 100-point score tiers", () => {
    expect(formatRatingBadge(8.8)).toEqual({
      bg: "rgba(22, 184, 87, 0.16)",
      border: "#16B857",
      fg: "#4ADE80",
    });
    expect(formatRatingBadge(75, 100)).toEqual({
      bg: "rgba(22, 184, 87, 0.16)",
      border: "#16B857",
      fg: "#4ADE80",
    });
    expect(formatRatingBadge(6.5)).toEqual({
      bg: "rgba(244, 194, 13, 0.16)",
      border: "#EAB308",
      fg: "#FDE047",
    });
    expect(formatRatingBadge(60, 100)).toEqual({
      bg: "rgba(244, 194, 13, 0.16)",
      border: "#EAB308",
      fg: "#FDE047",
    });
    expect(formatRatingBadge(5.3)).toEqual({
      bg: "rgba(247, 127, 0, 0.16)",
      border: "#F97316",
      fg: "#FB923C",
    });
    expect(formatRatingBadge(45, 100)).toEqual({
      bg: "rgba(247, 127, 0, 0.16)",
      border: "#F97316",
      fg: "#FB923C",
    });
    expect(formatRatingBadge(3.8)).toEqual({
      bg: "rgba(229, 9, 20, 0.16)",
      border: "#EF4444",
      fg: "#F87171",
    });
    expect(formatRatingBadge(42, 100)).toEqual({
      bg: "rgba(229, 9, 20, 0.16)",
      border: "#EF4444",
      fg: "#F87171",
    });
    expect(formatRatingBadge(0)).toBeNull();
    expect(formatRatingBadge(null)).toBeNull();
  });

  test("formats minutes and player timestamps cleanly", () => {
    expect(formatDurationMin(114)).toBe("1h 54m");
    expect(formatDurationMin(45)).toBe("45 min");
    expect(formatDurationMin(null)).toBe("");
    expect(formatTimestamp(65)).toBe("01:05");
    expect(formatTimestamp(3725)).toBe("1:02:05");
    expect(progressPercent(45, 90)).toBe(50);
    expect(progressPercent(0, 0)).toBe(0);
  });

  test("splits subtitles preferring semicolon and colon over spaced dashes", () => {
    expect(splitMediaTitle("Super Mario Galaxy: O Filme")).toEqual({
      main: "Super Mario Galaxy",
      subtitle: "O Filme",
    });
    expect(splitMediaTitle("Spider-Man - Brand New Day")).toEqual({
      main: "Spider-Man",
      subtitle: "Brand New Day",
    });
    expect(splitMediaTitle("Alpha - Beta; Gamma")).toEqual({
      main: "Alpha - Beta",
      subtitle: "Gamma",
    });
    expect(splitMediaTitle("Alpha - Beta: Gamma")).toEqual({
      main: "Alpha - Beta",
      subtitle: "Gamma",
    });
    expect(splitMediaTitle("3:10 to Yuma")).toEqual({
      main: "3:10 to Yuma",
      subtitle: null,
    });
    expect(splitMediaTitle("A Tristeza")).toEqual({
      main: "A Tristeza",
      subtitle: null,
    });
    expect(splitMediaTitle("   ")).toEqual({
      main: "",
      subtitle: null,
    });
  });

  test("formats show season summaries separating regular seasons from Specials", () => {
    const labels = {
      oneSeason: "1 season",
      manySeasons: (count: number) => `${count} seasons`,
      specials: "Specials",
    };
    expect(formatShowSeasonsSummary([], labels)).toBe("");
    expect(formatShowSeasonsSummary([{ seasonNumber: 1 }], labels)).toBe("1 season");
    expect(
      formatShowSeasonsSummary([{ seasonNumber: 1 }, { seasonNumber: 2 }], labels),
    ).toBe("2 seasons");
    expect(
      formatShowSeasonsSummary([{ seasonNumber: 1 }, { seasonNumber: 0 }], labels),
    ).toBe("1 season • Specials");
    expect(
      formatShowSeasonsSummary(
        [{ seasonNumber: 1 }, { seasonNumber: 2 }, { seasonNumber: 0 }],
        labels,
      ),
    ).toBe("2 seasons • Specials");
    expect(formatShowSeasonsSummary([{ seasonNumber: 0 }], labels)).toBe("Specials");
  });
});
