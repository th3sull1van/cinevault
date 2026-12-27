/**
 * @module web/src/components/CatalogGrid
 * Responsive catalog grid reusing the vertical 2:3 `MediaCard` cover component,
 * with a compact header sort pill and horizontal scrollable genre filter chips.
 */

import type { MediaItem } from "../../../shared/types";
import { useI18n } from "../i18n";
import { MediaCard, type CardOpenMeta } from "./MediaCard";
import { CatalogSkeleton } from "./ui";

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

  return (
    <main className="catalog">
      <div className="catalog__header">
        <h1 className="catalog__title">
          {title}
          {!loading && <span className="catalog__count">{items.length}</span>}
        </h1>
        {showFilters && (
          <label className="sort-pill">
            <svg
              className="sort-pill__icon"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6h18M7 12h10M10 18h4" />
            </svg>
            <select
              id="catalog-sort"
              name="sort"
              className="sort-pill__select"
              value={sort}
              onChange={(e) => onSortChange(e.target.value as "recent" | "title" | "rating" | "year")}
              aria-label={t("catalog.sortRecent")}
            >
              <option value="recent">{t("catalog.sortRecent")}</option>
              <option value="rating">{t("catalog.sortRating")}</option>
              <option value="year">{t("catalog.sortYear")}</option>
              <option value="title">{t("catalog.sortTitle")}</option>
            </select>
            <svg
              className="sort-pill__chevron"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </label>
        )}
      </div>

      {showFilters && genres.length > 0 && (
        <div className="genre-chips" role="tablist" aria-label={t("catalog.allGenres")}>
          <button
            type="button"
            role="tab"
            aria-selected={selectedGenre === ""}
            className={`genre-chip ${selectedGenre === "" ? "genre-chip--active" : ""}`}
            onClick={() => onGenreChange("")}
          >
            {t("catalog.allGenres")}
          </button>
          {genres.map((g) => {
            const active = selectedGenre === g;
            return (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={active}
                className={`genre-chip ${active ? "genre-chip--active" : ""}`}
                onClick={() => onGenreChange(active ? "" : g)}
              >
                {g}
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <CatalogSkeleton label={t("common.loading")} />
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
                cleanArt={cleanArt}
                logoLang={logoLang}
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
