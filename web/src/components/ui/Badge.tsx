/**
 * @module web/src/components/ui/Badge
 * Unified rectangular outlined badges for MPAA ratings, IMDb/TMDB/RT scores,
 * technical codecs, and language codes.
 */

import type { ReactNode } from "react";
import { formatVoteCount } from "../../lib/externalLinks";
import { formatMpaaBadge } from "../../lib/format";
import { LogoImdb, LogoRottenTomatoes, LogoTmdb } from "../Icons";

export function MpaaBadgePill({
  rating,
  small = false,
}: {
  rating: string | null | undefined;
  small?: boolean;
}) {
  const badge = formatMpaaBadge(rating);
  if (!badge) return null;
  return (
    <span
      className={`mpaa-badge ${small ? "mpaa-badge--sm" : ""}`}
      style={{ background: badge.bg, borderColor: badge.border, color: badge.fg }}
    >
      {badge.label}
    </span>
  );
}

export function ImdbRatingPill({
  score,
  votes,
  href,
  title,
}: {
  score?: number | null;
  votes?: number | null;
  href?: string | null;
  title?: string;
}) {
  if (!score && !href) return null;
  const content = (
    <>
      <LogoImdb height={16} />
      {score ? <strong>{score.toFixed(1)}</strong> : null}
      {votes ? <small className="rating-pill__votes">({formatVoteCount(votes)})</small> : null}
    </>
  );
  return href ? (
    <a
      className="rating-pill rating-pill--imdb"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
    >
      {content}
    </a>
  ) : (
    <span className="rating-pill rating-pill--imdb">{content}</span>
  );
}

export function TmdbRatingPill({
  score,
  href,
  title,
}: {
  score?: number | null;
  href?: string | null;
  title?: string;
}) {
  if (!score && !href) return null;
  const content = (
    <>
      <LogoTmdb height={10} />
      {score ? <strong>{score.toFixed(1)}</strong> : null}
    </>
  );
  return href ? (
    <a
      className="rating-pill rating-pill--tmdb"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
    >
      {content}
    </a>
  ) : (
    <span className="rating-pill rating-pill--tmdb">{content}</span>
  );
}

export function RottenTomatoesPill({
  pct,
  href,
  title,
}: {
  pct: number | null;
  href?: string | null;
  title?: string;
}) {
  if (pct === null) return null;
  const fresh = pct >= 60;
  const cls = `rating-pill ${fresh ? "rating-pill--rt-fresh" : "rating-pill--rt-rotten"}`;
  const content = (
    <>
      <LogoRottenTomatoes fresh={fresh} height={15} />
      <strong>{pct}%</strong>
    </>
  );
  return href ? (
    <a className={cls} href={href} target="_blank" rel="noopener noreferrer" title={title}>
      {content}
    </a>
  ) : (
    <span className={cls}>{content}</span>
  );
}

export function TechBadge({
  warn = false,
  children,
}: {
  warn?: boolean;
  children: ReactNode;
}) {
  return <span className={`tech-badge ${warn ? "tech-badge--warn" : ""}`}>{children}</span>;
}

export function CodeTag({ children }: { children: ReactNode }) {
  return <code className="detail-titles__code">{children}</code>;
}
