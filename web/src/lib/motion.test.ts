import { describe, expect, test } from "bun:test";
import {
  computeBackdropDragOpacity,
  computeCardMorphStyle,
  computeExpandedModalBox,
  computeFlipTransform,
  computePullDismissOffset,
  formatFlipTransform,
  getActiveTabIndex,
  resolveHorizontalSwipe,
  shouldDismissSheet,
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

  test("computes GPU FLIP card morph mapping landscape and poster cards onto exact origin bounds", () => {
    const target = { left: 250, top: 70, width: 940, height: 760, borderRadius: 12, heroHeight: 440 };

    // 16:9 landscape card
    const landOrigin = { left: 60, top: 520, width: 280, height: 158 };
    const land = computeCardMorphStyle(landOrigin, target);
    expect(land.scale).toBeGreaterThanOrEqual(0.12);
    expect(land.scale).toBeLessThanOrEqual(1);
    expect(land.leftClip).toBeGreaterThanOrEqual(0);
    expect(land.rightClip).toBeGreaterThanOrEqual(0);
    expect(land.bottomClip).toBeGreaterThanOrEqual(0);
    expect(target.left + land.dx + land.leftClip * land.scale).toBeCloseTo(landOrigin.left, 1);
    expect(target.top + land.dy).toBeCloseTo(landOrigin.top, 1);
    const landVisW = (target.width - land.leftClip - land.rightClip) * land.scale;
    const landVisH = (target.height - land.bottomClip) * land.scale;
    expect(landVisW).toBeCloseTo(landOrigin.width, 1);
    expect(landVisH).toBeCloseTo(landOrigin.height, 1);

    // 2:3 vertical poster card
    const posterOrigin = { left: 400, top: 180, width: 180, height: 270 };
    const poster = computeCardMorphStyle(posterOrigin, target);
    expect(poster.leftClip).toBeGreaterThan(0);
    expect(target.left + poster.dx + poster.leftClip * poster.scale).toBeCloseTo(posterOrigin.left, 1);
    expect(target.top + poster.dy).toBeCloseTo(posterOrigin.top, 1);
    const posterVisW = (target.width - poster.leftClip - poster.rightClip) * poster.scale;
    const posterVisH = (target.height - poster.bottomClip) * poster.scale;
    expect(posterVisW).toBeCloseTo(posterOrigin.width, 1);
    expect(posterVisH).toBeCloseTo(posterOrigin.height, 1);
  });

  test("computes pull-to-dismiss offset, dismissal threshold/flick, and backdrop opacity", () => {
    expect(computePullDismissOffset(-40)).toBe(0);
    expect(computePullDismissOffset(0)).toBe(0);
    expect(computePullDismissOffset(64.6)).toBe(65);

    // Distance threshold on 760px sheet -> min(130, max(72, 167.2)) = 130px
    expect(shouldDismissSheet({ dragY: 129, velocityPxPerMs: 0.1, sheetHeight: 760 })).toBe(false);
    expect(shouldDismissSheet({ dragY: 130, velocityPxPerMs: 0.0, sheetHeight: 760 })).toBe(true);
    // Shorter sheet clamps threshold down to >= 72px
    expect(shouldDismissSheet({ dragY: 71, velocityPxPerMs: 0.0, sheetHeight: 300 })).toBe(false);
    expect(shouldDismissSheet({ dragY: 72, velocityPxPerMs: 0.0, sheetHeight: 300 })).toBe(true);
    // Fast downward flick dismisses after 40px
    expect(shouldDismissSheet({ dragY: 45, velocityPxPerMs: 0.5, sheetHeight: 760 })).toBe(true);
    expect(shouldDismissSheet({ dragY: 39, velocityPxPerMs: 0.9, sheetHeight: 760 })).toBe(false);

    // Backdrop opacity fades smoothly down to 0.25
    expect(computeBackdropDragOpacity(0, 760)).toBe(1);
    expect(computeBackdropDragOpacity(-20, 760)).toBe(1);
    expect(computeBackdropDragOpacity(323, 760)).toBeCloseTo(0.5, 2);
    expect(computeBackdropDragOpacity(999, 760)).toBe(0.25);
  });
});
