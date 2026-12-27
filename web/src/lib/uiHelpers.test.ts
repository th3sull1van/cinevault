import { describe, expect, test } from "bun:test";
import {
  computeRowScrollEdges,
  computeScrubRatio,
  resolveSegmentedNextIndex,
} from "./uiHelpers";

describe("UI interaction helpers", () => {
  test("computes horizontal carousel scroll edges accurately", () => {
    expect(
      computeRowScrollEdges({ scrollLeft: 0, scrollWidth: 800, clientWidth: 800 }),
    ).toEqual({ canScrollLeft: false, canScrollRight: false });

    expect(
      computeRowScrollEdges({ scrollLeft: 0, scrollWidth: 1600, clientWidth: 800 }),
    ).toEqual({ canScrollLeft: false, canScrollRight: true });

    expect(
      computeRowScrollEdges({ scrollLeft: 240, scrollWidth: 1600, clientWidth: 800 }),
    ).toEqual({ canScrollLeft: true, canScrollRight: true });

    expect(
      computeRowScrollEdges({ scrollLeft: 799, scrollWidth: 1600, clientWidth: 800 }),
    ).toEqual({ canScrollLeft: true, canScrollRight: false });
  });

  test("resolves keyboard navigation for segmented radiogroups", () => {
    expect(resolveSegmentedNextIndex(0, 3, "ArrowRight")).toBe(1);
    expect(resolveSegmentedNextIndex(2, 3, "ArrowRight")).toBe(0);
    expect(resolveSegmentedNextIndex(0, 3, "ArrowLeft")).toBe(2);
    expect(resolveSegmentedNextIndex(2, 3, "ArrowLeft")).toBe(1);
    expect(resolveSegmentedNextIndex(1, 3, "Home")).toBe(0);
    expect(resolveSegmentedNextIndex(1, 3, "End")).toBe(2);
    expect(resolveSegmentedNextIndex(1, 3, "Enter")).toBeNull();
    expect(resolveSegmentedNextIndex(0, 0, "ArrowRight")).toBeNull();
  });

  test("clamps scrub-bar pointer ratio safely within [0, 1]", () => {
    expect(computeScrubRatio(50, 0, 200)).toBe(0.25);
    expect(computeScrubRatio(-20, 0, 200)).toBe(0);
    expect(computeScrubRatio(260, 0, 200)).toBe(1);
    expect(computeScrubRatio(50, 0, 0)).toBe(0);
  });
});
