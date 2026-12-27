/**
 * @module web/src/components/MediaRow
 * Horizontal carousel with native scroll snap (touch/TV), contextual scroll arrows,
 * and smooth desktop arrow buttons.
 */

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { computeRowScrollEdges } from "../lib/uiHelpers";
import { IconChevronLeft, IconChevronRight } from "./Icons";

interface MediaRowProps {
  title: string;
  children: React.ReactNode;
}

export const MediaRow = memo(function MediaRow({ title, children }: MediaRowProps) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [edges, setEdges] = useState({ canScrollLeft: false, canScrollRight: true });

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const next = computeRowScrollEdges({
      scrollLeft: el.scrollLeft,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    });
    setEdges((prev) =>
      prev.canScrollLeft === next.canScrollLeft && prev.canScrollRight === next.canScrollRight
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const schedule = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        updateEdges();
      });
    };

    updateEdges();
    el.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener("scroll", schedule);
      ro?.disconnect();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [updateEdges, children]);

  const scroll = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: "smooth" });
  };

  return (
    <section className="media-row">
      <h2 className="media-row__title">{title}</h2>
      <div className="media-row__viewport">
        <button
          type="button"
          className={`row-arrow row-arrow--left ${!edges.canScrollLeft ? "row-arrow--hidden" : ""}`}
          onClick={() => scroll(-1)}
          aria-label={t("row.scrollLeft")}
          disabled={!edges.canScrollLeft}
        >
          <IconChevronLeft />
        </button>
        <div className="media-row__track" ref={trackRef}>
          {children}
        </div>
        <button
          type="button"
          className={`row-arrow row-arrow--right ${!edges.canScrollRight ? "row-arrow--hidden" : ""}`}
          onClick={() => scroll(1)}
          aria-label={t("row.scrollRight")}
          disabled={!edges.canScrollRight}
        >
          <IconChevronRight />
        </button>
      </div>
    </section>
  );
});
