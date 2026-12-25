/**
 * @module web/src/lib/carousel
 * Pure math and smooth execution for auto-centering cards inside a horizontal carousel.
 */

export interface CenterScrollInput {
  cardOffsetLeft: number;
  cardWidth: number;
  trackClientWidth: number;
  trackScrollWidth: number;
}

/** Computes target `scrollLeft` to center a card inside the carousel viewport (clamped at edges). */
export function computeCenteredScrollLeft(input: CenterScrollInput): number {
  const maxScroll = Math.max(0, input.trackScrollWidth - input.trackClientWidth);
  const raw = input.cardOffsetLeft + input.cardWidth / 2 - input.trackClientWidth / 2;
  return Math.max(0, Math.min(maxScroll, Math.round(raw)));
}

/** Returns a short delay proportional to scroll distance so users see centering before the modal opens. */
export function computeOpenDelayMs(distancePx: number): number {
  const dist = Math.abs(distancePx);
  if (dist <= 12) return 0;
  return Math.min(260, Math.max(140, Math.round(110 + dist * 0.35)));
}

/** Smoothly scrolls the parent carousel to center `cardEl` and returns the ideal delay before opening details. */
export function scrollCardToCenter(cardEl: HTMLElement): number {
  const track = cardEl.closest(".media-row__track") as HTMLElement | null;
  if (!track) return 0;

  const trackRect = track.getBoundingClientRect();
  const cardRect = cardEl.getBoundingClientRect();
  const cardOffsetLeft = cardRect.left - trackRect.left + track.scrollLeft;

  const target = computeCenteredScrollLeft({
    cardOffsetLeft,
    cardWidth: cardRect.width,
    trackClientWidth: track.clientWidth,
    trackScrollWidth: track.scrollWidth,
  });
  const distance = target - track.scrollLeft;
  if (Math.abs(distance) <= 12) return 0;

  track.scrollTo({ left: target, behavior: "smooth" });
  return computeOpenDelayMs(distance);
}
