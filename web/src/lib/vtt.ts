/**
 * @module web/src/lib/vtt
 * Lightweight WebVTT parser, O(log n) binary search for active cues with `syncOffset`,
 * and safe HTML sanitization for the Netflix-style subtitle renderer.
 */

export interface VttCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const m = raw.trim().match(/^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!m) return Number.NaN;
  const hh = m[1] ? Number.parseInt(m[1], 10) : 0;
  const mm = Number.parseInt(m[2]!, 10);
  const ss = Number.parseInt(m[3]!, 10);
  const ms = Number.parseInt(m[4]!.padEnd(3, "0").slice(0, 3), 10);
  return hh * 3600 + mm * 60 + ss + ms / 1000;
}

/** Parses a WebVTT file into an ordered list of cues. */
export function parseVtt(vtt: string): VttCue[] {
  const normalized = vtt.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const cues: VttCue[] = [];

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed || trimmed.startsWith("WEBVTT") || trimmed.startsWith("NOTE") || trimmed.startsWith("STYLE")) {
      continue;
    }
    const lines = trimmed.split("\n");
    let timeIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 2); i++) {
      if (lines[i]!.includes("-->")) {
        timeIdx = i;
        break;
      }
    }
    if (timeIdx === -1) continue;
    const [startRaw, rest] = lines[timeIdx]!.split("-->");
    const endRaw = rest?.trim().split(/\s+/)[0] ?? "";
    const start = parseTimestamp(startRaw ?? "");
    const end = parseTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const text = lines.slice(timeIdx + 1).join("\n").trim();
    if (!text) continue;
    cues.push({ start, end, text });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/**
 * Returns active cues for `currentTimeSec` with `syncOffsetSec` applied
 * (positive delays subtitles; negative advances them). Uses O(log n) binary search.
 */
export function findActiveCues(
  cues: VttCue[],
  currentTimeSec: number,
  syncOffsetSec: number,
): VttCue[] {
  if (cues.length === 0) return [];
  const t = currentTimeSec - syncOffsetSec;

  // Find the first index with start > t
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid]!.start <= t) lo = mid + 1;
    else hi = mid;
  }

  const active: VttCue[] = [];
  // Scan back a few cues to handle overlapping simultaneous lines
  for (let i = lo - 1; i >= 0; i--) {
    const cue = cues[i]!;
    if (cue.end >= t) {
      active.push(cue);
    } else if (t - cue.start > 30) {
      break;
    }
  }
  active.reverse();
  return active;
}

/** Sanitiza HTML de cue preservando apenas `<i>`, `<b>`, `<u>` e quebras de linha. */
export function sanitizeCueHtml(raw: string): string {
  const safe = raw.replace(/<\/?([a-zA-Z0-9]+)(?:\s[^>]*)?>/g, (full, tag: string) => {
    const lower = tag.toLowerCase();
    if (lower === "i" || lower === "b" || lower === "u") {
      return full.startsWith("</") ? `</${lower}>` : `<${lower}>`;
    }
    return "";
  });
  return safe.replace(/\n/g, "<br />").trim();
}
