import { describe, expect, test } from "bun:test";
import { computeCenteredScrollLeft, computeOpenDelayMs } from "./carousel";

describe("carousel card centering", () => {
  test("computes scrollLeft to center a card inside the track", () => {
    // Track 390px wide, card at x=500 width=240 -> center=620, target=620-195=425
    expect(
      computeCenteredScrollLeft({
        cardOffsetLeft: 500,
        cardWidth: 240,
        trackClientWidth: 390,
        trackScrollWidth: 1600,
      }),
    ).toBe(425);
  });

  test("clamps target scrollLeft at left and right edges", () => {
    // Left edge clamp to 0
    expect(
      computeCenteredScrollLeft({
        cardOffsetLeft: 16,
        cardWidth: 240,
        trackClientWidth: 390,
        trackScrollWidth: 1600,
      }),
    ).toBe(0);

    // Right edge clamp to scrollWidth - clientWidth (1210)
    expect(
      computeCenteredScrollLeft({
        cardOffsetLeft: 1340,
        cardWidth: 240,
        trackClientWidth: 390,
        trackScrollWidth: 1600,
      }),
    ).toBe(1210);
  });

  test("computes snappy open delay proportional to scroll distance", () => {
    expect(computeOpenDelayMs(0)).toBe(0);
    expect(computeOpenDelayMs(10)).toBe(0);
    const medium = computeOpenDelayMs(140);
    expect(medium).toBeGreaterThanOrEqual(140);
    expect(medium).toBeLessThanOrEqual(260);
    expect(computeOpenDelayMs(900)).toBe(260);
  });
});
