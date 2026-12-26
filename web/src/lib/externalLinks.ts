/**
 * @module web/src/lib/externalLinks
 * Pure builders for official IMDb and TMDB page URLs plus compact vote-count formatting.
 */

import type { MediaKind } from "../../../shared/types";

const IMDB_ID_RE = /^tt\d+$/i;
const TMDB_ID_RE = /^\d+$/;

/** Builds a canonical IMDb title page URL, or `null` if the ID is invalid. */
export function buildImdbUrl(imdbId: string | null | undefined): string | null {
  const clean = imdbId?.trim() ?? "";
  if (!IMDB_ID_RE.test(clean)) return null;
  return `https://www.imdb.com/title/${clean.toLowerCase()}/`;
}

/** Builds a canonical TMDB movie or TV show page URL, or `null` if the ID is invalid. */
export function buildTmdbUrl(
  kind: MediaKind,
  tmdbId: string | null | undefined,
): string | null {
  const clean = tmdbId?.trim() ?? "";
  if (!TMDB_ID_RE.test(clean)) return null;
  return `https://www.themoviedb.org/${kind === "movie" ? "movie" : "tv"}/${clean}`;
}

/** Builds a Rotten Tomatoes search URL for the given title, or `null` if empty. */
export function buildRottenTomatoesUrl(title: string | null | undefined): string | null {
  const clean = title?.trim() ?? "";
  if (!clean) return null;
  return `https://www.rottentomatoes.com/search?search=${encodeURIComponent(clean)}`;
}

/** Formats vote counts compactly (`2612345` -> `"2.6M"`, `163332` -> `"163K"`, `4586` -> `"4.6K"`). */
export function formatVoteCount(votes: number | null | undefined): string {
  if (!votes || !Number.isFinite(votes) || votes <= 0) return "";
  if (votes >= 1_000_000) {
    const val = votes / 1_000_000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (votes >= 1_000) {
    const val = votes / 1_000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(1).replace(/\.0$/, "")}K`;
  }
  return String(Math.round(votes));
}
