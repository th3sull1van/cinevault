/**
 * @module web/src/components/MediaRow
 * Horizontal carousel with native scroll snap (touch/TV) and smooth desktop arrow buttons.
 */

import { memo, useRef } from "react";
import { useI18n } from "../i18n";
import { IconChevronLeft, IconChevronRight } from "./Icons";

interface MediaRowProps {
  title: string;
  children: React.ReactNode;
}

export const MediaRow = memo(function MediaRow({ title, children }: MediaRowProps) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);

  const scroll = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: "smooth" });
  };

  return (
    <section className="media-row">
      <h2 className="media-row__title">{title}</h2>
      <div className="media-row__viewport">
        <button className="row-arrow row-arrow--left" onClick={() => scroll(-1)} aria-label={t("row.scrollLeft")}>
          <IconChevronLeft />
        </button>
        <div className="media-row__track" ref={trackRef}>
          {children}
        </div>
        <button className="row-arrow row-arrow--right" onClick={() => scroll(1)} aria-label={t("row.scrollRight")}>
          <IconChevronRight />
        </button>
      </div>
    </section>
  );
});
