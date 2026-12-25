/**
 * @module server/src/subtitles
 * Lightweight subtitle engine: UTF-8/Windows-1252 decoding, language detection,
 * fast `.srt`/`.ass`/`.ssa` -> WebVTT conversion, and on-demand MKV extraction via ffmpeg.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SubtitleTrack } from "../../shared/types";

const utf8Fatal = new TextDecoder("utf-8", { fatal: true });
const win1252 = new TextDecoder("windows-1252");

export interface DetectedLang {
  language: string;
  label: string;
  isDefault: boolean;
}

const LANG_PATTERNS: Array<{ match: RegExp; result: DetectedLang }> = [
  { match: /\.(pob|pt-br|ptbr|pt_br|br)\./i, result: { language: "pt-BR", label: "Portuguese (BR)", isDefault: false } },
  { match: /\.(por|pt|pt-pt)\./i, result: { language: "pt", label: "Portuguese", isDefault: false } },
  { match: /\.(eng|en|en-us|en-gb)\./i, result: { language: "en", label: "English", isDefault: true } },
  { match: /\.(spa|es|es-es|es-419)\./i, result: { language: "es", label: "Spanish", isDefault: false } },
  { match: /\.(jpn|ja)\./i, result: { language: "ja", label: "Japanese", isDefault: false } },
  { match: /\.(fre|fra|fr)\./i, result: { language: "fr", label: "French", isDefault: false } },
];

/** Decodes bytes trying strict UTF-8 first, falling back to Windows-1252. */
export function decodeSubtitleBytes(bytes: Uint8Array): string {
  // Strip UTF-8 BOM if present
  const slice =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? bytes.subarray(3)
      : bytes;
  try {
    return utf8Fatal.decode(slice);
  } catch {
    return win1252.decode(slice);
  }
}

/** Detects subtitle language and default flag from filename. */
export function detectSubtitleLanguage(filename: string): DetectedLang {
  for (const entry of LANG_PATTERNS) {
    if (entry.match.test(filename)) return { ...entry.result };
  }
  return { language: "und", label: "External Subtitle", isDefault: false };
}

/** Sanitizes cue text keeping only `<i>`, `<b>`, `<u>`, and line breaks. */
function sanitizeCueText(text: string): string {
  return text.replace(/<\/?([a-zA-Z0-9]+)(?:\s[^>]*)?>/g, (full, tag: string) => {
    const lower = tag.toLowerCase();
    if (lower === "i" || lower === "b" || lower === "u") {
      return full.startsWith("</") ? `</${lower}>` : `<${lower}>`;
    }
    return "";
  });
}

/** Converts SRT subtitles to WebVTT preserving accents and basic formatting. */
export function srtToVtt(srt: string): string {
  const normalized = srt.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const out: string[] = ["WEBVTT", ""];

  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (lines.length === 0) continue;

    let timeIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 2); i++) {
      if (lines[i]!.includes("-->")) {
        timeIdx = i;
        break;
      }
    }
    if (timeIdx === -1) continue;

    const timing = lines[timeIdx]!.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
    const text = sanitizeCueText(lines.slice(timeIdx + 1).join("\n").trim());
    if (!text) continue;

    out.push(timing, text, "");
  }

  return out.join("\n");
}

function normalizeAssTimestamp(ts: string): string | null {
  const m = ts.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!m) return null;
  const hh = m[1]!.padStart(2, "0");
  const mm = m[2]!;
  const ss = m[3]!;
  const frac = m[4]!.padEnd(3, "0").slice(0, 3);
  return `${hh}:${mm}:${ss}.${frac}`;
}

function convertAssText(raw: string): string {
  // Descarta desenhos vetoriais (\p1, \p2, ...)
  if (/\{\\[^}]*\\p[1-9]\d*/.test(raw) || /\{\\p[1-9]\d*/.test(raw)) {
    return "";
  }

  let italicOpen = false;
  let boldOpen = false;

  const stripped = raw.replace(/\{([^}]*)\}/g, (_full, tags: string) => {
    let replacement = "";
    if (/\\i1\b/.test(tags) && !italicOpen) {
      italicOpen = true;
      replacement += "<i>";
    } else if (/\\i0\b/.test(tags) && italicOpen) {
      italicOpen = false;
      replacement += "</i>";
    }
    if (/\\b1\b/.test(tags) && !boldOpen) {
      boldOpen = true;
      replacement += "<b>";
    } else if (/\\b0\b/.test(tags) && boldOpen) {
      boldOpen = false;
      replacement += "</b>";
    }
    return replacement;
  });

  let text = stripped
    .replace(/\\N/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\h/g, " ");

  if (italicOpen) text += "</i>";
  if (boldOpen) text += "</b>";

  // Remove tags vazias tipo <i></i>
  text = text.replace(/<i>\s*<\/i>/g, "").replace(/<b>\s*<\/b>/g, "");
  return sanitizeCueText(text.trim());
}

