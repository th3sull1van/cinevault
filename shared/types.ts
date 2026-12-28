/**
 * @module shared/types
 * Single source of truth for data contracts shared between `server/` and `web/`.
 * Contains TypeScript types only (0 bytes at runtime).
 */

export type MediaKind = "movie" | "show";
export type OwnerKind = "movie" | "episode";
export type DefaultPlayer = "web" | "native";
export type SubtitleSize = "sm" | "md" | "lg" | "xl";
export type SubtitleStyle = "netflix" | "yellow" | "subtle" | "contrast";
export type PosterLogoPosition = "bottom" | "center" | "top";

export interface CastMember {
  name: string;
  role: string;
}

export interface SubtitlePrefs {
  language: string;
  size: SubtitleSize;
  style: SubtitleStyle;
  syncOffset: number;
}

export interface Profile {
  id: number;
  name: string;
  avatarBg: string;
  avatarIcon: string;
  subtitlePrefs: SubtitlePrefs;
  defaultPlayer: DefaultPlayer;
  createdAt: string;
}

export interface AudioTrack {
  /** Relative index among audio streams (used in -map 0:a:<index>). */
  index: number;
  /** Absolute stream index reported by ffprobe. */
  streamIndex: number;
  codec: string;
  channels: number;
  channelLayout: string | null;
  language: string;
  label: string;
  webCompatible: boolean;
}

export interface VideoInfo {
  codec: string;
  width: number;
  height: number;
  resolutionLabel: string;
  pixFmt: string | null;
  bitDepth: number | null;
}

export interface CodecInfo {
  durationSec: number;
  container: string;
  video: VideoInfo | null;
  audioTracks: AudioTrack[];
  needsAudioCompat: boolean;
}

export interface SubtitleTrack {
  id: number;
  ownerKind: OwnerKind;
  ownerId: number;
  source: "external" | "embedded";
  streamIndex: number | null;
  filePath: string | null;
  language: string;
  label: string;
  format: string;
  isDefault: boolean;
}

export interface WatchProgress {
  ownerKind: OwnerKind;
  ownerId: number;
  showId: number | null;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: string;
}

export interface MediaItem {
  id: number;
  kind: MediaKind;
  title: string;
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
  cast: CastMember[];
  directors: string[];
  studios: string[];
  tmdbId: string | null;
  imdbId: string | null;
  imdbRating: number | null;
  imdbVotes: number | null;
  tvdbId: string | null;
  collectionId: string | null;
  trailerYoutubeId: string | null;
  hasPoster: boolean;
  hasBackdrop: boolean;
  hasLandscape: boolean;
  hasLogo: boolean;
  posterLogoPosition: PosterLogoPosition;
  availableLogoLangs?: string[];
  fileSize: number;
  codecInfo: CodecInfo | null;
  dateAdded: string | null;
  metadataComplete: boolean;
  inWatchlist?: boolean;
  progress?: WatchProgress | null;
}

export interface Episode {
  id: number;
  showId: number;
  seasonId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  plot: string | null;
  rating: number | null;
  runtimeMin: number | null;
  airDate: string | null;
  hasThumb: boolean;
  fileSize: number;
  codecInfo: CodecInfo | null;
  subtitles?: SubtitleTrack[];
  progress?: WatchProgress | null;
}

export interface Season {
  id: number;
  showId: number;
  seasonNumber: number;
  title: string;
  plot: string | null;
  hasPoster: boolean;
  episodes: Episode[];
}

export interface MediaDetail extends MediaItem {
  subtitles: SubtitleTrack[];
  seasons: Season[];
  nextEpisode?: {
    seasonNumber: number;
    episodeNumber: number;
    episodeId: number;
    title: string;
    positionSec: number;
    durationSec: number;
  } | null;
}

export interface ContinueWatchingItem {
  mediaId: number;
  kind: MediaKind;
  title: string;
  localizedTitles?: Record<string, string>;
  ownerKind: OwnerKind;
  ownerId: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  positionSec: number;
  durationSec: number;
  percent: number;
  hasLandscape: boolean;
  hasBackdrop: boolean;
  hasLogo: boolean;
  hasThumb?: boolean;
  updatedAt: string;
}

export interface MediaRowData {
  id: string;
  title: string;
  items: MediaItem[];
}

export interface HomeData {
  heroItems: MediaItem[];
  continueWatching: ContinueWatchingItem[];
  watchlist: MediaItem[];
  rows: MediaRowData[];
  genres: string[];
}

export interface AppSettings {
  moviesPath: string;
  showsPath: string;
  tmdbApiKey: string;
  tmdbLanguage: string;
  writeLocalMetadata: boolean;
  scanIntervalMin: number;
  nativePlayerCmd: string;
  port: number;
}

export interface ScanStatus {
  running: boolean;
  phase: "idle" | "movies" | "shows" | "cleanup" | "enrich" | "done" | "error";
  currentItem: string;
  processed: number;
  total: number;
  moviesCount: number;
  showsCount: number;
  episodesCount: number;
  lastScanAt: string | null;
  lastDurationMs: number | null;
  error: string | null;
}

export interface TmdbStatus {
  running: boolean;
  currentItem: string;
  processed: number;
  total: number;
  updated: number;
  failed: number;
  lastRunAt: string | null;
  error: string | null;
}

export interface ImdbSyncStatus {
  running: boolean;
  matched: number;
  totalWithImdbId: number;
  lastSyncAt: string | null;
  error: string | null;
}

export interface TmdbSearchResult {
  tmdbId: number;
  kind: MediaKind;
  title: string;
  originalTitle: string;
  year: number | null;
  overview: string;
  rating: number | null;
  posterUrl: string | null;
}

export interface SystemInfo {
  appName: string;
  version: string;
  port: number;
  lanIps: string[];
  lanUrls: string[];
  moviesCount: number;
  showsCount: number;
  episodesCount: number;
  missingMetadataCount: number;
  ffmpegAvailable: boolean;
  rssMemoryMb: number;
  uptimeSec: number;
  tmdbConfigured: boolean;
  imageCacheVersion: number;
}

export interface AuthStatus {
  enabled: boolean;
  configured: boolean;
  authenticated: boolean;
  username: string | null;
}
