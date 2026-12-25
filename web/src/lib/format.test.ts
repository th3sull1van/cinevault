import { describe, expect, test } from "bun:test";
import {
  formatDurationMin,
  formatMpaaBadge,
  formatTimestamp,
  progressPercent,
  splitMediaTitle,
} from "./format";

describe("format utilities", () => {
  test("formats Brazilian age ratings with official colors", () => {
    expect(formatMpaaBadge("BR-L")).toEqual({ label: "L", bg: "#0C9F49", fg: "#FFFFFF" });
    expect(formatMpaaBadge("BR-12")).toEqual({ label: "12", bg: "#F4C20D", fg: "#141414" });
    expect(formatMpaaBadge("BR-16")).toEqual({ label: "16", bg: "#D62828", fg: "#FFFFFF" });
    expect(formatMpaaBadge("18")).toEqual({ label: "18", bg: "#111111", fg: "#FFFFFF" });
    expect(formatMpaaBadge(null)).toBeNull();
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
});
