/**
 * @module web/src/components/HeroBillboard
 * Netflix-style full-bleed hero displaying the transparent library `logo.png`
 * over `backdrop.jpg`, rating badges, and quick playback actions.
 */

import { useEffect, useRef, useState } from "react";
import type { MediaItem } from "../../../shared/types";
import { imageUrl } from "../api";
import { useI18n } from "../i18n";
import { formatDurationMin, formatMpaaBadge, formatRatingBadge } from "../lib/format";
import { resolveHorizontalSwipe, type RectBox } from "../lib/motion";
import { resolveDisplayTitle } from "../lib/titles";
import { IconCheck, IconExternal, IconInfo, IconPlay, IconPlus, LogoImdb } from "./Icons";

interface HeroBillboardProps {
  items: MediaItem[];
  logoLang?: string;
  onPlay: (item: MediaItem, mode?: "default" | "native") => void;
  onOpenDetails: (item: MediaItem, originRect?: RectBox) => void;
  onToggleWatchlist: (item: MediaItem) => void;
}

export function HeroBillboard({
  items,
  logoLang,
  onPlay,
  onOpenDetails,
  onToggleWatchlist,
}: HeroBillboardProps) {
  const { locale, t } = useI18n();
  const activeLogoLang = logoLang ?? locale;
  const [index, setIndex] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (items.length <= 1) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % items.length), 9000);
    return () => clearInterval(id);
  }, [items.length]);

  const item = items[index % Math.max(1, items.length)];
  if (!item) return null;

  const badge = formatMpaaBadge(item.mpaa);
  const ratingBadge = formatRatingBadge(item.rating);
  const isLogoTop = item.posterLogoPosition === "top";
  const displayTitle = resolveDisplayTitle(item, locale);
  const duration = formatDurationMin(item.runtimeMin);
  const genreLine = [item.year, badge?.label, ...item.genres.slice(0, 2)].filter(Boolean).join(" • ");

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const t = e.changedTouches[0];
    touchStartRef.current = null;
    if (!start || !t || items.length <= 1) return;
    const dir = resolveHorizontalSwipe(t.clientX - start.x, t.clientY - start.y);
    if (dir === "next") setIndex((i) => (i + 1) % items.length);
    else if (dir === "prev") setIndex((i) => (i - 1 + items.length) % items.length);
  };

  return (
    <>
      {/* Desktop full-bleed Billboard */}
      <section className="hero">
        {item.hasBackdrop && (
          <img
            key={item.id}
            className="hero__bg"
            src={imageUrl(item.kind, item.id, "backdrop", 1600)}
            alt={displayTitle}
            decoding="async"
          />
        )}
        <div className="hero__vignette" />

        <div className="hero__content" key={`desk-${item.id}`}>
          {item.hasLogo ? (
            <img
              className="hero__logo"
              src={imageUrl(item.kind, item.id, "logo", 700, activeLogoLang)}
              alt={displayTitle}
            />
          ) : (
            <h1 className="hero__title">{displayTitle}</h1>
          )}

          <div className="hero__meta">
            {item.imdbRating ? (
              <span className="hero__imdb">
                <LogoImdb height={16} />
                <strong>{item.imdbRating.toFixed(1)}</strong>
              </span>
            ) : null}
            {item.rating && ratingBadge && (
              <span
                className="rating-chip rating-chip--hero"
                style={{
                  background: ratingBadge.bg,
                  borderColor: ratingBadge.border,
                  color: ratingBadge.fg,
                }}
              >
                ★ {item.rating.toFixed(1)}
              </span>
            )}
            {item.year && <span>{item.year}</span>}
            {badge && (
              <span className="mpaa-badge" style={{ background: badge.bg, borderColor: badge.border, color: badge.fg }}>
                {badge.label}
              </span>
            )}
            {duration && <span>{duration}</span>}
            {item.kind === "show" && <span>{t("common.series")}</span>}
          </div>

          {item.plot && <p className="hero__plot">{item.plot}</p>}

          <div className="hero__actions">
            <button className="btn btn--play" onClick={() => onPlay(item, "default")}>
              <IconPlay /> {t("common.watch")}
            </button>
            <button className="btn btn--secondary" onClick={() => onPlay(item, "native")}>
              <IconExternal /> {t("common.nativePlayer")}
            </button>
            <button className="btn btn--secondary" onClick={() => onOpenDetails(item)}>
              <IconInfo /> {t("common.moreInfo")}
            </button>
            <button
              className="icon-btn"
              style={{ width: 44, height: 44 }}
              onClick={() => onToggleWatchlist(item)}
              title={item.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
            >
              {item.inWatchlist ? <IconCheck /> : <IconPlus />}
            </button>
          </div>
        </div>

        {items.length > 1 && (
          <div className="hero__dots">
            {items.map((h, i) => (
              <button
                key={h.id}
                className={`hero__dot ${i === index % items.length ? "hero__dot--active" : ""}`}
                onClick={() => setIndex(i)}
                aria-label={`${i + 1}`}
              />
            ))}
          </div>
        )}
      </section>

      {/* Mobile Native Poster Hero Card */}
      <section className="hero-mobile">
        {(item.hasBackdrop || item.hasPoster) && (
          <img
            className="hero-mobile__ambient"
            src={imageUrl(item.kind, item.id, item.hasBackdrop ? "backdrop" : "poster", 360)}
            alt=""
            aria-hidden="true"
          />
        )}
        <div className="hero-mobile__scrim" />

        <div
          className="hero-mobile__card"
          onClick={() => onOpenDetails(item)}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {items.length > 1 && (
            <div className="hero-mobile__bars" aria-hidden="true">
              {items.map((h, i) => (
                <span
                  key={h.id}
                  className={i === index % items.length ? "hero-mobile__bar--active" : ""}
                />
              ))}
            </div>
          )}
          {(item.hasPoster || item.hasBackdrop) && (
            <img
              key={`mob-img-${item.id}`}
              className="hero-mobile__poster"
              src={imageUrl(item.kind, item.id, item.hasPoster ? "poster" : "backdrop", 720)}
              alt={displayTitle}
              decoding="async"
            />
          )}
          <div className={`hero-mobile__fade ${isLogoTop ? "hero-mobile__fade--compact" : ""}`} />
          {isLogoTop && <div className="hero-mobile__fade-top" />}
          {isLogoTop && (
            <div className="hero-mobile__brand-top" key={`mob-brand-${item.id}`}>
              {item.hasLogo ? (
                <img
                  className="hero-mobile__logo"
                  src={imageUrl(item.kind, item.id, "logo", 640, activeLogoLang)}
                  alt={displayTitle}
                />
              ) : (
                <h1 className="hero-mobile__title">{displayTitle}</h1>
              )}
            </div>
          )}
          <div className="hero-mobile__info" key={`mob-info-${item.id}`} onClick={(e) => e.stopPropagation()}>
            {!isLogoTop &&
              (item.hasLogo ? (
                <img
                  className="hero-mobile__logo"
                  src={imageUrl(item.kind, item.id, "logo", 640, activeLogoLang)}
                  alt={displayTitle}
                />
              ) : (
                <h1 className="hero-mobile__title">{displayTitle}</h1>
              ))}
            {genreLine && <div className="hero-mobile__tags">{genreLine}</div>}
            <div className="hero-mobile__btns">
              <button className="btn btn--play" onClick={() => onPlay(item, "default")}>
                <IconPlay size={16} /> {t("common.watch")}
              </button>
              <button className="btn btn--secondary" onClick={() => onToggleWatchlist(item)}>
                {item.inWatchlist ? <IconCheck size={16} /> : <IconPlus size={16} />}
                {item.inWatchlist ? t("common.inMyList") : t("common.myList")}
              </button>
            </div>
            <div className="hero-mobile__subbtns">
              <button className="hero-mobile__link" onClick={() => onPlay(item, "native")}>
                <IconExternal size={13} /> {t("common.nativePlayer")}
              </button>
              <button className="hero-mobile__link" onClick={() => onOpenDetails(item)}>
                <IconInfo size={13} /> {t("common.details")}
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
