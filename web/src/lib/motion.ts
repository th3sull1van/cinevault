/**
 * @module web/src/lib/motion
 * Pure helpers for horizontal swipe gestures, mobile dock pill index, and shared-element FLIP morph geometry.
 */

export type SwipeDirection = "next" | "prev" | null;
export type TabId = "home" | "movies" | "shows" | "watchlist";

const TAB_ORDER: TabId[] = ["home", "movies", "shows", "watchlist"];

/** Classifies a drag gesture into a horizontal swipe (`next`/`prev`), ignoring vertical scrolling. */
export function resolveHorizontalSwipe(
  dx: number,
  dy: number,
  minDistance = 42,
): SwipeDirection {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < minDistance || absX <= absY * 1.2) return null;
  return dx < 0 ? "next" : "prev";
}

/** Returns the active tab index (0..3) for the sliding pill, or `-1` while searching. */
export function getActiveTabIndex(tab: TabId, isSearching: boolean): number {
  if (isSearching) return -1;
  return TAB_ORDER.indexOf(tab);
}

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlipTransform {
  dx: number;
  dy: number;
  scale: number;
}

/** Computes a center-to-center FLIP transform between the clicked card (`origin`) and modal (`target`). */
export function computeFlipTransform(origin: RectBox, target: RectBox): FlipTransform {
  if (target.width <= 0 || target.height <= 0) {
    return { dx: 0, dy: 0, scale: 0.92 };
  }
  const ox = origin.left + origin.width / 2;
  const oy = origin.top + origin.height / 2;
  const tx = target.left + target.width / 2;
  const ty = target.top + target.height / 2;
  const ratio = Math.max(origin.width / target.width, origin.height / target.height);
  const scale = Math.max(0.2, Math.min(0.96, ratio));
  return { dx: ox - tx, dy: oy - ty, scale };
}

/** Formats a `FlipTransform` as a GPU-accelerated CSS `translate3d` string. */
export function formatFlipTransform(t: FlipTransform): string {
  return `translate3d(${t.dx.toFixed(1)}px, ${t.dy.toFixed(1)}px, 0) scale(${t.scale.toFixed(3)})`;
}

export interface ExpandedModalBox extends RectBox {
  borderRadius: number;
  heroHeight: number;
}

/** Computes the final expanded details sheet box (centered desktop modal or mobile sheet). */
export function computeExpandedModalBox(opts: {
  viewportW: number;
  viewportH: number;
  isMobile: boolean;
  safeTop: number;
}): ExpandedModalBox {
  if (opts.isMobile) {
    const top = Math.max(14, opts.safeTop + 14);
    return {
      left: 0,
      top,
      width: opts.viewportW,
      height: Math.max(320, opts.viewportH - top),
      borderRadius: 18,
      heroHeight: Math.round((opts.viewportW * 9) / 16),
    };
  }
  const width = Math.min(940, Math.max(320, opts.viewportW - 48));
  const height = Math.min(760, Math.max(360, opts.viewportH - 64));
  const left = Math.round((opts.viewportW - width) / 2);
  const top = Math.max(32, Math.round((opts.viewportH - height) / 2));
  return {
    left,
    top,
    width,
    height,
    borderRadius: 12,
    heroHeight: Math.min(440, Math.round((width * 9) / 16)),
  };
}

export interface CardMorphStyle {
  scale: number;
  dx: number;
  dy: number;
  leftClip: number;
  rightClip: number;
  bottomClip: number;
  transform: string;
  clipPath: string;
  openClipPath: string;
}

/**
 * Computes GPU-composited `transform` + `clip-path` values (for `transform-origin: 0 0`)
 * that map the full-size `target` modal box pixel-for-pixel onto the clicked `origin` card
 * using uniform scaling so artwork never stretches or triggers layout recalculations.
 */
export function computeCardMorphStyle(
  origin: RectBox,
  target: ExpandedModalBox,
  cornerRadius = 6,
): CardMorphStyle {
  const safeW = Math.max(1, target.width);
  const safeH = Math.max(1, target.height);
  const safeHeroH = Math.max(1, target.heroHeight);

  const scaleX = origin.width / safeW;
  const scaleY = origin.height / safeHeroH;
  const scale = Math.max(0.12, Math.min(1, Math.max(scaleX, scaleY)));

  const visibleLocalW = Math.min(safeW, Math.max(0, origin.width / scale));
  const visibleLocalH = Math.min(safeH, Math.max(0, origin.height / scale));

  const horizOverflow = Math.max(0, safeW - visibleLocalW);
  const leftClip = horizOverflow / 2;
  const rightClip = horizOverflow / 2;
  const bottomClip = Math.max(0, safeH - visibleLocalH);

  const dx = origin.left - target.left - leftClip * scale;
  const dy = origin.top - target.top;
  const localRadius = Math.round(cornerRadius / scale);

  return {
    scale,
    dx,
    dy,
    leftClip,
    rightClip,
    bottomClip,
    transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`,
    clipPath: `inset(0px ${rightClip.toFixed(1)}px ${bottomClip.toFixed(1)}px ${leftClip.toFixed(1)}px round ${localRadius}px)`,
    openClipPath: `inset(0px 0px 0px 0px round ${target.borderRadius}px)`,
  };
}

/** Clamps a downward pull-to-dismiss drag offset (ignores upward dragging). */
export function computePullDismissOffset(dy: number): number {
  return dy <= 0 ? 0 : Math.round(dy);
}

/** Decides whether a released pull-down gesture should dismiss the details sheet. */
export function shouldDismissSheet(opts: {
  dragY: number;
  velocityPxPerMs: number;
  sheetHeight: number;
}): boolean {
  const distanceThreshold = Math.min(130, Math.max(72, opts.sheetHeight * 0.22));
  if (opts.dragY >= distanceThreshold) return true;
  if (opts.dragY >= 40 && opts.velocityPxPerMs >= 0.45) return true;
  return false;
}

/** Maps downward sheet drag distance to a smooth backdrop opacity (1.0 -> 0.25). */
export function computeBackdropDragOpacity(dragY: number, sheetHeight: number): number {
  if (dragY <= 0) return 1;
  const denom = Math.max(240, sheetHeight * 0.85);
  return Math.max(0.25, Math.min(1, 1 - dragY / denom));
}
