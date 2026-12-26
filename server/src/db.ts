/**
 * @module server/src/db
 * SQLite WAL persistence layer (`bun:sqlite`) with cached prepared statements.
 * Stores catalog, profiles, watch progress, watchlist, and settings with minimal latency.
 */

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AppSettings,
  CastMember,
  CodecInfo,
  ContinueWatchingItem,
  DefaultPlayer,
  Episode,
  HomeData,
  MediaDetail,
  MediaItem,
  MediaKind,
  MediaRowData,
  OwnerKind,
  PosterLogoPosition,
  Profile,
  Season,
  SubtitlePrefs,
  SubtitleTrack,
  WatchProgress,
} from "../../shared/types";
import { DEFAULT_SETTINGS } from "./config";

export const DEFAULT_SUBTITLE_PREFS: SubtitlePrefs = {
  language: "en",
  size: "md",
  style: "netflix",
  syncOffset: 0,
};

export interface UpsertMediaInput {
  kind: MediaKind;
  title: string;
  originalTitle?: string | null;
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
  cast?: CastMember[];
  directors?: string[];
  studios?: string[];
  tmdbId?: string | null;
  imdbId?: string | null;
  imdbRating?: number | null;
  imdbVotes?: number | null;
  tvdbId?: string | null;
  collectionId?: string | null;
  trailerYoutubeId?: string | null;
  folderPath: string;
  videoPath?: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  landscapePath?: string | null;
  logoPath?: string | null;
  localizedLogos?: Record<string, string>;
  localizedTitles?: Record<string, string>;
  fileSize?: number;
  dateAdded?: string | null;
  metadataComplete?: boolean;
  folderMtime?: number;
}

export interface UpsertSeasonInput {
  showId: number;
  seasonNumber: number;
  title?: string | null;
  plot?: string | null;
  posterPath?: string | null;
  folderPath: string;
}

export interface UpsertEpisodeInput {
  showId: number;
  seasonId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  plot?: string | null;
  rating?: number | null;
  runtimeMin?: number | null;
  airDate?: string | null;
  videoPath: string;
  thumbPath?: string | null;
  fileSize?: number;
  dateAdded?: string | null;
  metadataComplete?: boolean;
}

export interface ExternalSubtitleInput {
  filePath: string;
  language: string;
  label: string;
  format: string;
  isDefault: boolean;
}

export interface EmbeddedSubtitleInput {
  streamIndex: number;
  language: string;
  label: string;
  format: string;
  isDefault: boolean;
}

export interface LibraryQuery {
  kind?: MediaKind;
  genre?: string;
  q?: string;
  sort?: "recent" | "title" | "rating" | "year";
  profileId?: number;
  watchlistOnly?: boolean;
}

export interface MediaRecordPaths {
  id: number;
  kind: MediaKind;
  title: string;
  folderPath: string;
  videoPath: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  landscapePath: string | null;
  logoPath: string | null;
  localizedLogos: Record<string, string>;
  codecInfoJson: string | null;
  folderMtime: number;
}

export interface EpisodeRecordPaths {
  id: number;
  showId: number;
  seasonId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  videoPath: string;
  thumbPath: string | null;
  codecInfoJson: string | null;
}

interface MediaRowDb {
  id: number;
  kind: MediaKind;
  title: string;
  original_title: string | null;
  year: number | null;
  tagline: string | null;
  plot: string | null;
  rating: number | null;
  critic_rating: number | null;
  mpaa: string | null;
  runtime_min: number | null;
  premiered: string | null;
  genres_json: string;
  tags_json: string;
  cast_json: string;
  directors_json: string;
  studios_json: string;
  tmdb_id: string | null;
  imdb_id: string | null;
  imdb_rating: number | null;
  imdb_votes: number | null;
  tvdb_id: string | null;
  collection_id: string | null;
  trailer_youtube_id: string | null;
  folder_path: string;
  video_path: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  landscape_path: string | null;
  logo_path: string | null;
  localized_logos_json: string;
  localized_titles_json?: string;
  poster_logo_position?: string | null;
  file_size: number;
  codec_info_json: string | null;
  date_added: string | null;
  metadata_complete: number;
  folder_mtime: number;
  updated_at: string;
  in_watchlist?: number;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapMediaRow(row: MediaRowDb): MediaItem {
  const localizedLogos = safeParseJson<Record<string, string>>(row.localized_logos_json, {});
  const availableLogoLangs = Object.keys(localizedLogos).sort();
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    originalTitle: row.original_title,
    localizedTitles: safeParseJson<Record<string, string>>(row.localized_titles_json, {}),
    year: row.year,
    tagline: row.tagline,
    plot: row.plot,
    rating: row.rating,
    criticRating: row.critic_rating,
    mpaa: row.mpaa,
    runtimeMin: row.runtime_min,
    premiered: row.premiered,
    genres: safeParseJson<string[]>(row.genres_json, []),
    tags: safeParseJson<string[]>(row.tags_json, []),
    cast: safeParseJson<CastMember[]>(row.cast_json, []),
    directors: safeParseJson<string[]>(row.directors_json, []),
    studios: safeParseJson<string[]>(row.studios_json, []),
    tmdbId: row.tmdb_id,
    imdbId: row.imdb_id,
    imdbRating: row.imdb_rating ?? null,
    imdbVotes: row.imdb_votes ?? null,
    tvdbId: row.tvdb_id,
    collectionId: row.collection_id,
    trailerYoutubeId: row.trailer_youtube_id,
    hasPoster: Boolean(row.poster_path),
    hasBackdrop: Boolean(row.backdrop_path),
    hasLandscape: Boolean(row.landscape_path),
    hasLogo: Boolean(row.logo_path || availableLogoLangs.length > 0),
    posterLogoPosition: normalizePosterLogoPosition(row.poster_logo_position),
    availableLogoLangs,
    fileSize: row.file_size ?? 0,
    codecInfo: safeParseJson<CodecInfo | null>(row.codec_info_json, null),
    dateAdded: row.date_added,
    metadataComplete: row.metadata_complete === 1,
    ...(row.in_watchlist !== undefined ? { inWatchlist: row.in_watchlist === 1 } : {}),
  };
}

function normalizePosterLogoPosition(raw?: string | null): PosterLogoPosition {
  if (raw === "top") return "top";
  if (raw === "center") return "center";
  return "bottom";
}

