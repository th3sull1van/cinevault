/**
 * @module web/src/lib/uiHelpers
 * Pure, framework-free helpers for carousel edge visibility, segmented-control
 * keyboard navigation, and player scrub-bar pointer ratio calculation.
 */

export interface ScrollEdgeState {
  canScrollLeft: boolean;
  canScrollRight: boolean;
}

/** Determines whether horizontal scroll arrows should be shown at the edges. */
export function computeRowScrollEdges(metrics: {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}): ScrollEdgeState {
  const { scrollLeft, scrollWidth, clientWidth } = metrics;
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  return {
    canScrollLeft: scrollLeft > 2,
    canScrollRight: maxScroll > 2 && scrollLeft < maxScroll - 2,
  };
}

/** Computes the next active index for Arrow/Home/End keys on a radiogroup. */
export function resolveSegmentedNextIndex(
  currentIndex: number,
  length: number,
  key: string,
): number | null {
  if (length <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") {
    return (currentIndex + 1) % length;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return (currentIndex - 1 + length) % length;
  }
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

/** Clamps a pointer X position inside a scrub bar to `[0, 1]`. */
export function computeScrubRatio(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 0;
  return Math.max(0, Math.min(1, (clientX - rectLeft) / rectWidth));
}
