import { describe, expect, test } from "bun:test";
import { computeOpenDelayMs, computeVisibleScrollLeft } from "./carousel";

describe("carousel minimal card visibility scroll", () => {
  test("does not scroll when card is already fully visible (left, middle, or right edge)", () => {
    // Near left edge, fully visible
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 20,
        cardWidth: 240,
        currentScrollLeft: 0,
        trackClientWidth: 1000,
        trackScrollWidth: 2000,
      }),
    ).toBe(0);

    // Near right edge, fully visible
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 740,
        cardWidth: 240,
        currentScrollLeft: 0,
        trackClientWidth: 1000,
        trackScrollWidth: 2000,
      }),
    ).toBe(0);

    // Middle of scrolled viewport
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 620,
        cardWidth: 240,
        currentScrollLeft: 400,
        trackClientWidth: 1000,
        trackScrollWidth: 2000,
      }),
    ).toBe(400);
  });

  test("scrolls only the minimum distance when card is clipped on right or left edge", () => {
    // Right edge clipped: card ends at 1120, viewport ends at 1000 (with 16px padding -> 1120 - 1000 + 16 = 136)
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 880,
        cardWidth: 240,
        currentScrollLeft: 0,
        trackClientWidth: 1000,
        trackScrollWidth: 2000,
      }),
    ).toBe(136);

    // Left edge clipped: card starts at 320, viewport starts at 400 (with 16px padding -> 320 - 16 = 304)
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 320,
        cardWidth: 240,
        currentScrollLeft: 400,
        trackClientWidth: 1000,
        trackScrollWidth: 2000,
      }),
    ).toBe(304);
  });

  test("clamps target scrollLeft at 0 and maxScroll", () => {
    // Left clamp to 0
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 4,
        cardWidth: 240,
        currentScrollLeft: 40,
        trackClientWidth: 390,
        trackScrollWidth: 1600,
      }),
    ).toBe(0);

    // Right clamp to maxScroll (1600 - 390 = 1210)
    expect(
      computeVisibleScrollLeft({
        cardOffsetLeft: 1360,
        cardWidth: 240,
        currentScrollLeft: 1100,
        trackClientWidth: 390,
        trackScrollWidth: 1600,
      }),
    ).toBe(1210);
  });

  test("computes snappy open delay proportional to scroll distance", () => {
    expect(computeOpenDelayMs(0)).toBe(0);
    expect(computeOpenDelayMs(10)).toBe(0);
    const medium = computeOpenDelayMs(140);
    expect(medium).toBeGreaterThanOrEqual(120);
    expect(medium).toBeLessThanOrEqual(240);
    expect(computeOpenDelayMs(900)).toBe(240);
  });
});