function nowIso(): string {
  return new Date().toISOString();
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  avatar_bg TEXT NOT NULL,
  avatar_icon TEXT NOT NULL,
  subtitle_prefs_json TEXT NOT NULL,
  default_player TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('movie','show')),
  title TEXT NOT NULL,
  original_title TEXT,
  year INTEGER,
  tagline TEXT,
  plot TEXT,
  rating REAL,
  critic_rating REAL,
  mpaa TEXT,
  runtime_min INTEGER,
  premiered TEXT,
  genres_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  cast_json TEXT NOT NULL DEFAULT '[]',
  directors_json TEXT NOT NULL DEFAULT '[]',
  studios_json TEXT NOT NULL DEFAULT '[]',
  tmdb_id TEXT,
  imdb_id TEXT,
  imdb_rating REAL,
  imdb_votes INTEGER,
  tvdb_id TEXT,
  collection_id TEXT,
  trailer_youtube_id TEXT,
  folder_path TEXT NOT NULL UNIQUE,
  video_path TEXT,
  poster_path TEXT,
  backdrop_path TEXT,
  landscape_path TEXT,
  logo_path TEXT,
  localized_logos_json TEXT NOT NULL DEFAULT '{}',
  localized_titles_json TEXT NOT NULL DEFAULT '{}',
  poster_logo_position TEXT NOT NULL DEFAULT 'bottom',
  file_size INTEGER DEFAULT 0,
  codec_info_json TEXT,
  date_added TEXT,
  metadata_complete INTEGER NOT NULL DEFAULT 0,
  folder_mtime INTEGER DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  show_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  title TEXT,
  plot TEXT,
  poster_path TEXT,
  folder_path TEXT NOT NULL,
  UNIQUE(show_id, season_number)
);

CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  show_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  episode_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  plot TEXT,
  rating REAL,
  runtime_min INTEGER,
  air_date TEXT,
  video_path TEXT NOT NULL UNIQUE,
  thumb_path TEXT,
  file_size INTEGER DEFAULT 0,
  codec_info_json TEXT,
  date_added TEXT,
  metadata_complete INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subtitles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_kind TEXT NOT NULL CHECK(owner_kind IN ('movie','episode')),
  owner_id INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('external','embedded')),
  stream_index INTEGER,
  file_path TEXT,
  language TEXT NOT NULL,
  label TEXT NOT NULL,
  format TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS watch_progress (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  owner_kind TEXT NOT NULL CHECK(owner_kind IN ('movie','episode')),
  owner_id INTEGER NOT NULL,
  show_id INTEGER,
  position_sec REAL NOT NULL DEFAULT 0,
  duration_sec REAL NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, owner_kind, owner_id)
);

CREATE TABLE IF NOT EXISTS watchlist (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, media_id)
);

