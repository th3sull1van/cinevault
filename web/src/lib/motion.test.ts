import { describe, expect, test } from "bun:test";
import {
  computeExpandedModalBox,
  computeFlipTransform,
  formatFlipTransform,
  getActiveTabIndex,
  resolveHorizontalSwipe,
} from "./motion";

describe("motion & gesture utilities", () => {
  test("resolves left/right horizontal swipe ignoring short or vertical gestures", () => {
    expect(resolveHorizontalSwipe(-80, 10)).toBe("next");
    expect(resolveHorizontalSwipe(75, -12)).toBe("prev");
    expect(resolveHorizontalSwipe(-20, 0)).toBeNull();
    expect(resolveHorizontalSwipe(25, 0)).toBeNull();
    // Mostly vertical scroll must not trigger hero swipe
    expect(resolveHorizontalSwipe(-50, 90)).toBeNull();
    expect(resolveHorizontalSwipe(50, -60)).toBeNull();
  });

  test("maps active tab to dock slider index and hides during search", () => {
    expect(getActiveTabIndex("home", false)).toBe(0);
    expect(getActiveTabIndex("movies", false)).toBe(1);
    expect(getActiveTabIndex("shows", false)).toBe(2);
    expect(getActiveTabIndex("watchlist", false)).toBe(3);
    expect(getActiveTabIndex("home", true)).toBe(-1);
  });

  test("computes FLIP center-to-center transform and clamps scale safely", () => {
    const t = computeFlipTransform(
      { left: 100, top: 200, width: 240, height: 135 },
      { left: 200, top: 100, width: 940, height: 700 },
    );
    // origin center = (220, 267.5), target center = (670, 450) -> dx = -450, dy = -182.5
    expect(t.dx).toBeCloseTo(-450, 1);
    expect(t.dy).toBeCloseTo(-182.5, 1);
    // max(240/940=0.255, 135/700=0.193) -> 0.255
    expect(t.scale).toBeCloseTo(0.255, 2);
    expect(formatFlipTransform(t)).toBe(
      `translate3d(${t.dx.toFixed(1)}px, ${t.dy.toFixed(1)}px, 0) scale(${t.scale.toFixed(3)})`,
    );

    // Zero target dimensions fallback safely
    const safe = computeFlipTransform(
      { left: 0, top: 0, width: 100, height: 100 },
      { left: 0, top: 0, width: 0, height: 0 },
    );
    expect(safe.dx).toBe(0);
    expect(safe.dy).toBe(0);
    expect(safe.scale).toBe(0.92);
  });

  test("computes expanded morph sheet box for desktop and mobile", () => {
    const desk = computeExpandedModalBox({
      viewportW: 1280,
      viewportH: 800,
      isMobile: false,
      safeTop: 0,
    });
    expect(desk.width).toBe(940);
    expect(desk.height).toBe(736);
    expect(desk.left).toBe(170);
    expect(desk.top).toBe(32);
    expect(desk.borderRadius).toBe(12);
    expect(desk.heroHeight).toBe(440);

    const mob = computeExpandedModalBox({
      viewportW: 390,
      viewportH: 844,
      isMobile: true,
      safeTop: 59,
    });
    expect(mob.left).toBe(0);
    expect(mob.width).toBe(390);
    expect(mob.top).toBe(73);
    expect(mob.height).toBe(771);
    expect(mob.borderRadius).toBe(18);
    expect(mob.heroHeight).toBe(219);
  });
});
