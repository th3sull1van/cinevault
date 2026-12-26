/**
 * @module web/src/components/TmdbIdentifyModal
 * Interactive TMDB search modal with one-click metadata, artwork, and optional local NFO updates.
 */

import { useState } from "react";
import type { MediaDetail, TmdbSearchResult } from "../../../shared/types";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatRatingBadge } from "../lib/format";
import { useBodyScrollLock } from "../lib/scrollLock";
import { IconClose, LogoTmdb } from "./Icons";

interface TmdbIdentifyModalProps {
  media: MediaDetail;
  onClose: () => void;
  onApplied: (updated: MediaDetail) => void;
  onToast: (msg: string) => void;
}

export function TmdbIdentifyModal({ media, onClose, onApplied, onToast }: TmdbIdentifyModalProps) {
  const { t } = useI18n();
  useBodyScrollLock();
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
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 80 }}>
      <div
        className="modal-panel modal-panel--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tmdb-identify-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <button className="modal-close" onClick={onClose} aria-label={t("common.close")}>
          <IconClose />
        </button>
        <div className="modal-header">
          <h2 id="tmdb-identify-title" className="brand-heading">
            <LogoTmdb height={14} /> <span>{t("tmdb.identifyHeading")}</span>
          </h2>
        </div>

        <div className="modal-body">
          <form className="tmdb-search-form" onSubmit={runSearch}>
            <div className="field" style={{ flex: 1, minWidth: 180 }}>
              <label htmlFor="tmdb-query">{t("tmdb.queryLabel")}</label>
              <input id="tmdb-query" name="query" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("tmdb.queryPlaceholder")} autoFocus />
            </div>
            <div className="field" style={{ width: 96 }}>
              <label htmlFor="tmdb-year">{t("tmdb.yearLabel")}</label>
              <input id="tmdb-year" name="year" value={year} onChange={(e) => setYear(e.target.value)} placeholder={t("tmdb.yearPlaceholder")} />
            </div>
            <button type="submit" className="btn btn--accent" disabled={searching}>
              {searching ? t("common.searching") : t("common.search")}
            </button>
          </form>

          {error && <div style={{ color: "#fca5a5", fontSize: "0.88rem" }}>{error}</div>}

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {results.map((r) => (
              <div key={r.tmdbId} className="tmdb-result">
                {r.posterUrl ? <img src={r.posterUrl} alt={r.title} /> : <div style={{ width: 68, height: 102, background: "#222", borderRadius: 5 }} />}
                <div>
                  <strong>
                    {r.title} {r.year ? `(${r.year})` : ""}
                  </strong>
                  {(() => {
                    const rb = formatRatingBadge(r.rating);
                    return r.rating && rb ? (
                      <span
                        className="rating-chip"
                        style={{
                          marginLeft: 8,
                          background: rb.bg,
                          borderColor: rb.border,
                          color: rb.fg,
                        }}
                      >
                        ★ {r.rating.toFixed(1)}
                      </span>
                    ) : null;
                  })()}
                  {r.originalTitle && r.originalTitle !== r.title && (
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{r.originalTitle}</div>
                  )}
                  <p>{r.overview || ""}</p>
                </div>
                <button
                  className="btn btn--play btn--sm"
                  disabled={applyingId !== null}
                  onClick={() => apply(r.tmdbId)}
                >
                  {applyingId === r.tmdbId ? t("tmdb.applying") : t("common.apply")}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default TmdbIdentifyModal;
