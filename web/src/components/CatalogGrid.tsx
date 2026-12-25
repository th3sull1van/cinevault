/**
 * @module web/src/components/CatalogGrid
 * Responsive catalog grid reusing the vertical 2:3 `MediaCard` cover component.
 * Opening any card expands into `DetailsModal`, which displays the 16:9 backdrop.
 */

import type { MediaItem } from "../../../shared/types";
import { useI18n } from "../i18n";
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
            return (
              <MediaCard
                key={`${item.kind}-${item.id}`}
                item={item}
                cardKey={cardKey}
                variant="grid"
                isHidden={hiddenCardKey === cardKey}
                onPlay={onPlay}
                onOpenDetails={onOpenDetails}
                onToggleWatchlist={onToggleWatchlist}
              />
            );
          })}
        </div>
      )}
    </main>
  );
}
