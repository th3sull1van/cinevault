/**
 * @module web/src/lib/format
 * Pure formatting helpers: Brazilian content rating badges, durations, timestamps, and progress.
 */

export interface MpaaBadge {
  label: string;
  bg: string;
  fg: string;
}

const BR_RATING_COLORS: Record<string, MpaaBadge> = {
  L: { label: "L", bg: "#0C9F49", fg: "#FFFFFF" },
  "10": { label: "10", bg: "#0077B6", fg: "#FFFFFF" },
  "12": { label: "12", bg: "#F4C20D", fg: "#141414" },
  "14": { label: "14", bg: "#F77F00", fg: "#FFFFFF" },
  "16": { label: "16", bg: "#D62828", fg: "#FFFFFF" },
  "18": { label: "18", bg: "#111111", fg: "#FFFFFF" },
};

/** Converts `BR-16`, `16`, `BR-L`, etc. into the official color-coded rating badge. */
export function formatMpaaBadge(raw: string | null | undefined): MpaaBadge | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/^BR[-_\s]*/i, "");
  if (BR_RATING_COLORS[cleaned]) return BR_RATING_COLORS[cleaned]!;
  return { label: raw.trim().toUpperCase(), bg: "#333333", fg: "#FFFFFF" };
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