/** Converts ASS/SSA subtitles to unified Netflix-style WebVTT. */
export function assToVtt(ass: string): string {
  const lines = ass.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = ["WEBVTT", ""];

  let inEvents = false;
  let startCol = 1;
  let endCol = 2;
  let textCol = 9;
  let fieldCount = 10;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      inEvents = trimmed.toLowerCase() === "[events]";
      continue;
    }
    if (!inEvents) continue;

    if (trimmed.startsWith("Format:")) {
      const cols = trimmed
        .slice("Format:".length)
        .split(",")
        .map((c) => c.trim().toLowerCase());
      const s = cols.indexOf("start");
      const e = cols.indexOf("end");
      const t = cols.indexOf("text");
      if (s !== -1) startCol = s;
      if (e !== -1) endCol = e;
      if (t !== -1) textCol = t;
      fieldCount = cols.length;
      continue;
    }

    if (!trimmed.startsWith("Dialogue:")) continue;
    const payload = trimmed.slice("Dialogue:".length).trimStart();

    // Split only (fieldCount - 1) commas to preserve commas inside dialogue text
    const parts: string[] = [];
    let cursor = 0;
    for (let i = 0; i < fieldCount - 1; i++) {
      const comma = payload.indexOf(",", cursor);
      if (comma === -1) break;
      parts.push(payload.slice(cursor, comma));
      cursor = comma + 1;
    }
    parts.push(payload.slice(cursor));

    if (parts.length <= Math.max(startCol, endCol, textCol)) continue;

    const start = normalizeAssTimestamp(parts[startCol] ?? "");
    const end = normalizeAssTimestamp(parts[endCol] ?? "");
    if (!start || !end) continue;

    const text = convertAssText(parts[textCol] ?? "");
    if (!text) continue;

    out.push(`${start} --> ${end}`, text, "");
  }

  return out.join("\n");
}

function ensureVttHeader(raw: string): string {
  const clean = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return clean.trimStart().startsWith("WEBVTT") ? clean : `WEBVTT\n\n${clean}`;
}

const inflightExtractions = new Map<string, Promise<string>>();

/**
 * Resolves WebVTT content for a subtitle track (external or embedded in MKV).
 * Embedded subtitles are extracted once via ffmpeg and cached in `cacheDir`.
 */
export async function getSubtitleVtt(
  track: SubtitleTrack,
  ownerVideoPath: string | null,
  cacheDir: string,
): Promise<string> {
  if (track.source === "external") {
    if (!track.filePath || !existsSync(track.filePath)) {
      throw new Error("Subtitle file not found.");
    }
    const raw = decodeSubtitleBytes(new Uint8Array(readFileSync(track.filePath)));
    const fmt = track.format.toLowerCase();
    if (fmt === "ass" || fmt === "ssa") return assToVtt(raw);
    if (fmt === "vtt") return ensureVttHeader(raw);
    return srtToVtt(raw);
  }

  if (!ownerVideoPath || track.streamIndex === null) {
    throw new Error("Invalid source video for embedded subtitle.");
  }

  mkdirSync(cacheDir, { recursive: true });
  const hash = Bun.hash(`${ownerVideoPath}:${track.streamIndex}`).toString(16);
  const cacheFile = join(cacheDir, `${hash}.vtt`);
  if (existsSync(cacheFile)) {
    return readFileSync(cacheFile, "utf8");
  }

  const existing = inflightExtractions.get(cacheFile);
  if (existing) return existing;

  const job = (async () => {
    const proc = Bun.spawn(
      ["ffmpeg", "-y", "-v", "error", "-i", ownerVideoPath, "-map", `0:${track.streamIndex}`, "-f", "webvtt", cacheFile],
      { stdout: "ignore", stderr: "pipe" },
    );
    const code = await proc.exited;
    if (code !== 0 || !existsSync(cacheFile)) {
      const err = await new Response(proc.stderr).text();
      throw new Error(`Failed to extract embedded subtitle: ${err.trim() || code}`);
    }
    const vtt = ensureVttHeader(readFileSync(cacheFile, "utf8"));
    writeFileSync(cacheFile, vtt, "utf8");
    return vtt;
  })();

  inflightExtractions.set(cacheFile, job);
  try {
    return await job;
  } finally {
    inflightExtractions.delete(cacheFile);
  }
}
