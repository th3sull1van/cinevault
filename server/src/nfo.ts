/**
 * @module server/src/nfo
 * Zero-dependency XML NFO parser and writer compatible with Jellyfin and Kodi.
 * Supports `movie.nfo`, `tvshow.nfo`, `season.nfo`, and `<episode>.nfo` with UTF-8,
 * XML entities, CDATA, and tolerance for incomplete/malformed XML.
 */

import type { CastMember } from "../../shared/types";
import { normalizeLogoLang } from "./images";

export interface ParsedMediaNfo {
  title: string | null;
  originalTitle: string | null;
  localizedTitles: Record<string, string>;
  year: number | null;
  tagline: string | null;
  plot: string | null;
  rating: number | null;
  criticRating: number | null;
  mpaa: string | null;
  runtimeMin: number | null;
  premiered: string | null;
  genres: string[];
  tags: string[];
  directors: string[];
  studios: string[];
  cast: CastMember[];
  tmdbId: string | null;
  imdbId: string | null;
  imdbRating: number | null;
  imdbVotes: number | null;
  tvdbId: string | null;
  collectionId: string | null;
  trailerYoutubeId: string | null;
  dateAdded: string | null;
}

export interface ParsedSeasonNfo {
  title: string | null;
  plot: string | null;
  year: number | null;
  tmdbId: string | null;
  tvdbId: string | null;
}

export interface ParsedEpisodeNfo {
  title: string | null;
  plot: string | null;
  rating: number | null;
  runtimeMin: number | null;
  airDate: string | null;
  tmdbId: string | null;
  imdbId: string | null;
  tvdbId: string | null;
}

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const firstTagRegexCache = new Map<string, RegExp>();
const allTagRegexCache = new Map<string, RegExp>();
const uniqueIdRegexCache = new Map<string, RegExp>();
const ACTOR_BLOCK_RE = /<actor(?:\s[^>/]*)?>([\s\S]*?)<\/actor>/gi;
const YOUTUBE_ID_RE = /(?:video_id=|v=|youtu\.be\/|\/embed\/)([A-Za-z0-9_-]{11})/;
const ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g;
const CDATA_RE = /<!\[CDATA\[([\s\S]*?)\]\]>/g;