CREATE INDEX IF NOT EXISTS idx_media_kind ON media_items(kind);
CREATE INDEX IF NOT EXISTS idx_episodes_show ON episodes(show_id, season_number, episode_number);
CREATE INDEX IF NOT EXISTS idx_subtitles_owner ON subtitles(owner_kind, owner_id);
CREATE INDEX IF NOT EXISTS idx_progress_profile_updated ON watch_progress(profile_id, updated_at DESC);
`;

/** Creates and initializes a CineVault SQLite WAL repository instance. */
export function createDb(dbPath: string) {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const sql = new Database(dbPath, { create: true });
  if (dbPath !== ":memory:") {
    sql.exec("PRAGMA journal_mode = WAL;");
  }
  sql.exec("PRAGMA synchronous = NORMAL;");
  sql.exec("PRAGMA foreign_keys = ON;");
  sql.exec("PRAGMA cache_size = -16000;");
  sql.exec("PRAGMA temp_store = MEMORY;");
  sql.exec(SCHEMA_SQL);

  // Idempotent migration for existing databases created before IMDb ratings columns
  const mediaCols = new Set(
    (sql.prepare("PRAGMA table_info(media_items)").all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!mediaCols.has("imdb_rating")) {
    sql.exec("ALTER TABLE media_items ADD COLUMN imdb_rating REAL;");
  }
  if (!mediaCols.has("imdb_votes")) {
    sql.exec("ALTER TABLE media_items ADD COLUMN imdb_votes INTEGER;");
  }
  if (!mediaCols.has("localized_logos_json")) {
    sql.exec("ALTER TABLE media_items ADD COLUMN localized_logos_json TEXT NOT NULL DEFAULT '{}';");
  }
  if (!mediaCols.has("localized_titles_json")) {
    sql.exec("ALTER TABLE media_items ADD COLUMN localized_titles_json TEXT NOT NULL DEFAULT '{}';");
  }
  if (!mediaCols.has("poster_logo_position")) {
    sql.exec("ALTER TABLE media_items ADD COLUMN poster_logo_position TEXT NOT NULL DEFAULT 'bottom';");
  }

  // Seed default settings without overwriting saved preferences
  const insertSettingIgnore = sql.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
  );
  const settingPairs: Array<[string, string]> = [
    ["moviesPath", DEFAULT_SETTINGS.moviesPath],
    ["showsPath", DEFAULT_SETTINGS.showsPath],
    ["tmdbApiKey", DEFAULT_SETTINGS.tmdbApiKey],
    ["tmdbLanguage", DEFAULT_SETTINGS.tmdbLanguage],
    ["writeLocalMetadata", String(DEFAULT_SETTINGS.writeLocalMetadata)],
    ["scanIntervalMin", String(DEFAULT_SETTINGS.scanIntervalMin)],
    ["nativePlayerCmd", DEFAULT_SETTINGS.nativePlayerCmd],
    ["port", String(DEFAULT_SETTINGS.port)],
  ];
  for (const [k, v] of settingPairs) insertSettingIgnore.run(k, v);

  // Create initial "Main" profile when empty
  const profileCount = (sql.prepare("SELECT COUNT(*) as c FROM profiles").get() as { c: number }).c;
  if (profileCount === 0) {
    sql.prepare(
      "INSERT INTO profiles (name, avatar_bg, avatar_icon, subtitle_prefs_json, default_player, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("Main", "#E50914", "smile", JSON.stringify(DEFAULT_SUBTITLE_PREFS), "web", nowIso());
  }

  // Reusable prepared statements
  const stmtAllSettings = sql.prepare("SELECT key, value FROM settings");
  const stmtSetSetting = sql.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  const stmtListProfiles = sql.prepare("SELECT * FROM profiles ORDER BY id ASC");
  const stmtGetProfile = sql.prepare("SELECT * FROM profiles WHERE id = ?");
  const stmtGetSubtitles = sql.prepare(
    "SELECT * FROM subtitles WHERE owner_kind = ? AND owner_id = ? ORDER BY is_default DESC, source ASC, id ASC",
  );
  const stmtGetSubById = sql.prepare("SELECT * FROM subtitles WHERE id = ?");
  const stmtGetMediaPaths = sql.prepare(
    "SELECT id, kind, title, folder_path, video_path, poster_path, backdrop_path, landscape_path, logo_path, localized_logos_json, codec_info_json, folder_mtime FROM media_items WHERE id = ?",
  );
  const stmtGetMediaByFolder = sql.prepare(
    "SELECT id, kind, title, folder_path, video_path, poster_path, backdrop_path, landscape_path, logo_path, localized_logos_json, codec_info_json, folder_mtime FROM media_items WHERE folder_path = ?",
  );
  const stmtGetEpisodePaths = sql.prepare(
    "SELECT id, show_id, season_id, season_number, episode_number, title, video_path, thumb_path, codec_info_json FROM episodes WHERE id = ?",
  );
  const stmtGetSeasonPoster = sql.prepare("SELECT id, poster_path FROM seasons WHERE id = ?");

  function mapProfile(row: {
    id: number;
    name: string;
    avatar_bg: string;
    avatar_icon: string;
    subtitle_prefs_json: string;
    default_player: string;
    created_at: string;
  }): Profile {
    return {
      id: row.id,
      name: row.name,
      avatarBg: row.avatar_bg,
      avatarIcon: row.avatar_icon,
      subtitlePrefs: {
        ...DEFAULT_SUBTITLE_PREFS,
        ...safeParseJson<Partial<SubtitlePrefs>>(row.subtitle_prefs_json, {}),
      },
      defaultPlayer: row.default_player === "native" ? "native" : "web",
      createdAt: row.created_at,
    };
  }

  function mapSubtitle(row: {
    id: number;
    owner_kind: OwnerKind;
    owner_id: number;
    source: "external" | "embedded";
    stream_index: number | null;
    file_path: string | null;
    language: string;
    label: string;
    format: string;
    is_default: number;
  }): SubtitleTrack {
    return {
      id: row.id,
      ownerKind: row.owner_kind,
      ownerId: row.owner_id,
      source: row.source,
      streamIndex: row.stream_index,
      filePath: row.file_path,
      language: row.language,
      label: row.label,
      format: row.format,
      isDefault: row.is_default === 1,
    };
  }

  function getSettings(): AppSettings {
    const rows = stmtAllSettings.all() as Array<{ key: string; value: string }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      moviesPath: map.get("moviesPath") ?? DEFAULT_SETTINGS.moviesPath,
      showsPath: map.get("showsPath") ?? DEFAULT_SETTINGS.showsPath,
      tmdbApiKey: map.get("tmdbApiKey") ?? DEFAULT_SETTINGS.tmdbApiKey,
      tmdbLanguage: map.get("tmdbLanguage") ?? DEFAULT_SETTINGS.tmdbLanguage,
      writeLocalMetadata: (map.get("writeLocalMetadata") ?? "true") === "true",
      scanIntervalMin: Number.parseInt(map.get("scanIntervalMin") ?? "30", 10) || 0,
      nativePlayerCmd: map.get("nativePlayerCmd") ?? "",
      port: Number.parseInt(map.get("port") ?? "8096", 10) || 8096,
    };
  }

  function updateSettings(patch: Partial<AppSettings>): AppSettings {
    const entries: Array<[string, string]> = [];
    if (patch.moviesPath !== undefined) entries.push(["moviesPath", patch.moviesPath.trim()]);
    if (patch.showsPath !== undefined) entries.push(["showsPath", patch.showsPath.trim()]);
    if (patch.tmdbApiKey !== undefined) entries.push(["tmdbApiKey", patch.tmdbApiKey.trim()]);
    if (patch.tmdbLanguage !== undefined) entries.push(["tmdbLanguage", patch.tmdbLanguage.trim() || "pt-BR"]);
    if (patch.writeLocalMetadata !== undefined) entries.push(["writeLocalMetadata", String(Boolean(patch.writeLocalMetadata))]);
    if (patch.scanIntervalMin !== undefined) entries.push(["scanIntervalMin", String(Math.max(0, Math.floor(patch.scanIntervalMin)))]);
    if (patch.nativePlayerCmd !== undefined) entries.push(["nativePlayerCmd", patch.nativePlayerCmd.trim()]);
    if (patch.port !== undefined) entries.push(["port", String(Math.max(1024, Math.min(65535, Math.floor(patch.port))))]);

    const tx = sql.transaction((pairs: Array<[string, string]>) => {
      for (const [k, v] of pairs) stmtSetSetting.run(k, v);
    });
    tx(entries);
    return getSettings();
  }

  function listProfiles(): Profile[] {
    return (stmtListProfiles.all() as any[]).map(mapProfile);
  }

  function getProfile(id: number): Profile | null {
    const row = stmtGetProfile.get(id) as any;
    return row ? mapProfile(row) : null;
  }

  function createProfile(input: {
    name: string;
    avatarBg: string;
    avatarIcon: string;
    defaultPlayer?: DefaultPlayer;
    subtitlePrefs?: SubtitlePrefs;
  }): Profile {
    const prefs = input.subtitlePrefs ?? DEFAULT_SUBTITLE_PREFS;
    const res = sql
      .prepare(
        "INSERT INTO profiles (name, avatar_bg, avatar_icon, subtitle_prefs_json, default_player, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        input.name.trim() || "Perfil",
        input.avatarBg || "#E50914",
        input.avatarIcon || "smile",
        JSON.stringify(prefs),
        input.defaultPlayer === "native" ? "native" : "web",
        nowIso(),
      );
    return getProfile(Number(res.lastInsertRowid))!;
  }

  function updateProfile(
    id: number,
    patch: Partial<{
      name: string;
      avatarBg: string;
      avatarIcon: string;
      defaultPlayer: DefaultPlayer;
      subtitlePrefs: Partial<SubtitlePrefs>;
    }>,
  ): Profile | null {
    const current = getProfile(id);
    if (!current) return null;
    const nextPrefs: SubtitlePrefs = {
      ...current.subtitlePrefs,
      ...(patch.subtitlePrefs ?? {}),
    };
    sql
      .prepare(
        "UPDATE profiles SET name = ?, avatar_bg = ?, avatar_icon = ?, subtitle_prefs_json = ?, default_player = ? WHERE id = ?",
      )
      .run(
        patch.name?.trim() || current.name,
        patch.avatarBg ?? current.avatarBg,
        patch.avatarIcon ?? current.avatarIcon,
        JSON.stringify(nextPrefs),
        patch.defaultPlayer ?? current.defaultPlayer,
        id,
      );
    return getProfile(id);
  }

  function deleteProfile(id: number): void {
    const count = (sql.prepare("SELECT COUNT(*) as c FROM profiles").get() as { c: number }).c;
    if (count <= 1) {
      throw new Error("Cannot delete the last remaining profile.");
    }
    sql.prepare("DELETE FROM profiles WHERE id = ?").run(id);
  }

  function upsertMedia(input: UpsertMediaInput): number {
    const existing = sql
      .prepare(
        "SELECT id, codec_info_json, imdb_id, imdb_rating, imdb_votes, localized_logos_json, localized_titles_json FROM media_items WHERE folder_path = ?",
      )
      .get(input.folderPath) as {
      id: number;
      codec_info_json: string | null;
      imdb_id: string | null;
      imdb_rating: number | null;
      imdb_votes: number | null;
      localized_logos_json: string;
      localized_titles_json: string;
    } | null;

    const nextImdbId = input.imdbId ?? null;
    let nextImdbRating: number | null = input.imdbRating ?? null;
    let nextImdbVotes: number | null = input.imdbVotes ?? null;
    if (existing && input.imdbRating === undefined) {
      if (nextImdbId === existing.imdb_id) {
        nextImdbRating = existing.imdb_rating;
        nextImdbVotes = existing.imdb_votes;
      } else {
        nextImdbRating = null;
        nextImdbVotes = null;
      }
    }

    const nextLocalizedLogosJson =
      input.localizedLogos !== undefined
        ? JSON.stringify(input.localizedLogos)
        : existing?.localized_logos_json ?? "{}";

    const existingLocalizedTitles = existing
      ? safeParseJson<Record<string, string>>(existing.localized_titles_json, {})
      : {};
    const mergedLocalizedTitles =
      input.localizedTitles !== undefined
        ? { ...existingLocalizedTitles, ...input.localizedTitles }
        : existingLocalizedTitles;
    const nextLocalizedTitlesJson = JSON.stringify(mergedLocalizedTitles);

    const params = [
      input.kind,
      input.title,
      input.originalTitle ?? null,
      input.year ?? null,
      input.tagline ?? null,
      input.plot ?? null,
      input.rating ?? null,
      input.criticRating ?? null,
      input.mpaa ?? null,
      input.runtimeMin ?? null,
      input.premiered ?? null,
      JSON.stringify(input.genres ?? []),
      JSON.stringify(input.tags ?? []),
      JSON.stringify(input.cast ?? []),
      JSON.stringify(input.directors ?? []),
      JSON.stringify(input.studios ?? []),
      input.tmdbId ?? null,
      nextImdbId,
      nextImdbRating,
      nextImdbVotes,
      input.tvdbId ?? null,
      input.collectionId ?? null,
      input.trailerYoutubeId ?? null,
      input.videoPath ?? null,
      input.posterPath ?? null,
      input.backdropPath ?? null,
      input.landscapePath ?? null,
      input.logoPath ?? null,
      nextLocalizedLogosJson,
      nextLocalizedTitlesJson,
      input.fileSize ?? 0,
      input.dateAdded ?? nowIso(),
      input.metadataComplete ? 1 : 0,
      input.folderMtime ?? 0,
      nowIso(),
    ];

    if (existing) {
      sql
        .prepare(
          `UPDATE media_items SET
            kind = ?, title = ?, original_title = ?, year = ?, tagline = ?, plot = ?,
            rating = ?, critic_rating = ?, mpaa = ?, runtime_min = ?, premiered = ?,
            genres_json = ?, tags_json = ?, cast_json = ?, directors_json = ?, studios_json = ?,
            tmdb_id = ?, imdb_id = ?, imdb_rating = ?, imdb_votes = ?, tvdb_id = ?, collection_id = ?, trailer_youtube_id = ?,
            video_path = ?, poster_path = ?, backdrop_path = ?, landscape_path = ?, logo_path = ?, localized_logos_json = ?, localized_titles_json = ?,
            file_size = ?, date_added = ?, metadata_complete = ?, folder_mtime = ?, updated_at = ?
          WHERE id = ?`,
        )
        .run(...params, existing.id);
      return existing.id;
    }

    const res = sql
      .prepare(
        `INSERT INTO media_items (
          kind, title, original_title, year, tagline, plot, rating, critic_rating, mpaa, runtime_min, premiered,
          genres_json, tags_json, cast_json, directors_json, studios_json,
          tmdb_id, imdb_id, imdb_rating, imdb_votes, tvdb_id, collection_id, trailer_youtube_id,
          video_path, poster_path, backdrop_path, landscape_path, logo_path, localized_logos_json, localized_titles_json,
          file_size, date_added, metadata_complete, folder_mtime, updated_at, folder_path
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...params, input.folderPath);
    return Number(res.lastInsertRowid);
  }

  function upsertSeason(input: UpsertSeasonInput): number {
    const existing = sql
      .prepare("SELECT id FROM seasons WHERE show_id = ? AND season_number = ?")
      .get(input.showId, input.seasonNumber) as { id: number } | null;

    if (existing) {
      sql
        .prepare(
          "UPDATE seasons SET title = ?, plot = ?, poster_path = ?, folder_path = ? WHERE id = ?",
        )
        .run(
          input.title ?? `Season ${input.seasonNumber}`,
          input.plot ?? null,
          input.posterPath ?? null,
          input.folderPath,
          existing.id,
        );
      return existing.id;
    }

    const res = sql
      .prepare(
        "INSERT INTO seasons (show_id, season_number, title, plot, poster_path, folder_path) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        input.showId,
        input.seasonNumber,
        input.title ?? `Season ${input.seasonNumber}`,
        input.plot ?? null,
        input.posterPath ?? null,
        input.folderPath,
      );
    return Number(res.lastInsertRowid);
  }

  function upsertEpisode(input: UpsertEpisodeInput): number {
    const existing = sql
      .prepare("SELECT id FROM episodes WHERE video_path = ?")
      .get(input.videoPath) as { id: number } | null;

    if (existing) {
      sql
        .prepare(
          `UPDATE episodes SET
            show_id = ?, season_id = ?, season_number = ?, episode_number = ?, title = ?,
            plot = ?, rating = ?, runtime_min = ?, air_date = ?, thumb_path = ?,
            file_size = ?, date_added = ?, metadata_complete = ?
          WHERE id = ?`,
        )
        .run(
          input.showId,
          input.seasonId,
          input.seasonNumber,
          input.episodeNumber,
          input.title,
          input.plot ?? null,
          input.rating ?? null,
          input.runtimeMin ?? null,
          input.airDate ?? null,
          input.thumbPath ?? null,
          input.fileSize ?? 0,
          input.dateAdded ?? nowIso(),
          input.metadataComplete ? 1 : 0,
          existing.id,
        );
      return existing.id;
    }

    const res = sql
      .prepare(
        `INSERT INTO episodes (
          show_id, season_id, season_number, episode_number, title, plot, rating, runtime_min,
          air_date, video_path, thumb_path, file_size, date_added, metadata_complete
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.showId,
        input.seasonId,
        input.seasonNumber,
        input.episodeNumber,
        input.title,
        input.plot ?? null,
        input.rating ?? null,
        input.runtimeMin ?? null,
        input.airDate ?? null,
        input.videoPath,
        input.thumbPath ?? null,
        input.fileSize ?? 0,
        input.dateAdded ?? nowIso(),
        input.metadataComplete ? 1 : 0,
      );
    return Number(res.lastInsertRowid);
  }

  function replaceExternalSubtitles(
    ownerKind: OwnerKind,
    ownerId: number,
    subs: ExternalSubtitleInput[],
  ): void {
    const tx = sql.transaction(() => {
      sql
        .prepare("DELETE FROM subtitles WHERE owner_kind = ? AND owner_id = ? AND source = 'external'")
        .run(ownerKind, ownerId);
      const ins = sql.prepare(
        "INSERT INTO subtitles (owner_kind, owner_id, source, stream_index, file_path, language, label, format, is_default) VALUES (?, ?, 'external', NULL, ?, ?, ?, ?, ?)",
      );
      for (const s of subs) {
        ins.run(ownerKind, ownerId, s.filePath, s.language, s.label, s.format, s.isDefault ? 1 : 0);
      }
    });
    tx();
  }

  function replaceEmbeddedSubtitles(
    ownerKind: OwnerKind,
    ownerId: number,
    subs: EmbeddedSubtitleInput[],
  ): void {
    const tx = sql.transaction(() => {
      sql
        .prepare("DELETE FROM subtitles WHERE owner_kind = ? AND owner_id = ? AND source = 'embedded'")
        .run(ownerKind, ownerId);
      const ins = sql.prepare(
        "INSERT INTO subtitles (owner_kind, owner_id, source, stream_index, file_path, language, label, format, is_default) VALUES (?, ?, 'embedded', ?, NULL, ?, ?, ?, ?)",
      );
      for (const s of subs) {
        ins.run(
          ownerKind,
          ownerId,
          s.streamIndex,
          s.language,
          s.label,
          s.format,
          s.isDefault ? 1 : 0,
        );
      }
    });
    tx();
  }

  function updateCodecInfo(ownerKind: OwnerKind, ownerId: number, codecInfo: CodecInfo): void {
    const json = JSON.stringify(codecInfo);
    if (ownerKind === "movie") {
      sql.prepare("UPDATE media_items SET codec_info_json = ? WHERE id = ?").run(json, ownerId);
    } else {
      sql.prepare("UPDATE episodes SET codec_info_json = ? WHERE id = ?").run(json, ownerId);
    }
  }

  function getSubtitles(ownerKind: OwnerKind, ownerId: number): SubtitleTrack[] {
    return (stmtGetSubtitles.all(ownerKind, ownerId) as any[]).map(mapSubtitle);
  }

  function getSubtitleById(subId: number): SubtitleTrack | null {
    const row = stmtGetSubById.get(subId) as any;
    return row ? mapSubtitle(row) : null;
  }

  function getMediaPaths(id: number): MediaRecordPaths | null {
    const row = stmtGetMediaPaths.get(id) as any;
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      folderPath: row.folder_path,
      videoPath: row.video_path,
      posterPath: row.poster_path,
      backdropPath: row.backdrop_path,
      landscapePath: row.landscape_path,
      logoPath: row.logo_path,
      localizedLogos: safeParseJson<Record<string, string>>(row.localized_logos_json, {}),
      codecInfoJson: row.codec_info_json,
      folderMtime: row.folder_mtime,
    };
  }

  function getMediaByFolderPath(folderPath: string): MediaRecordPaths | null {
    const row = stmtGetMediaByFolder.get(folderPath) as any;
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      folderPath: row.folder_path,
      videoPath: row.video_path,
      posterPath: row.poster_path,
      backdropPath: row.backdrop_path,
      landscapePath: row.landscape_path,
      logoPath: row.logo_path,
      localizedLogos: safeParseJson<Record<string, string>>(row.localized_logos_json, {}),
      codecInfoJson: row.codec_info_json,
      folderMtime: row.folder_mtime,
    };
  }

  function getEpisodePaths(id: number): EpisodeRecordPaths | null {
    const row = stmtGetEpisodePaths.get(id) as any;
    if (!row) return null;
    return {
      id: row.id,
      showId: row.show_id,
      seasonId: row.season_id,
      seasonNumber: row.season_number,
      episodeNumber: row.episode_number,
      title: row.title,
      videoPath: row.video_path,
      thumbPath: row.thumb_path,
      codecInfoJson: row.codec_info_json,
    };
  }

  function getSeasonPosterPath(id: number): string | null {
    const row = stmtGetSeasonPoster.get(id) as { id: number; poster_path: string | null } | null;
    return row?.poster_path ?? null;
  }

  function deleteMediaById(id: number): void {
    const episodes = sql
      .prepare("SELECT id FROM episodes WHERE show_id = ?")
      .all(id) as Array<{ id: number }>;
    const tx = sql.transaction(() => {
      for (const ep of episodes) {
        sql.prepare("DELETE FROM subtitles WHERE owner_kind = 'episode' AND owner_id = ?").run(ep.id);
        sql.prepare("DELETE FROM watch_progress WHERE owner_kind = 'episode' AND owner_id = ?").run(ep.id);
      }
      sql.prepare("DELETE FROM subtitles WHERE owner_kind = 'movie' AND owner_id = ?").run(id);
      sql.prepare("DELETE FROM watch_progress WHERE owner_kind = 'movie' AND owner_id = ?").run(id);
      sql.prepare("DELETE FROM media_items WHERE id = ?").run(id);
    });
    tx();
  }

  function listAllFolderPaths(): Array<{ id: number; kind: MediaKind; folderPath: string }> {
    return (sql.prepare("SELECT id, kind, folder_path FROM media_items").all() as any[]).map((r) => ({
      id: r.id,
      kind: r.kind,
      folderPath: r.folder_path,
    }));
  }

  function deleteStaleEpisodes(showId: number, validVideoPaths: Set<string>): void {
    const rows = sql
      .prepare("SELECT id, video_path FROM episodes WHERE show_id = ?")
      .all(showId) as Array<{ id: number; video_path: string }>;
    for (const row of rows) {
      if (!validVideoPaths.has(row.video_path)) {
        sql.prepare("DELETE FROM subtitles WHERE owner_kind = 'episode' AND owner_id = ?").run(row.id);
        sql.prepare("DELETE FROM watch_progress WHERE owner_kind = 'episode' AND owner_id = ?").run(row.id);
        sql.prepare("DELETE FROM episodes WHERE id = ?").run(row.id);
      }
    }
    sql
      .prepare("DELETE FROM seasons WHERE show_id = ? AND id NOT IN (SELECT DISTINCT season_id FROM episodes WHERE show_id = ?)")
      .run(showId, showId);
  }

  function saveProgress(
    profileId: number,
    ownerKind: OwnerKind,
    ownerId: number,
    positionSec: number,
    durationSec: number,
  ): WatchProgress {
    let showId: number | null = null;
    if (ownerKind === "episode") {
      const ep = sql.prepare("SELECT show_id FROM episodes WHERE id = ?").get(ownerId) as { show_id: number } | null;
      showId = ep?.show_id ?? null;
    }
    const safePos = Math.max(0, positionSec);
    const safeDur = Math.max(0, durationSec);
    const completed = safeDur > 0 && safePos / safeDur >= 0.92 ? 1 : 0;
    const updatedAt = nowIso();

    sql
      .prepare(
        `INSERT INTO watch_progress (profile_id, owner_kind, owner_id, show_id, position_sec, duration_sec, completed, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, owner_kind, owner_id) DO UPDATE SET
           show_id = excluded.show_id,
           position_sec = excluded.position_sec,
           duration_sec = excluded.duration_sec,
           completed = excluded.completed,
           updated_at = excluded.updated_at`,
      )
      .run(profileId, ownerKind, ownerId, showId, safePos, safeDur, completed, updatedAt);

    return {
      ownerKind,
      ownerId,
      showId,
      positionSec: safePos,
      durationSec: safeDur,
      completed: completed === 1,
      updatedAt,
    };
  }

  function markWatched(
    profileId: number,
    ownerKind: OwnerKind,
    ownerId: number,
    completed: boolean,
  ): void {
    let showId: number | null = null;
    if (ownerKind === "episode") {
      const ep = sql.prepare("SELECT show_id FROM episodes WHERE id = ?").get(ownerId) as { show_id: number } | null;
      showId = ep?.show_id ?? null;
    }
    const updatedAt = nowIso();
    sql
      .prepare(
        `INSERT INTO watch_progress (profile_id, owner_kind, owner_id, show_id, position_sec, duration_sec, completed, updated_at)
         VALUES (?, ?, ?, ?, 0, 0, ?, ?)
         ON CONFLICT(profile_id, owner_kind, owner_id) DO UPDATE SET
           completed = excluded.completed,
           position_sec = CASE WHEN excluded.completed = 1 THEN duration_sec ELSE 0 END,
           updated_at = excluded.updated_at`,
      )
      .run(profileId, ownerKind, ownerId, showId, completed ? 1 : 0, updatedAt);
  }

  function deleteProgress(profileId: number, ownerKind: OwnerKind, ownerId: number): void {
    sql
      .prepare("DELETE FROM watch_progress WHERE profile_id = ? AND owner_kind = ? AND owner_id = ?")
      .run(profileId, ownerKind, ownerId);
  }

  function toggleWatchlist(profileId: number, mediaId: number): boolean {
    const existing = sql
      .prepare("SELECT 1 FROM watchlist WHERE profile_id = ? AND media_id = ?")
      .get(profileId, mediaId);
    if (existing) {
      sql.prepare("DELETE FROM watchlist WHERE profile_id = ? AND media_id = ?").run(profileId, mediaId);
      return false;
    }
    sql
      .prepare("INSERT INTO watchlist (profile_id, media_id, added_at) VALUES (?, ?, ?)")
      .run(profileId, mediaId, nowIso());
    return true;
  }

  function getMediaDetail(kind: MediaKind, id: number, profileId = 1): MediaDetail | null {
    const row = sql
      .prepare(
        `SELECT m.*, EXISTS(SELECT 1 FROM watchlist w WHERE w.profile_id = ? AND w.media_id = m.id) AS in_watchlist
         FROM media_items m WHERE m.id = ? AND m.kind = ?`,
      )
      .get(profileId, id, kind) as MediaRowDb | null;
    if (!row) return null;

    const item = mapMediaRow(row);
    const subtitles = kind === "movie" ? getSubtitles("movie", id) : [];

    let progress: WatchProgress | null = null;
    if (kind === "movie") {
      const p = sql
        .prepare("SELECT * FROM watch_progress WHERE profile_id = ? AND owner_kind = 'movie' AND owner_id = ?")
        .get(profileId, id) as any;
      if (p) {
        progress = {
          ownerKind: "movie",
          ownerId: id,
          showId: null,
          positionSec: p.position_sec,
          durationSec: p.duration_sec,
          completed: p.completed === 1,
          updatedAt: p.updated_at,
        };
      }
    }

    const seasons: Season[] = [];
    let nextEpisode: MediaDetail["nextEpisode"] = null;

    if (kind === "show") {
      const seasonRows = sql
        .prepare(
          "SELECT * FROM seasons WHERE show_id = ? ORDER BY CASE WHEN season_number = 0 THEN 999999 ELSE season_number END ASC",
        )
        .all(id) as any[];
      const epRows = sql
        .prepare(
          "SELECT * FROM episodes WHERE show_id = ? ORDER BY CASE WHEN season_number = 0 THEN 999999 ELSE season_number END ASC, episode_number ASC",
        )
        .all(id) as any[];
      const progressRows = sql
        .prepare("SELECT * FROM watch_progress WHERE profile_id = ? AND owner_kind = 'episode' AND show_id = ?")
        .all(profileId, id) as any[];
      const progMap = new Map<number, WatchProgress>();
      for (const p of progressRows) {
        progMap.set(p.owner_id, {
          ownerKind: "episode",
          ownerId: p.owner_id,
          showId: id,
          positionSec: p.position_sec,
          durationSec: p.duration_sec,
          completed: p.completed === 1,
          updatedAt: p.updated_at,
        });
      }

      const subRows = sql
        .prepare(
          "SELECT s.* FROM subtitles s JOIN episodes e ON e.id = s.owner_id WHERE s.owner_kind = 'episode' AND e.show_id = ? ORDER BY s.is_default DESC, s.source ASC, s.id ASC",
        )
        .all(id) as any[];
      const subMap = new Map<number, SubtitleTrack[]>();
      for (const sr of subRows) {
        const list = subMap.get(sr.owner_id) ?? [];
        list.push(mapSubtitle(sr));
        subMap.set(sr.owner_id, list);
      }

      const epBySeason = new Map<number, Episode[]>();
      const allEpisodes: Episode[] = [];
      for (const er of epRows) {
        const ep: Episode = {
          id: er.id,
          showId: er.show_id,
          seasonId: er.season_id,
          seasonNumber: er.season_number,
          episodeNumber: er.episode_number,
          title: er.title,
          plot: er.plot,
          rating: er.rating,
          runtimeMin: er.runtime_min,
          airDate: er.air_date,
          hasThumb: Boolean(er.thumb_path),
          fileSize: er.file_size ?? 0,
          codecInfo: safeParseJson<CodecInfo | null>(er.codec_info_json, null),
          subtitles: subMap.get(er.id) ?? [],
          progress: progMap.get(er.id) ?? null,
        };
        const arr = epBySeason.get(ep.seasonId) ?? [];
        arr.push(ep);
        epBySeason.set(ep.seasonId, arr);
        allEpisodes.push(ep);
      }

      for (const sr of seasonRows) {
        seasons.push({
          id: sr.id,
          showId: sr.show_id,
          seasonNumber: sr.season_number,
          title: sr.title || `Season ${sr.season_number}`,
          plot: sr.plot,
          hasPoster: Boolean(sr.poster_path),
          episodes: epBySeason.get(sr.id) ?? [],
        });
      }

      // Determine next episode: first unfinished episode after last watched, or currently in progress
      if (allEpisodes.length > 0) {
        const inProgress = allEpisodes
          .filter((e) => e.progress && !e.progress.completed && e.progress.positionSec > 5)
          .sort((a, b) => (b.progress!.updatedAt > a.progress!.updatedAt ? 1 : -1))[0];
        if (inProgress) {
          nextEpisode = {
            seasonNumber: inProgress.seasonNumber,
            episodeNumber: inProgress.episodeNumber,
            episodeId: inProgress.id,
            title: inProgress.title,
            positionSec: inProgress.progress!.positionSec,
            durationSec: inProgress.progress!.durationSec,
          };
        } else {
          const lastCompletedIdx = allEpisodes.reduce(
            (acc, ep, idx) => (ep.progress?.completed ? idx : acc),
            -1,
          );
          const candidate = allEpisodes[lastCompletedIdx + 1] ?? allEpisodes[0]!;
          nextEpisode = {
            seasonNumber: candidate.seasonNumber,
            episodeNumber: candidate.episodeNumber,
            episodeId: candidate.id,
            title: candidate.title,
            positionSec: candidate.progress?.completed ? 0 : (candidate.progress?.positionSec ?? 0),
            durationSec: candidate.progress?.durationSec ?? 0,
          };
        }
      }
    }

    return {
      ...item,
      progress,
      subtitles,
      seasons,
      nextEpisode,
    };
  }

  function queryLibrary(q: LibraryQuery = {}): MediaItem[] {
    const profileId = q.profileId ?? 1;
    const where: string[] = [];
    const args: Array<string | number> = [profileId];

    if (q.kind) {
      where.push("m.kind = ?");
      args.push(q.kind);
    }
    if (q.watchlistOnly) {
      where.push("EXISTS(SELECT 1 FROM watchlist w WHERE w.profile_id = ? AND w.media_id = m.id)");
      args.push(profileId);
    }
    if (q.genre) {
      where.push("LOWER(m.genres_json) LIKE ?");
      args.push(`%${q.genre.toLowerCase()}%`);
    }
    if (q.q && q.q.trim()) {
      const pattern = `%${q.q.trim().toLowerCase()}%`;
      where.push(
        "(LOWER(m.title) LIKE ? OR LOWER(COALESCE(m.original_title,'')) LIKE ? OR LOWER(m.localized_titles_json) LIKE ? OR LOWER(m.genres_json) LIKE ? OR LOWER(m.cast_json) LIKE ? OR LOWER(m.directors_json) LIKE ?)",
      );
      args.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    let orderBy = "COALESCE(m.date_added, m.updated_at) DESC, m.id DESC";
    if (q.sort === "title") orderBy = "LOWER(m.title) ASC";
    else if (q.sort === "rating") orderBy = "COALESCE(m.imdb_rating, m.rating, 0) DESC, LOWER(m.title) ASC";
    else if (q.sort === "year") orderBy = "COALESCE(m.year, 0) DESC, LOWER(m.title) ASC";

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rows = sql
      .prepare(
        `SELECT m.*, EXISTS(SELECT 1 FROM watchlist w WHERE w.profile_id = ? AND w.media_id = m.id) AS in_watchlist
         FROM media_items m ${whereSql} ORDER BY ${orderBy}`,
      )
      .all(...args) as MediaRowDb[];

    return rows.map(mapMediaRow);
  }

  function getHomeData(profileId = 1): HomeData {
    const allItems = queryLibrary({ profileId });
    const watchlist = allItems.filter((i) => i.inWatchlist);

    // Continue Watching (incomplete items only)
    const cwRows = sql
      .prepare(
        `SELECT wp.*,
          CASE WHEN wp.owner_kind = 'movie' THEN m.id ELSE s.id END AS media_id,
          CASE WHEN wp.owner_kind = 'movie' THEN 'movie' ELSE 'show' END AS kind,
          CASE WHEN wp.owner_kind = 'movie' THEN m.title ELSE s.title END AS title,
          CASE WHEN wp.owner_kind = 'movie' THEN m.localized_titles_json ELSE s.localized_titles_json END AS localized_titles_json,
          CASE WHEN wp.owner_kind = 'movie' THEN m.landscape_path ELSE s.landscape_path END AS landscape_path,
          CASE WHEN wp.owner_kind = 'movie' THEN m.backdrop_path ELSE s.backdrop_path END AS backdrop_path,
          CASE WHEN wp.owner_kind = 'movie' THEN m.logo_path ELSE s.logo_path END AS logo_path,
          CASE WHEN wp.owner_kind = 'movie' THEN m.localized_logos_json ELSE s.localized_logos_json END AS localized_logos_json,
          e.season_number, e.episode_number, e.title AS episode_title, e.thumb_path
        FROM watch_progress wp
        LEFT JOIN media_items m ON wp.owner_kind = 'movie' AND m.id = wp.owner_id
        LEFT JOIN episodes e ON wp.owner_kind = 'episode' AND e.id = wp.owner_id
        LEFT JOIN media_items s ON wp.owner_kind = 'episode' AND s.id = e.show_id
        WHERE wp.profile_id = ? AND wp.completed = 0 AND wp.position_sec > 0
          AND (m.id IS NOT NULL OR s.id IS NOT NULL)
        ORDER BY wp.updated_at DESC
        LIMIT 20`,
      )
      .all(profileId) as any[];

    const continueWatching: ContinueWatchingItem[] = cwRows.map((r) => ({
      mediaId: r.media_id,
      kind: r.kind,
      title: r.title,
      localizedTitles: safeParseJson<Record<string, string>>(r.localized_titles_json, {}),
      ownerKind: r.owner_kind,
      ownerId: r.owner_id,
      ...(r.owner_kind === "episode"
        ? {
            seasonNumber: r.season_number,
            episodeNumber: r.episode_number,
            episodeTitle: r.episode_title,
            hasThumb: Boolean(r.thumb_path),
          }
        : {}),
      positionSec: r.position_sec,
      durationSec: r.duration_sec,
      percent: r.duration_sec > 0 ? Math.min(99, Math.round((r.position_sec / r.duration_sec) * 100)) : 0,
      hasLandscape: Boolean(r.landscape_path),
      hasBackdrop: Boolean(r.backdrop_path),
      hasLogo: Boolean(r.logo_path || Object.keys(safeParseJson<Record<string, string>>(r.localized_logos_json, {})).length > 0),
      updatedAt: r.updated_at,
    }));

    // Hero: prioritize items with backdrop + logo and high rating
    const heroCandidates = allItems
      .filter((i) => i.hasBackdrop && i.hasLogo && i.plot)
      .sort((a, b) => (b.imdbRating ?? b.rating ?? 0) - (a.imdbRating ?? a.rating ?? 0));
    const heroItems = (heroCandidates.length > 0 ? heroCandidates : allItems.filter((i) => i.hasBackdrop)).slice(0, 6);

    const rows: MediaRowData[] = [];
    const recent = allItems.slice(0, 20);
    if (recent.length > 0) rows.push({ id: "recent", title: "Recently Added", items: recent });

    const topRated = [...allItems]
      .filter((i) => (i.imdbRating ?? i.rating ?? 0) > 0)
      .sort((a, b) => (b.imdbRating ?? b.rating ?? 0) - (a.imdbRating ?? a.rating ?? 0))
      .slice(0, 20);
    if (topRated.length > 0) rows.push({ id: "top-rated", title: "Top Rated", items: topRated });

    const movies = allItems.filter((i) => i.kind === "movie");
    if (movies.length > 0) rows.push({ id: "movies", title: "Movies", items: movies.slice(0, 24) });

    const shows = allItems.filter((i) => i.kind === "show");
    if (shows.length > 0) rows.push({ id: "shows", title: "TV Shows & Anime", items: shows.slice(0, 24) });

    // Dynamic genre rows (case-insensitive deduplication, minimum 4 titles)
    const genreMap = new Map<string, { label: string; items: MediaItem[] }>();
    for (const item of allItems) {
      for (const g of item.genres) {
        const key = g.trim().toLowerCase();
        if (!key) continue;
        const entry = genreMap.get(key) ?? { label: g.trim(), items: [] };
        if (!entry.items.includes(item)) entry.items.push(item);
        genreMap.set(key, entry);
      }
    }
    const sortedGenres = Array.from(genreMap.values()).sort((a, b) => b.items.length - a.items.length);
    for (const { label, items } of sortedGenres.slice(0, 6)) {
      if (items.length >= 4) {
        rows.push({
          id: `genre-${label.toLowerCase().replace(/\s+/g, "-")}`,
          title: label,
          items: items.slice(0, 20),
        });
      }
    }

    return {
      heroItems,
      continueWatching,
      watchlist,
      rows,
      genres: sortedGenres.map((g) => g.label).sort((a, b) => a.localeCompare(b, "pt-BR")),
    };
  }

  function listMissingMetadataMedia(): MediaRecordPaths[] {
    return (
      sql
        .prepare(
          "SELECT id, kind, title, folder_path, video_path, poster_path, backdrop_path, landscape_path, logo_path, localized_logos_json, codec_info_json, folder_mtime FROM media_items WHERE metadata_complete = 0 ORDER BY title ASC",
        )
        .all() as any[]
    ).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      folderPath: row.folder_path,
      videoPath: row.video_path,
      posterPath: row.poster_path,
      backdropPath: row.backdrop_path,
      landscapePath: row.landscape_path,
      logoPath: row.logo_path,
      localizedLogos: safeParseJson<Record<string, string>>(row.localized_logos_json, {}),
      codecInfoJson: row.codec_info_json,
      folderMtime: row.folder_mtime,
    }));
  }

  function getCounts(): {
    moviesCount: number;
    showsCount: number;
    episodesCount: number;
    missingMetadataCount: number;
  } {
    const moviesCount = (sql.prepare("SELECT COUNT(*) as c FROM media_items WHERE kind = 'movie'").get() as { c: number }).c;
    const showsCount = (sql.prepare("SELECT COUNT(*) as c FROM media_items WHERE kind = 'show'").get() as { c: number }).c;
    const episodesCount = (sql.prepare("SELECT COUNT(*) as c FROM episodes").get() as { c: number }).c;
    const missingMetadataCount = (
      sql.prepare("SELECT COUNT(*) as c FROM media_items WHERE metadata_complete = 0").get() as { c: number }
    ).c;
    return { moviesCount, showsCount, episodesCount, missingMetadataCount };
  }

  function listImdbIds(): Array<{ id: number; imdbId: string; hasImdbRating: boolean }> {
    return (
      sql
        .prepare(
          "SELECT id, imdb_id, imdb_rating FROM media_items WHERE imdb_id IS NOT NULL AND TRIM(imdb_id) != ''",
        )
        .all() as Array<{ id: number; imdb_id: string; imdb_rating: number | null }>
    ).map((r) => ({
      id: r.id,
      imdbId: r.imdb_id.trim(),
      hasImdbRating: r.imdb_rating !== null && r.imdb_rating !== undefined,
    }));
  }

  function updateImdbRatings(
    entries: Array<{ imdbId: string; rating: number; votes: number }>,
  ): number {
    if (entries.length === 0) return 0;
    const stmt = sql.prepare(
      "UPDATE media_items SET imdb_rating = ?, imdb_votes = ? WHERE imdb_id = ?",
    );
    let updated = 0;
    const tx = sql.transaction((rows: Array<{ imdbId: string; rating: number; votes: number }>) => {
      for (const row of rows) {
        const res = stmt.run(row.rating, row.votes, row.imdbId);
        updated += res.changes;
      }
    });
    tx(entries);
    return updated;
  }

  function getMetaValue(key: string): string | null {
    const row = sql.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | null;
    return row?.value ?? null;
  }

  function setMetaValue(key: string, value: string): void {
    stmtSetSetting.run(key, value);
  }

  function updatePosterLogoPosition(
    kind: MediaKind,
    id: number,
    position: PosterLogoPosition,
  ): boolean {
    const normalized = normalizePosterLogoPosition(position);
    const res = sql
      .prepare("UPDATE media_items SET poster_logo_position = ?, updated_at = ? WHERE id = ? AND kind = ?")
      .run(normalized, nowIso(), id, kind);
    return res.changes > 0;
  }

  function updateLocalizedTitles(
    kind: MediaKind,
    id: number,
    patch: { originalTitle?: string | null; localizedTitles: Record<string, string> },
  ): { originalTitle: string | null; localizedTitles: Record<string, string> } | null {
    const row = sql
      .prepare("SELECT id, original_title FROM media_items WHERE id = ? AND kind = ?")
      .get(id, kind) as { id: number; original_title: string | null } | null;
    if (!row) return null;
    const nextOriginal =
      patch.originalTitle !== undefined ? patch.originalTitle : row.original_title;
    sql
      .prepare(
        "UPDATE media_items SET original_title = ?, localized_titles_json = ?, updated_at = ? WHERE id = ? AND kind = ?",
      )
      .run(nextOriginal, JSON.stringify(patch.localizedTitles), nowIso(), id, kind);
    return { originalTitle: nextOriginal, localizedTitles: patch.localizedTitles };
  }

  function listMediaWithTmdbId(): Array<{
    id: number;
    kind: MediaKind;
    title: string;
    tmdbId: string;
    folderPath: string;
    localizedTitles: Record<string, string>;
  }> {
    return (
      sql
        .prepare(
          "SELECT id, kind, title, tmdb_id, folder_path, localized_titles_json FROM media_items WHERE tmdb_id IS NOT NULL AND TRIM(tmdb_id) != '' ORDER BY title ASC",
        )
        .all() as Array<{
        id: number;
        kind: MediaKind;
        title: string;
        tmdb_id: string;
        folder_path: string;
        localized_titles_json: string;
      }>
    ).map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      tmdbId: r.tmdb_id.trim(),
      folderPath: r.folder_path,
      localizedTitles: safeParseJson<Record<string, string>>(r.localized_titles_json, {}),
    }));
  }

  function close(): void {
    sql.close();
  }

  return {
    getSettings,
    updateSettings,
    getMetaValue,
    setMetaValue,
    listProfiles,
    getProfile,
    createProfile,
    updateProfile,
    deleteProfile,
    upsertMedia,
    upsertSeason,
    upsertEpisode,
    replaceExternalSubtitles,
    replaceEmbeddedSubtitles,
    updateCodecInfo,
    getSubtitles,
    getSubtitleById,
    getMediaPaths,
    getMediaByFolderPath,
    getEpisodePaths,
    getSeasonPosterPath,
    deleteMediaById,
    listAllFolderPaths,
    deleteStaleEpisodes,
    saveProgress,
    markWatched,
    deleteProgress,
    toggleWatchlist,
    getMediaDetail,
    queryLibrary,
    getHomeData,
    listMissingMetadataMedia,
    listImdbIds,
    updateImdbRatings,
    updatePosterLogoPosition,
    updateLocalizedTitles,
    listMediaWithTmdbId,
    getCounts,
    close,
  };
}

export type CineVaultDb = ReturnType<typeof createDb>;
