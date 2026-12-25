/**
 * @module web/src/components/CatalogGrid
 * Responsive catalog grid for Movies, TV Shows, My List, and Search.
 * Uses Clean Art 16:9 backdrop + localized UI logo cards when `cleanArt` is enabled,
 * or classic vertical 2:3 posters (`folder.jpg`) when disabled.
 */

import type { MediaItem } from "../../../shared/types";
import { imageUrl } from "../api";
import { useI18n } from "../i18n";
import { selectCatalogGridMode } from "../lib/artwork";
import { MediaCard, type CardOpenMeta } from "./MediaCard";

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
  cleanArt = true,
  logoLang,
  loading = false,
  showFilters = true,
  onGenreChange,
  onSortChange,
  onPlay,
  onToggleWatchlist,
  onOpenDetails,
}: CatalogGridProps) {
  const { t } = useI18n();
  const gridMode = selectCatalogGridMode(cleanArt);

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
      ) : gridMode === "clean-16x9" ? (
        <div className="catalog-grid--clean">
          {items.map((item) => {
            const cardKey = `grid-${item.kind}-${item.id}`;
            return (
              <MediaCard
                key={`${item.kind}-${item.id}`}
                item={item}
                cardKey={cardKey}
                isHidden={hiddenCardKey === cardKey}
                cleanArt={true}
                logoLang={logoLang}
                onPlay={onPlay}
                onOpenDetails={onOpenDetails}
                onToggleWatchlist={onToggleWatchlist}
              />
            );
          })}
        </div>
      ) : (
        <div className="poster-grid">
          {items.map((item) => {
            const cardKey = `grid-${item.kind}-${item.id}`;
            const isMorphed = hiddenCardKey === cardKey;
            const openFrom = (el: HTMLElement) => {
              const r = el.getBoundingClientRect();
              onOpenDetails(item, {
                originRect: { left: r.left, top: r.top, width: r.width, height: r.height },
                cardKey,
                cardSlot: "poster",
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
                {item.hasPoster ? (
                  <img
                    className="poster-card__img"
                    src={imageUrl(item.kind, item.id, "poster", 360)}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="card-16x9__fallback">{item.title}</div>
                )}
                <div className="poster-card__footer">
                  <div className="poster-card__title">{item.title}</div>
                  <div className="poster-card__sub">
                    {item.year ?? ""}
                    {(item.imdbRating ?? item.rating) ? ` • ★ ${(item.imdbRating ?? item.rating)!.toFixed(1)}` : ""}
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
