/**
 * @module web/src/components/MediaCard
 * Vertical 2:3 cover poster cards shared across Home carousels and catalog tabs
 * (unobstructed artwork, caption below, desktop hover quick-actions, minimal carousel scroll),
 * plus 16:9 `ContinueCard` with episode thumbnails or clean backdrop + compact logo.
 */

import { memo, useRef, useState } from "react";
import type { ContinueWatchingItem, MediaItem } from "../../../shared/types";
import { imageUrl } from "../api";
import { useI18n } from "../i18n";
import { scrollCardIntoView } from "../lib/carousel";
import { formatRatingBadge, splitMediaTitle } from "../lib/format";
import type { RectBox } from "../lib/motion";
import { resolveDisplayTitle } from "../lib/titles";
import { IconCheck, IconClose, IconExternal, IconInfo, IconPlay, IconPlus } from "./Icons";

export interface CardOpenMeta {
  originRect: RectBox;
  cardKey: string;
  cardSlot: "landscape" | "backdrop" | "poster";
  initialItem?: MediaItem;
}

interface MediaCardProps {
  item: MediaItem;
  cardKey: string;
  variant?: "carousel" | "grid";
  isHidden?: boolean;
  cleanArt?: boolean;
  logoLang?: string;
  onPlay: (item: MediaItem, mode?: "default" | "native") => void;
  onOpenDetails: (item: MediaItem, meta?: CardOpenMeta) => void;
  onToggleWatchlist: (item: MediaItem) => void;
}

