/**
 * @module web/src/components/TmdbIdentifyModal
 * Interactive TMDB search modal with one-click metadata, artwork, and optional local NFO updates.
 */

import { useState } from "react";
import type { MediaDetail, TmdbSearchResult } from "../../../shared/types";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatRatingBadge } from "../lib/format";
import { LogoTmdb } from "./Icons";
import { ModalSheet } from "./ui";

interface TmdbIdentifyModalProps {
  media: MediaDetail;
  onClose: () => void;
  onApplied: (updated: MediaDetail) => void;
  onToast: (msg: string) => void;
}

export function TmdbIdentifyModal({ media, onClose, onApplied, onToast }: TmdbIdentifyModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState(media.originalTitle || media.title);
  const [year, setYear] = useState(media.year ? String(media.year) : "");
  const [results, setResults] = useState<TmdbSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const y = year.trim() ? Number.parseInt(year.trim(), 10) : null;
      const list = await api.tmdbSearch(media.kind, query.trim(), y);
      setResults(list);
      if (list.length === 0) setError(t("tmdb.noResults"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("tmdb.errorSearch"));
    } finally {
      setSearching(false);
    }
  };

  const apply = async (tmdbId: number) => {
    setApplyingId(tmdbId);
    setError(null);
    try {
      const updated = await api.tmdbApply(media.kind, media.id, tmdbId);
      onToast(t("tmdb.applied"));
      onApplied(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("tmdb.errorApply"));
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <ModalSheet
      title={t("tmdb.identifyHeading")}
      headerIcon={<LogoTmdb height={14} />}
      closeLabel={t("common.close")}
      onClose={onClose}
    >
      <form className="tmdb-search-form" onSubmit={runSearch}>
        <div className="field tmdb-search-form__query">
          <label htmlFor="tmdb-query">{t("tmdb.queryLabel")}</label>
          <input
            id="tmdb-query"
            name="query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("tmdb.queryPlaceholder")}
            autoFocus
          />
        </div>
        <div className="field tmdb-search-form__year">
          <label htmlFor="tmdb-year">{t("tmdb.yearLabel")}</label>
          <input
            id="tmdb-year"
            name="year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder={t("tmdb.yearPlaceholder")}
          />
        </div>
        <button type="submit" className="btn btn--accent" disabled={searching}>
          {searching ? t("common.searching") : t("common.search")}
        </button>
      </form>

      {error && <div className="tmdb-error">{error}</div>}

      <div className="tmdb-results">
        {results.map((r) => {
          const rb = formatRatingBadge(r.rating);
          return (
            <div key={r.tmdbId} className="tmdb-result">
              {r.posterUrl ? (
                <img src={r.posterUrl} alt={r.title} width={68} height={102} loading="lazy" />
              ) : (
                <div className="tmdb-result__placeholder" aria-hidden="true" />
              )}
              <div>
                <strong>
                  {r.title} {r.year ? `(${r.year})` : ""}
                </strong>
                {r.rating && rb ? (
                  <span
                    className="rating-chip tmdb-result__score"
                    style={{ background: rb.bg, borderColor: rb.border, color: rb.fg }}
                  >
                    ★ {r.rating.toFixed(1)}
                  </span>
                ) : null}
                {r.originalTitle && r.originalTitle !== r.title && (
                  <div className="tmdb-result__orig">{r.originalTitle}</div>
                )}
                <p>{r.overview || ""}</p>
              </div>
              <button
                type="button"
                className="btn btn--play btn--sm"
                disabled={applyingId !== null}
                onClick={() => apply(r.tmdbId)}
              >
                {applyingId === r.tmdbId ? t("tmdb.applying") : t("common.apply")}
              </button>
            </div>
          );
        })}
      </div>
    </ModalSheet>
  );
}

export default TmdbIdentifyModal;