/** Decodes named and numeric XML entities and unwraps CDATA blocks. */
function decodeXmlText(raw: string): string {
  if (!raw) return "";
  const cleaned = raw.includes("<![CDATA[") ? raw.replace(CDATA_RE, "$1") : raw;
  if (!cleaned.includes("&")) return cleaned.trim();
  return cleaned
    .replace(ENTITY_RE, (match, ent: string) => {
      if (ent.startsWith("#x") || ent.startsWith("#X")) {
        const code = Number.parseInt(ent.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (ent.startsWith("#")) {
        const code = Number.parseInt(ent.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITY_MAP[ent] ?? match;
    })
    .trim();
}

/** Escapes special characters for safe UTF-8 XML generation. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getTagValues(xml: string, tag: string): string[] {
  let re = allTagRegexCache.get(tag);
  if (!re) {
    re = new RegExp(`<${tag}(?:\\s[^>/]*)?(?<!/)>([\\s\\S]*?)</${tag}>`, "gi");
    allTagRegexCache.set(tag, re);
  }
  re.lastIndex = 0;
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const text = decodeXmlText(match[1] ?? "");
    if (text.length > 0) values.push(text);
  }
  return values;
}

function getFirstTag(xml: string, tag: string): string | null {
  let re = firstTagRegexCache.get(tag);
  if (!re) {
    re = new RegExp(`<${tag}(?:\\s[^>/]*)?(?<!/)>([\\s\\S]*?)</${tag}>`, "i");
    firstTagRegexCache.set(tag, re);
  }
  const match = re.exec(xml);
  if (!match) return null;
  const text = decodeXmlText(match[1] ?? "");
  return text.length > 0 ? text : null;
}

function getUniqueId(xml: string, idType: string): string | null {
  let re = uniqueIdRegexCache.get(idType);
  if (!re) {
    re = new RegExp(
      `<uniqueid\\b[^>]*\\btype=["']${idType}["'][^>]*>([\\s\\S]*?)</uniqueid>`,
      "i",
    );
    uniqueIdRegexCache.set(idType, re);
  }
  const match = re.exec(xml);
  if (!match) return null;
  const text = decodeXmlText(match[1] ?? "");
  return text.length > 0 ? text : null;
}

function parseNumber(val: string | null): number | null {
  if (!val) return null;
  const n = Number.parseFloat(val);
  return Number.isFinite(n) ? n : null;
}

function parseIntSafe(val: string | null): number | null {
  if (!val) return null;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

function extractYoutubeId(trailerRaw: string | null): string | null {
  if (!trailerRaw) return null;
  const match = YOUTUBE_ID_RE.exec(trailerRaw);
  return match?.[1] ?? null;
}

function parseCast(xml: string, limit = 15): CastMember[] {
  ACTOR_BLOCK_RE.lastIndex = 0;
  const actors: Array<{ name: string; role: string; sort: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = ACTOR_BLOCK_RE.exec(xml)) !== null) {
    const block = match[1] ?? "";
    const typeVal = getFirstTag(block, "type")?.toLowerCase();
    if (typeVal && typeVal !== "actor" && typeVal !== "gueststar") continue;
    const name = getFirstTag(block, "name");
    if (!name) continue;
    const role = getFirstTag(block, "role") ?? "";
    const sort = parseIntSafe(getFirstTag(block, "sortorder")) ?? 9999;
    actors.push({ name, role, sort });
  }
  actors.sort((a, b) => a.sort - b.sort);
  return actors.slice(0, limit).map(({ name, role }) => ({ name, role }));
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const trimmed = v.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function extractRootBlock(xml: string, rootTag: string): string {
  if (!xml) return "";
  const re = new RegExp(`<${rootTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${rootTag}>`, "i");
  const match = re.exec(xml);
  return match?.[1] ?? "";
}

const IMDB_RATING_BLOCK_RE = /<rating\b[^>]*\bname=["']imdb["'][^>]*>([\s\S]*?)<\/rating>/i;
const LOCALIZED_TITLE_ENTRY_RE = /<title\b[^>]*\blang=["']([^"']+)["'][^>]*>([\s\S]*?)<\/title>/gi;
const FLAT_LOCALIZED_TITLE_RE = /<title_([a-z]{2,3}(?:[-_][a-z]{2})?)>([\s\S]*?)<\/title_\1>/gi;

function parseLocalizedTitles(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const section = extractRootBlock(xml, "localizedtitles");
  if (section) {
    LOCALIZED_TITLE_ENTRY_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LOCALIZED_TITLE_ENTRY_RE.exec(section)) !== null) {
      const lang = normalizeLogoLang(m[1]);
      const val = decodeXmlText(m[2] ?? "");
      if (lang && val) out[lang] = val;
    }
  }
  FLAT_LOCALIZED_TITLE_RE.lastIndex = 0;
  let fm: RegExpExecArray | null;
  while ((fm = FLAT_LOCALIZED_TITLE_RE.exec(xml)) !== null) {
    const lang = normalizeLogoLang(fm[1]);
    const val = decodeXmlText(fm[2] ?? "");
    if (lang && val && !out[lang]) out[lang] = val;
  }
  return out;
}

function parseImdbRatingBlock(xml: string): { rating: number | null; votes: number | null } {
  const ratingsSection = extractRootBlock(xml, "ratings") || xml;
  const match = IMDB_RATING_BLOCK_RE.exec(ratingsSection);
  if (!match?.[1]) return { rating: null, votes: null };
  const block = match[1];
  return {
    rating: parseNumber(getFirstTag(block, "value")),
    votes: parseIntSafe(getFirstTag(block, "votes")),
  };
}

function parseMediaBlock(block: string): ParsedMediaNfo {
  if (!block) {
    return {
      title: null,
      originalTitle: null,
      localizedTitles: {},
      year: null,
      tagline: null,
      plot: null,
      rating: null,
      criticRating: null,
      mpaa: null,
      runtimeMin: null,
      premiered: null,
      genres: [],
      tags: [],
      directors: [],
      studios: [],
      cast: [],
      tmdbId: null,
      imdbId: null,
      imdbRating: null,
      imdbVotes: null,
      tvdbId: null,
      collectionId: null,
      trailerYoutubeId: null,
      dateAdded: null,
    };
  }

  // Strip <actor> and <localizedtitles> blocks before looking for top-level tags like <title>/<role>/<thumb>
  const topBlock = block
    .replace(/<actor(?:\s[^>]*)?>[\s\S]*?<\/actor>/gi, "")
    .replace(/<localizedtitles(?:\s[^>]*)?>[\s\S]*?<\/localizedtitles>/gi, "");
  const imdbScore = parseImdbRatingBlock(topBlock);
  const localizedTitles = parseLocalizedTitles(block);

  return {
    title: getFirstTag(topBlock, "title"),
    originalTitle: getFirstTag(topBlock, "originaltitle"),
    localizedTitles,
    year: parseIntSafe(getFirstTag(topBlock, "year")),
    tagline: getFirstTag(topBlock, "tagline"),
    plot: getFirstTag(topBlock, "plot") ?? getFirstTag(topBlock, "outline"),
    rating: parseNumber(getFirstTag(topBlock, "rating")),
    criticRating: parseNumber(getFirstTag(topBlock, "criticrating")),
    mpaa: getFirstTag(topBlock, "mpaa") ?? getFirstTag(topBlock, "customrating"),
    runtimeMin: parseIntSafe(getFirstTag(topBlock, "runtime")),
    premiered: getFirstTag(topBlock, "premiered") ?? getFirstTag(topBlock, "releasedate"),
    genres: dedupe(getTagValues(topBlock, "genre")),
    tags: dedupe(getTagValues(topBlock, "tag")),
    directors: dedupe(getTagValues(topBlock, "director")),
    studios: dedupe(getTagValues(topBlock, "studio")),
    cast: parseCast(block),
    tmdbId: getFirstTag(topBlock, "tmdbid") ?? getUniqueId(topBlock, "tmdb"),
    imdbId:
      getFirstTag(topBlock, "imdbid") ??
      getFirstTag(topBlock, "imdb_id") ??
      getUniqueId(topBlock, "imdb"),
    imdbRating: imdbScore.rating,
    imdbVotes: imdbScore.votes,
    tvdbId: getFirstTag(topBlock, "tvdbid") ?? getUniqueId(topBlock, "tvdb"),
    collectionId: getFirstTag(topBlock, "collectionnumber"),
    trailerYoutubeId: extractYoutubeId(getFirstTag(topBlock, "trailer")),
    dateAdded: getFirstTag(topBlock, "dateadded"),
  };
}

/** Parses `movie.nfo`. Never throws on invalid XML. */
export function parseMovieNfo(xml: string): ParsedMediaNfo {
  return parseMediaBlock(extractRootBlock(xml, "movie"));
}

/** Parses `tvshow.nfo`. Never throws on invalid XML. */
export function parseTvShowNfo(xml: string): ParsedMediaNfo {
  return parseMediaBlock(extractRootBlock(xml, "tvshow"));
}

/** Parses `season.nfo`. */
export function parseSeasonNfo(xml: string): ParsedSeasonNfo {
  const block = extractRootBlock(xml, "season").replace(
    /<actor(?:\s[^>]*)?>[\s\S]*?<\/actor>/gi,
    "",
  );
  return {
    title: getFirstTag(block, "title"),
    plot: getFirstTag(block, "plot") ?? getFirstTag(block, "outline"),
    year: parseIntSafe(getFirstTag(block, "year")),
    tmdbId: getFirstTag(block, "tmdbid") ?? getUniqueId(block, "tmdb"),
    tvdbId: getFirstTag(block, "tvdbid") ?? getUniqueId(block, "tvdb"),
  };
}

/** Parses `<episode>.nfo`. */
export function parseEpisodeNfo(xml: string): ParsedEpisodeNfo {
  const block = extractRootBlock(xml, "episodedetails").replace(
    /<actor(?:\s[^>]*)?>[\s\S]*?<\/actor>/gi,
    "",
  );
  return {
    title: getFirstTag(block, "title"),
    plot: getFirstTag(block, "plot") ?? getFirstTag(block, "outline"),
    rating: parseNumber(getFirstTag(block, "rating")),
    runtimeMin: parseIntSafe(getFirstTag(block, "runtime")),
    airDate: getFirstTag(block, "aired") ?? getFirstTag(block, "premiered"),
    tmdbId: getFirstTag(block, "tmdbid") ?? getUniqueId(block, "tmdb"),
    imdbId: getFirstTag(block, "imdbid") ?? getUniqueId(block, "imdb"),
    tvdbId: getFirstTag(block, "tvdbid") ?? getUniqueId(block, "tvdb"),
  };
}

function pushTag(lines: string[], tag: string, value: string | number | null | undefined): void {
  if (value === null || value === undefined || value === "") return;
  lines.push(`  <${tag}>${escapeXml(String(value))}</${tag}>`);
}

function pushCast(lines: string[], cast: CastMember[]): void {
  cast.forEach((member, idx) => {
    lines.push("  <actor>");
    pushTag(lines, "name", member.name);
    pushTag(lines, "role", member.role);
    lines.push("    <type>Actor</type>");
    lines.push(`    <sortorder>${idx}</sortorder>`);
    lines.push("  </actor>");
  });
}

function pushLocalizedTitles(
  lines: string[],
  localizedTitles?: Record<string, string>,
): void {
  if (!localizedTitles) return;
  const keys = Object.keys(localizedTitles)
    .filter((k) => localizedTitles[k]?.trim())
    .sort();
  if (keys.length === 0) return;
  lines.push("  <localizedtitles>");
  for (const key of keys) {
    lines.push(`    <title lang="${escapeXml(key)}">${escapeXml(localizedTitles[key]!.trim())}</title>`);
  }
  lines.push("  </localizedtitles>");
}

export interface MovieNfoInput {
  title: string;
  originalTitle?: string | null;
  localizedTitles?: Record<string, string>;
  year?: number | null;
  tagline?: string | null;
  plot?: string | null;
  rating?: number | null;
  criticRating?: number | null;
  mpaa?: string | null;
  runtimeMin?: number | null;
  premiered?: string | null;
  genres?: string[];
  tags?: string[];
  directors?: string[];
  studios?: string[];
  cast?: CastMember[];
  tmdbId?: string | null;
  imdbId?: string | null;
  tvdbId?: string | null;
  collectionId?: string | null;
  trailerYoutubeId?: string | null;
  dateAdded?: string | null;
}

/** Generates Jellyfin/Kodi-compatible UTF-8 XML for `movie.nfo`. */
export function buildMovieNfo(data: MovieNfoInput): string {
  const lines = ['<?xml version="1.0" encoding="utf-8" standalone="yes"?>', "<movie>"];
  pushTag(lines, "plot", data.plot);
  pushTag(lines, "dateadded", data.dateAdded);
  pushTag(lines, "title", data.title);
  pushTag(lines, "originaltitle", data.originalTitle);
  pushLocalizedTitles(lines, data.localizedTitles);
  for (const d of data.directors ?? []) pushTag(lines, "director", d);
  if (data.trailerYoutubeId) {
    pushTag(lines, "trailer", `plugin://plugin.video.youtube/play/?video_id=${data.trailerYoutubeId}`);
  }
  pushTag(lines, "rating", data.rating);
  pushTag(lines, "criticrating", data.criticRating);
  pushTag(lines, "year", data.year);
  pushTag(lines, "mpaa", data.mpaa);
  pushTag(lines, "collectionnumber", data.collectionId);
  pushTag(lines, "imdbid", data.imdbId);
  pushTag(lines, "tvdbid", data.tvdbId);
  pushTag(lines, "tmdbid", data.tmdbId);
  pushTag(lines, "premiered", data.premiered);
  pushTag(lines, "runtime", data.runtimeMin);
  pushTag(lines, "tagline", data.tagline);
  for (const g of data.genres ?? []) pushTag(lines, "genre", g);
  for (const s of data.studios ?? []) pushTag(lines, "studio", s);
  for (const t of data.tags ?? []) pushTag(lines, "tag", t);
  pushCast(lines, data.cast ?? []);
  lines.push("</movie>");
  return lines.join("\n") + "\n";
}

/** Generates Jellyfin/Kodi-compatible UTF-8 XML for `tvshow.nfo`. */
export function buildTvShowNfo(data: MovieNfoInput): string {
  const lines = ['<?xml version="1.0" encoding="utf-8" standalone="yes"?>', "<tvshow>"];
  pushTag(lines, "plot", data.plot);
  pushTag(lines, "outline", data.plot);
  pushTag(lines, "dateadded", data.dateAdded);
  pushTag(lines, "title", data.title);
  pushTag(lines, "originaltitle", data.originalTitle);
  pushLocalizedTitles(lines, data.localizedTitles);
  if (data.trailerYoutubeId) {
    pushTag(lines, "trailer", `plugin://plugin.video.youtube/play/?video_id=${data.trailerYoutubeId}`);
  }
  pushTag(lines, "rating", data.rating);
  pushTag(lines, "year", data.year);
  pushTag(lines, "mpaa", data.mpaa);
  pushTag(lines, "imdb_id", data.imdbId);
  pushTag(lines, "tmdbid", data.tmdbId);
  pushTag(lines, "tvdbid", data.tvdbId);
  pushTag(lines, "premiered", data.premiered);
  pushTag(lines, "runtime", data.runtimeMin);
  pushTag(lines, "tagline", data.tagline);
  for (const g of data.genres ?? []) pushTag(lines, "genre", g);
  for (const s of data.studios ?? []) pushTag(lines, "studio", s);
  for (const t of data.tags ?? []) pushTag(lines, "tag", t);
  if (data.tmdbId) lines.push(`  <uniqueid type="tmdb" default="true">${escapeXml(data.tmdbId)}</uniqueid>`);
  if (data.imdbId) lines.push(`  <uniqueid type="imdb">${escapeXml(data.imdbId)}</uniqueid>`);
  if (data.tvdbId) lines.push(`  <uniqueid type="tvdb">${escapeXml(data.tvdbId)}</uniqueid>`);
  pushCast(lines, data.cast ?? []);
  lines.push("</tvshow>");
  return lines.join("\n") + "\n";
}

/** Generates UTF-8 XML for `season.nfo`. */
export function buildSeasonNfo(data: {
  seasonNumber: number;
  title: string;
  plot?: string | null;
  year?: number | null;
  tmdbId?: string | null;
}): string {
  const lines = ['<?xml version="1.0" encoding="utf-8" standalone="yes"?>', "<season>"];
  pushTag(lines, "plot", data.plot);
  pushTag(lines, "title", data.title);
  pushTag(lines, "seasonnumber", data.seasonNumber);
  pushTag(lines, "year", data.year);
  pushTag(lines, "tmdbid", data.tmdbId);
  lines.push("</season>");
  return lines.join("\n") + "\n";
}

/** Generates UTF-8 XML for `<episode>.nfo`. */
export function buildEpisodeNfo(data: {
  title: string;
  seasonNumber: number;
  episodeNumber: number;
  plot?: string | null;
  rating?: number | null;
  runtimeMin?: number | null;
  airDate?: string | null;
  tmdbId?: string | null;
}): string {
  const lines = ['<?xml version="1.0" encoding="utf-8" standalone="yes"?>', "<episodedetails>"];
  pushTag(lines, "plot", data.plot);
  pushTag(lines, "title", data.title);
  pushTag(lines, "season", data.seasonNumber);
  pushTag(lines, "episode", data.episodeNumber);
  pushTag(lines, "rating", data.rating);
  pushTag(lines, "runtime", data.runtimeMin);
  pushTag(lines, "aired", data.airDate);
  pushTag(lines, "tmdbid", data.tmdbId);
  lines.push("</episodedetails>");
  return lines.join("\n") + "\n";
}
