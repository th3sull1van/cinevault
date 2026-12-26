/**
 * @module web/src/lib/carousel
 * Pure math and smooth minimal scrolling so clicked cards stay fully visible
 * inside a horizontal carousel without forcing them to the center.
 */

export interface VisibleScrollInput {
  cardOffsetLeft: number;
  cardWidth: number;
  currentScrollLeft: number;
  trackClientWidth: number;
  trackScrollWidth: number;
  edgePadding?: number;
}

/**
 * Computes the minimum target `scrollLeft` needed to keep a card fully visible
 * inside the carousel viewport. Returns `currentScrollLeft` unchanged when the
 * card is already fully visible (even near the left or right edge).
 */
export function computeVisibleScrollLeft(input: VisibleScrollInput): number {
  const pad = Math.max(0, input.edgePadding ?? 16);
  const maxScroll = Math.max(0, input.trackScrollWidth - input.trackClientWidth);
  const cardLeft = input.cardOffsetLeft;
  const cardRight = cardLeft + input.cardWidth;
  const viewLeft = input.currentScrollLeft + pad;
  const viewRight = input.currentScrollLeft + input.trackClientWidth - pad;

  if (cardLeft < viewLeft) {
    return Math.max(0, Math.min(maxScroll, Math.round(cardLeft - pad)));
  }
  if (cardRight > viewRight) {
    return Math.max(0, Math.min(maxScroll, Math.round(cardRight - input.trackClientWidth + pad)));
  }
  return input.currentScrollLeft;
}

/** Returns a short delay proportional to scroll distance so clipped cards finish sliding in before opening. */
export function computeOpenDelayMs(distancePx: number): number {
  const dist = Math.abs(distancePx);
  if (dist <= 12) return 0;
  return Math.min(240, Math.max(120, Math.round(90 + dist * 0.35)));
}

/** Smoothly scrolls the parent carousel only if `cardEl` is partially clipped, returning the wait delay in ms. */
export function scrollCardIntoView(cardEl: HTMLElement): number {
  const track = cardEl.closest(".media-row__track") as HTMLElement | null;
  if (!track) return 0;

  const trackRect = track.getBoundingClientRect();
  const cardRect = cardEl.getBoundingClientRect();
  const cardOffsetLeft = cardRect.left - trackRect.left + track.scrollLeft;

  const trackPad = Number.parseFloat(window.getComputedStyle(track).paddingLeft);
  const target = computeVisibleScrollLeft({
    cardOffsetLeft,
    cardWidth: cardRect.width,
    currentScrollLeft: track.scrollLeft,
    trackClientWidth: track.clientWidth,
    trackScrollWidth: track.scrollWidth,
    edgePadding: Number.isFinite(trackPad) && trackPad > 0 ? trackPad : 12,
  });
  const distance = target - track.scrollLeft;
  if (Math.abs(distance) <= 4) return 0;

  track.scrollTo({ left: target, behavior: "smooth" });
  return computeOpenDelayMs(distance);
}
