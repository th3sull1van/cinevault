/**
 * @module web/src/lib/format
 * Pure formatting helpers: Brazilian content rating badges, durations, timestamps, and progress.
 */

export interface MpaaBadge {
  label: string;
  bg: string;
  border: string;
  fg: string;
}

const BR_RATING_COLORS: Record<string, MpaaBadge> = {
  L: { label: "L", bg: "rgba(12, 159, 73, 0.16)", border: "#16B857", fg: "#4ADE80" },
  "10": { label: "10", bg: "rgba(0, 149, 217, 0.16)", border: "#0EA5E9", fg: "#38BDF8" },
  "12": { label: "12", bg: "rgba(244, 194, 13, 0.16)", border: "#F4C20D", fg: "#FDE047" },
  "14": { label: "14", bg: "rgba(247, 127, 0, 0.16)", border: "#F97316", fg: "#FB923C" },
  "16": { label: "16", bg: "rgba(229, 9, 20, 0.16)", border: "#EF4444", fg: "#F87171" },
  "18": { label: "18", bg: "rgba(10, 10, 12, 0.85)", border: "#A1A1AA", fg: "#FFFFFF" },
};

/** Converts `BR-16`, `16`, `BR-L`, `LIVRE`, etc. into an outlined color-coded rating badge. */
export function formatMpaaBadge(raw: string | null | undefined): MpaaBadge | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/^BR[-_\s]*/i, "");
  const normalized = cleaned === "LIVRE" ? "L" : cleaned;
  if (BR_RATING_COLORS[normalized]) return BR_RATING_COLORS[normalized]!;
  return {
    label: raw.trim().toUpperCase(),
    bg: "rgba(255, 255, 255, 0.08)",
    border: "rgba(255, 255, 255, 0.36)",
    fg: "#F4F4F5",
  };
}

export interface RatingBadge {
  bg: string;
  border: string;
  fg: string;
}

/** Returns a dark translucent + colored-border badge palette for a 10- or 100-point rating. */
export function formatRatingBadge(
  score: number | null | undefined,
  scale: 10 | 100 = 10,
): RatingBadge | null {
  if (!score || !Number.isFinite(score) || score <= 0) return null;
  const pct = scale === 100 ? score : score * 10;
  if (pct >= 75) {
    return { bg: "rgba(22, 184, 87, 0.16)", border: "#16B857", fg: "#4ADE80" };
  }
  if (pct >= 60) {
    return { bg: "rgba(244, 194, 13, 0.16)", border: "#EAB308", fg: "#FDE047" };
  }
  if (pct >= 45) {
    return { bg: "rgba(247, 127, 0, 0.16)", border: "#F97316", fg: "#FB923C" };
  }
  return { bg: "rgba(229, 9, 20, 0.16)", border: "#EF4444", fg: "#F87171" };
}

/** Formats duration in minutes (`114` -> `"1h 54m"`). */
export function formatDurationMin(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "";
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/** Formats player timestamp in seconds (`65` -> `"01:05"`, `3725` -> `"1:02:05"`). */
export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Computes a safe integer progress percentage between 0 and 100. */
export function progressPercent(pos: number, dur: number): number {
  if (!Number.isFinite(pos) || !Number.isFinite(dur) || dur <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((pos / dur) * 100)));
}

export interface SplitTitleResult {
  main: string;
  subtitle: string | null;
}

const SUBTITLE_SEPARATORS: RegExp[] = [
  /;\s+/,
  /:\s+/,
  /\s+[-–—]\s+/,
];

/**
 * Splits a media title into `{ main, subtitle }`, preferring semicolon (`; `),
 * then colon (`: `), over spaced dashes (` - ` / ` – ` / ` — `).
 * Preserves intra-word hyphens (e.g. `Spider-Man`) and time colons (e.g. `3:10 to Yuma`).
 */
export function splitMediaTitle(raw: string): SplitTitleResult {
  const clean = raw.trim();
  if (!clean) return { main: "", subtitle: null };

  for (const sep of SUBTITLE_SEPARATORS) {
    const match = sep.exec(clean);
    if (!match || match.index <= 0) continue;
    const main = clean.slice(0, match.index).trim();
    const subtitle = clean.slice(match.index + match[0].length).trim();
    if (main && subtitle) {
      return { main, subtitle };
    }
  }

  return { main: clean, subtitle: null };
}

export interface SeasonSummaryLabels {
  oneSeason: string;
  manySeasons: (count: number) => string;
  specials: string;
}

/**
 * Formats a show's season summary distinguishing regular seasons (`seasonNumber > 0`)
 * from Specials (`seasonNumber === 0`), e.g. `"1 season • Specials"` or `"2 seasons"`.
 */
export function formatShowSeasonsSummary(
  seasons: ReadonlyArray<{ seasonNumber: number }>,
  labels: SeasonSummaryLabels,
): string {
  if (seasons.length === 0) return "";
  const regularCount = seasons.filter((s) => s.seasonNumber > 0).length;
  const hasSpecials = seasons.some((s) => s.seasonNumber === 0);
  const parts: string[] = [];
  if (regularCount === 1) parts.push(labels.oneSeason);
  else if (regularCount > 1) parts.push(labels.manySeasons(regularCount));
  if (hasSpecials) parts.push(labels.specials);
  return parts.join(" • ");
}