function captureRect(el: Element): RectBox {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export const MediaCard = memo(function MediaCard({
  item,
  cardKey,
  variant = "carousel",
  isHidden = false,
  cleanArt = true,
  logoLang,
  onPlay,
  onOpenDetails,
  onToggleWatchlist,
}: MediaCardProps) {
  const { locale, t } = useI18n();
  const activeLogoLang = logoLang ?? locale;
  const [centering, setCentering] = useState(false);
  const timerRef = useRef<number | null>(null);
  const displayRating = item.imdbRating ?? item.rating;
  const ratingBadge = formatRatingBadge(displayRating);
  const displayTitle = resolveDisplayTitle(item, locale);
  const { main: mainTitle, subtitle: titleSubtitle } = splitMediaTitle(displayTitle);
  const coverSlot = item.hasPoster ? "poster" : item.hasBackdrop ? "backdrop" : null;
  const showFloatingLogo = cleanArt && item.hasLogo && coverSlot !== null;
  const logoPos = item.posterLogoPosition === "top" ? "top" : "bottom";
  const detailSlot: "backdrop" | "landscape" | "poster" = item.hasBackdrop
    ? "backdrop"
    : item.hasLandscape
      ? "landscape"
      : "poster";

  const openFromEl = (el: Element) => {
    const frame = el.querySelector(".poster-card__media") ?? el;
    onOpenDetails(item, {
      originRect: captureRect(frame),
      cardKey,
      cardSlot: detailSlot,
      initialItem: item,
    });
  };

  const handleSelect = (el: HTMLElement) => {
    if (variant !== "carousel") {
      openFromEl(el);
      return;
    }
    if (timerRef.current) return;
    const delay = scrollCardIntoView(el);
    if (delay > 0) {
      setCentering(true);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCentering(false);
        openFromEl(el);
      }, delay);
    } else {
      openFromEl(el);
    }
  };

  return (
    <div
      className={`poster-card ${variant === "carousel" ? "card-poster" : ""} ${centering ? "card-16x9--centering" : ""} ${isHidden ? "card--morphed-hidden" : ""}`}
      data-card-key={cardKey}
      role="button"
      tabIndex={0}
      onClick={(e) => handleSelect(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSelect(e.currentTarget);
        }
      }}
    >
      <div className="poster-card__media">
        {coverSlot ? (
          <img
            className="poster-card__img"
            src={imageUrl(item.kind, item.id, coverSlot, coverSlot === "poster" ? 500 : 480)}
            alt={displayTitle}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="card-16x9__fallback">{displayTitle}</div>
        )}

        {showFloatingLogo && (
          <>
            <div className={`poster-card__scrim poster-card__scrim--${logoPos}`} />
            <img
              className={`poster-card__logo poster-card__logo--${logoPos}`}
              src={imageUrl(item.kind, item.id, "logo", 340, activeLogoLang)}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
            />
          </>
        )}

        <div className="poster-card__overlay">
          <div className="poster-card__top">
            {displayRating && ratingBadge ? (
              <span
                className="card-16x9__meta"
                style={{ borderColor: ratingBadge.border, color: ratingBadge.fg }}
              >
                ★ {displayRating.toFixed(1)}
              </span>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="mini-btn"
              title={t("native.title")}
              onClick={(e) => {
                e.stopPropagation();
                onPlay(item, "native");
              }}
            >
              <IconExternal size={14} />
            </button>
          </div>
          <div className="poster-card__quick">
            <button
              type="button"
              className="mini-btn mini-btn--play"
              title={t("common.watch")}
              onClick={(e) => {
                e.stopPropagation();
                onPlay(item, "default");
              }}
            >
              <IconPlay size={14} />
            </button>
            <button
              type="button"
              className="mini-btn"
              title={item.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
              onClick={(e) => {
                e.stopPropagation();
                onToggleWatchlist(item);
              }}
            >
              {item.inWatchlist ? <IconCheck size={14} /> : <IconPlus size={14} />}
            </button>
            <button
              type="button"
              className="mini-btn"
              title={t("common.details")}
              onClick={(e) => {
                e.stopPropagation();
                const card = e.currentTarget.closest(".poster-card") ?? e.currentTarget;
                openFromEl(card);
              }}
            >
              <IconInfo size={16} bare />
            </button>
          </div>
        </div>
      </div>

      <div className="poster-card__caption">
        <div className="poster-card__title">{mainTitle}</div>
        {titleSubtitle && <div className="poster-card__subtitle">{titleSubtitle}</div>}
        <div className="poster-card__sub">
          {item.year ? <span>{item.year}</span> : null}
          {displayRating && ratingBadge ? (
            <span
              className="rating-chip"
              style={{
                background: ratingBadge.bg,
                borderColor: ratingBadge.border,
                color: ratingBadge.fg,
              }}
            >
              ★ {displayRating.toFixed(1)}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
});

interface ContinueCardProps {
  entry: ContinueWatchingItem;
  cardKey: string;
  isHidden?: boolean;
  cleanArt?: boolean;
  logoLang?: string;
  onResume: (entry: ContinueWatchingItem) => void;
  onOpenDetails: (kind: "movie" | "show", id: number, meta?: CardOpenMeta) => void;
  onRemove: (entry: ContinueWatchingItem) => void;
}

export const ContinueCard = memo(function ContinueCard({
  entry,
  cardKey,
  isHidden = false,
  cleanArt = true,
  logoLang,
  onResume,
  onOpenDetails,
  onRemove,
}: ContinueCardProps) {
  const { locale, t } = useI18n();
  const activeLogoLang = logoLang ?? locale;
  const [centering, setCentering] = useState(false);
  const timerRef = useRef<number | null>(null);
  const useEpisodeThumb = entry.ownerKind === "episode" && Boolean(entry.hasThumb);
  const cardSlot: "backdrop" | "landscape" =
    cleanArt && entry.hasBackdrop
      ? "backdrop"
      : entry.hasLandscape
        ? "landscape"
        : "backdrop";
  const src = useEpisodeThumb
    ? imageUrl("episode", entry.ownerId, "thumb", 480)
    : imageUrl(entry.kind, entry.mediaId, cardSlot, 480);
  const showCompactLogo = cleanArt && entry.hasLogo && (useEpisodeThumb || cardSlot === "backdrop");
  const displayTitle = resolveDisplayTitle(entry, locale);

  const subtitle =
    entry.ownerKind === "episode"
      ? `${t("common.seasonShort", { s: entry.seasonNumber ?? 0, e: entry.episodeNumber ?? 0 })} • ${entry.episodeTitle ?? ""}`
      : t("card.watchedPct", { pct: entry.percent });

  const isMorphed = isHidden;

  const handleSelect = (el: HTMLElement) => {
    if (timerRef.current) return;
    const delay = scrollCardIntoView(el);
    if (delay > 0) {
      setCentering(true);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCentering(false);
        onResume(entry);
      }, delay);
    } else {
      onResume(entry);
    }
  };

  return (
    <div
      className={`card-16x9 ${centering ? "card-16x9--centering" : ""} ${isMorphed ? "card--morphed-hidden" : ""}`}
      data-card-key={cardKey}
      role="button"
      tabIndex={0}
      onClick={(e) => handleSelect(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSelect(e.currentTarget);
        }
      }}
    >
      <div className="card-16x9__media">
        <img className="card-16x9__img" src={src} alt={displayTitle} loading="lazy" decoding="async" />
        <div className="card-16x9__scrim" />
        {showCompactLogo ? (
          <>
            <img
              className="card-16x9__logo card-16x9__logo--compact"
              src={imageUrl(entry.kind, entry.mediaId, "logo", 300, activeLogoLang)}
              alt={displayTitle}
              loading="lazy"
              decoding="async"
            />
            <span className="card-16x9__label">
              <small style={{ color: "#cfcfcf", fontWeight: 500 }}>{subtitle}</small>
            </span>
          </>
        ) : (
          <span className="card-16x9__label">
            {displayTitle}
            <br />
            <small style={{ color: "#cfcfcf", fontWeight: 500 }}>{subtitle}</small>
          </span>
        )}
        <div className="card-16x9__overlay">
          <div className="card-16x9__top-actions" style={{ justifyContent: "flex-end" }}>
            <button
              className="mini-btn"
              title={t("common.delete")}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(entry);
              }}
            >
              <IconClose size={14} />
            </button>
          </div>
          <div className="card-16x9__quick">
            <button
              className="mini-btn mini-btn--play"
              title={t("common.resume")}
              onClick={(e) => {
                e.stopPropagation();
                onResume(entry);
              }}
            >
              <IconPlay size={14} />
            </button>
            <button
              className="mini-btn"
              title={t("common.details")}
              onClick={(e) => {
                e.stopPropagation();
                const card = e.currentTarget.closest(".card-16x9") ?? e.currentTarget;
                onOpenDetails(entry.kind, entry.mediaId, {
                  originRect: captureRect(card),
                  cardKey,
                  cardSlot,
                });
              }}
            >
              <IconInfo size={16} bare />
            </button>
          </div>
        </div>
        <div className="card-progress">
          <div className="card-progress__bar" style={{ width: `${entry.percent}%` }} />
        </div>
      </div>
    </div>
  );
});
