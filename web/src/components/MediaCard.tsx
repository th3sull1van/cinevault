/**
 * @module web/src/components/MediaCard
 * 16:9 cards (`landscape.jpg`) with automatic carousel centering and
 * shared-element physical morph support when expanding into `DetailsModal`.
 */

import { memo, useRef, useState } from "react";
import type { ContinueWatchingItem, MediaItem } from "../../../shared/types";
import { imageUrl } from "../api";
import { useI18n } from "../i18n";
import { scrollCardToCenter } from "../lib/carousel";
import type { RectBox } from "../lib/motion";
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
  hiddenCardKey?: string | null;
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
  hiddenCardKey,
  onPlay,
  onOpenDetails,
  onToggleWatchlist,
}: MediaCardProps) {
  const { t } = useI18n();
  const [centering, setCentering] = useState(false);
  const timerRef = useRef<number | null>(null);
  const hasArt = item.hasLandscape || item.hasBackdrop;
  const imgSlot = item.hasLandscape ? "landscape" : "backdrop";
  const isMorphed = hiddenCardKey === cardKey;

  const openFromEl = (el: Element) => {
    onOpenDetails(item, {
      originRect: captureRect(el),
      cardKey,
      cardSlot: imgSlot,
      initialItem: item,
    });
  };

  const handleSelect = (el: HTMLElement) => {
    if (timerRef.current) return;
    const delay = scrollCardToCenter(el);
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
        {hasArt ? (
          <img
            className="card-16x9__img"
            src={imageUrl(item.kind, item.id, imgSlot, 480)}
            alt={item.title}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="card-16x9__fallback">{item.title}</div>
        )}
        <div className="card-16x9__scrim" />

        {hasArt && !item.hasLandscape && item.hasLogo ? (
          <img
            className="card-16x9__logo"
            src={imageUrl(item.kind, item.id, "logo", 300)}
            alt=""
            loading="lazy"
          />
        ) : (
          <span className="card-16x9__label">{item.title}</span>
        )}

        <div className="card-16x9__overlay">
          <div className="card-16x9__top-actions">
            <span className="card-16x9__meta">
              {item.rating ? <span className="meta-rating">★ {item.rating.toFixed(1)}</span> : null}
              {item.year ? <span>{item.year}</span> : null}
            </span>
            <button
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
          <div className="card-16x9__quick">
            <button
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
              className="mini-btn"
              title={t("common.details")}
              onClick={(e) => {
                e.stopPropagation();
                const card = e.currentTarget.closest(".card-16x9") ?? e.currentTarget;
                openFromEl(card);
              }}
            >
              <IconInfo size={16} bare />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

interface ContinueCardProps {
  entry: ContinueWatchingItem;
  cardKey: string;
  hiddenCardKey?: string | null;
  onResume: (entry: ContinueWatchingItem) => void;
  onOpenDetails: (kind: "movie" | "show", id: number, meta?: CardOpenMeta) => void;
  onRemove: (entry: ContinueWatchingItem) => void;
}

export const ContinueCard = memo(function ContinueCard({
  entry,
  cardKey,
  hiddenCardKey,
  onResume,
  onOpenDetails,
  onRemove,
}: ContinueCardProps) {
  const { t } = useI18n();
  const [centering, setCentering] = useState(false);
  const timerRef = useRef<number | null>(null);
  const src =
    entry.ownerKind === "episode" && entry.hasThumb
      ? imageUrl("episode", entry.ownerId, "thumb", 480)
      : entry.hasLandscape
        ? imageUrl(entry.kind, entry.mediaId, "landscape", 480)
        : imageUrl(entry.kind, entry.mediaId, "backdrop", 480);

  const subtitle =
    entry.ownerKind === "episode"
      ? `${t("common.seasonShort", { s: entry.seasonNumber ?? 0, e: entry.episodeNumber ?? 0 })} • ${entry.episodeTitle ?? ""}`
      : t("card.watchedPct", { pct: entry.percent });

  const isMorphed = hiddenCardKey === cardKey;

  const handleSelect = (el: HTMLElement) => {
    if (timerRef.current) return;
    const delay = scrollCardToCenter(el);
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
        <img className="card-16x9__img" src={src} alt={entry.title} loading="lazy" decoding="async" />
        <div className="card-16x9__scrim" />
        <span className="card-16x9__label">
          {entry.title}
          <br />
          <small style={{ color: "#cfcfcf", fontWeight: 500 }}>{subtitle}</small>
        </span>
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
                  cardSlot: entry.hasLandscape ? "landscape" : "backdrop",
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
