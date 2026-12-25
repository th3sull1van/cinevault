/**
 * @module web/src/components/CatalogGrid
 * Responsive catalog grid preferring vertical 2:3 cover posters (`folder.jpg`)
 * with unobstructed artwork, caption below, and desktop hover quick-actions.
 * Opening any card expands into `DetailsModal`, which displays the 16:9 backdrop.
 */

import type { MediaItem } from "../../../shared/types";
import { imageUrl } from "../api";
import { useI18n } from "../i18n";
import { IconCheck, IconExternal, IconPlay, IconPlus } from "./Icons";
import type { CardOpenMeta } from "./MediaCard";

interface CatalogGridProps {
  title: string;
  items: MediaItem[];
  genres: string[];
  selectedGenre: string;
  sort: "recent" | "title" | "rating" | "year";
  hiddenCardKey?: string | null;
  cleanArt?: boolean;
  logoLang?: string;
  loading?: boolean;
  showFilters?: boolean;
  onGenreChange: (g: string) => void;
  onSortChange: (s: "recent" | "title" | "rating" | "year") => void;
  onPlay: (item: MediaItem, mode?: "default" | "native") => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onOpenDetails: (item: MediaItem, meta?: CardOpenMeta) => void;
}

export function CatalogGrid({
  title,
  items,
  genres,
  selectedGenre,
  sort,
  hiddenCardKey,
  loading = false,
  showFilters = true,
  onGenreChange,
  onSortChange,
  onPlay,
  onToggleWatchlist,
  onOpenDetails,
}: CatalogGridProps) {
  const { t } = useI18n();

  return (
    <main className="catalog">
      <div className="catalog__header">
        <h1 className="catalog__title">
          {title}{" "}
          {!loading && (
            <span style={{ fontSize: "0.95rem", color: "var(--text-muted)", fontWeight: 500 }}>
              ({items.length})
            </span>
          )}
        </h1>
        {showFilters && (
          <div className="catalog__controls">
            <select
              className="select-ctrl"
              value={selectedGenre}
              onChange={(e) => onGenreChange(e.target.value)}
            >
              <option value="">{t("catalog.allGenres")}</option>
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              className="select-ctrl"
              value={sort}
              onChange={(e) => onSortChange(e.target.value as "recent" | "title" | "rating" | "year")}
            >
              <option value="recent">{t("catalog.sortRecent")}</option>
              <option value="title">{t("catalog.sortTitle")}</option>
              <option value="rating">{t("catalog.sortRating")}</option>
              <option value="year">{t("catalog.sortYear")}</option>
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <div className="empty-state">{t("common.loading")}</div>
      ) : items.length === 0 ? (
        <div className="empty-state">{t("catalog.emptyDefault")}</div>
      ) : (
        <div className="poster-grid">
          {items.map((item) => {
            const cardKey = `grid-${item.kind}-${item.id}`;
            const isMorphed = hiddenCardKey === cardKey;
            const displayRating = item.imdbRating ?? item.rating;
            const coverSlot = item.hasPoster ? "poster" : item.hasBackdrop ? "backdrop" : null;
            const openFrom = (el: HTMLElement) => {
              const frame = el.querySelector(".poster-card__media") ?? el;
              const r = frame.getBoundingClientRect();
              onOpenDetails(item, {
                originRect: { left: r.left, top: r.top, width: r.width, height: r.height },
                cardKey,
                cardSlot: item.hasBackdrop ? "backdrop" : item.hasLandscape ? "landscape" : "poster",
                initialItem: item,
              });
            };
            return (
              <div
                key={`${item.kind}-${item.id}`}
                data-card-key={cardKey}
                className={`poster-card ${isMorphed ? "card--morphed-hidden" : ""}`}
                role="button"
                tabIndex={0}
                onClick={(e) => openFrom(e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openFrom(e.currentTarget);
                  }
                }}
              >
                <div className="poster-card__media">
                  {coverSlot ? (
                    <img
                      className="poster-card__img"
                      src={imageUrl(item.kind, item.id, coverSlot, coverSlot === "poster" ? 360 : 480)}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className="card-16x9__fallback">{item.title}</div>
                  )}

                  <div className="poster-card__overlay">
                    <div className="poster-card__top">
                      {displayRating ? (
                        <span className="card-16x9__meta">
                          <span className="meta-rating">★ {displayRating.toFixed(1)}</span>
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
                    </div>
                  </div>
                </div>

                <div className="poster-card__caption">
                  <div className="poster-card__title">{item.title}</div>
                  <div className="poster-card__sub">
                    {item.year ?? ""}
                    {displayRating ? `${item.year ? " • " : ""}★ ${displayRating.toFixed(1)}` : ""}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
