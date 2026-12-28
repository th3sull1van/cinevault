/**
 * @module web/src/api
 * Typed REST client backed by the shared contracts in `shared/types.ts`.
 */

import type {
  AppSettings,
  AuthStatus,
  CodecInfo,
  DefaultPlayer,
  HomeData,
  ImdbSyncStatus,
  MediaDetail,
  MediaItem,
  MediaKind,
  OwnerKind,
  PosterLogoPosition,
  Profile,
  ScanStatus,
  SubtitlePrefs,
  SubtitleTrack,
  SystemInfo,
  TmdbSearchResult,
  TmdbStatus,
} from "../../shared/types";

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;

  constructor(message: string, status: number, code?: string, retryAfterSec?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** Registers a callback invoked on any 401 response outside `/api/auth/login` and `/api/auth/status`. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init?.headers,
    ...init,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let code: string | undefined;
    let retryAfterSec: number | undefined;
    try {
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        retryAfterSec?: number;
      };
      if (data.error) msg = data.error;
      if (data.code) code = data.code;
      if (typeof data.retryAfterSec === "number") retryAfterSec = data.retryAfterSec;
    } catch {
      // ignore
    }
    if (
      res.status === 401 &&
      !url.startsWith("/api/auth/login") &&
      !url.startsWith("/api/auth/status")
    ) {
      unauthorizedHandler?.();
    }
    throw new ApiError(msg, res.status, code, retryAfterSec);
  }
  return res.json() as Promise<T>;
}

let imageCacheVersion = "";

/** Updates the global image cache-busting query token appended to `/api/image/*` URLs. */
export function setImageCacheVersion(v: number | string | null | undefined): void {
  imageCacheVersion = v != null && String(v).trim() ? String(v).trim() : "";
}

export function imageUrl(
  kind: "movie" | "show" | "season" | "episode",
  id: number,
  slot: "poster" | "backdrop" | "landscape" | "logo" | "thumb",
  w = 600,
  lang?: string,
): string {
  const langQuery = slot === "logo" && lang ? `&lang=${encodeURIComponent(lang)}` : "";
  const versionQuery = imageCacheVersion ? `&v=${encodeURIComponent(imageCacheVersion)}` : "";
  return `/api/image/${kind}/${id}/${slot}?w=${w}${langQuery}${versionQuery}`;
}

export const api = {
  authStatus: () => req<AuthStatus>("/api/auth/status"),
  login: (username: string, password: string) =>
    req<{ ok: boolean; username: string | null }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  createMediaToken: (ownerKind: OwnerKind, ownerId: number) =>
    req<{ token: string | null; expiresAt: number | null }>("/api/auth/media-token", {
      method: "POST",
      body: JSON.stringify({ ownerKind, ownerId }),
    }),

  systemInfo: () => req<SystemInfo>("/api/system/info"),
  getSettings: () => req<AppSettings>("/api/settings"),
  updateSettings: (patch: Partial<AppSettings>) =>
    req<AppSettings>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),

  listProfiles: () => req<Profile[]>("/api/profiles"),
  createProfile: (input: { name: string; avatarBg: string; avatarIcon: string; defaultPlayer?: DefaultPlayer }) =>
    req<Profile>("/api/profiles", { method: "POST", body: JSON.stringify(input) }),
  updateProfile: (
    id: number,
    patch: Partial<{ name: string; avatarBg: string; avatarIcon: string; defaultPlayer: DefaultPlayer; subtitlePrefs: Partial<SubtitlePrefs> }>,
  ) => req<Profile>(`/api/profiles/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deleteProfile: (id: number) => req<{ ok: boolean }>(`/api/profiles/${id}`, { method: "DELETE" }),

  getHome: (profileId: number) => req<HomeData>(`/api/home?profileId=${profileId}`),
  queryLibrary: (params: {
    profileId: number;
    kind?: MediaKind;
    genre?: string;
    q?: string;
    sort?: "recent" | "title" | "rating" | "year";
    watchlist?: boolean;
  }) => {
    const sp = new URLSearchParams({ profileId: String(params.profileId) });
    if (params.kind) sp.set("kind", params.kind);
    if (params.genre) sp.set("genre", params.genre);
    if (params.q) sp.set("q", params.q);
    if (params.sort) sp.set("sort", params.sort);
    if (params.watchlist) sp.set("watchlist", "1");
    return req<MediaItem[]>(`/api/library?${sp.toString()}`);
  },

  getMediaDetail: (kind: MediaKind, id: number, profileId: number) =>
    req<MediaDetail>(`/api/media/${kind}/${id}?profileId=${profileId}`),
  updatePosterLogoPosition: (kind: MediaKind, id: number, posterLogoPosition: PosterLogoPosition) =>
    req<{ ok: boolean; posterLogoPosition: PosterLogoPosition }>(`/api/media/${kind}/${id}/display`, {
      method: "PATCH",
      body: JSON.stringify({ posterLogoPosition }),
    }),
  updateMediaTitles: (
    kind: MediaKind,
    id: number,
    payload: { originalTitle?: string | null; localizedTitles: Record<string, string> },
  ) =>
    req<{ ok: boolean; originalTitle: string | null; localizedTitles: Record<string, string> }>(
      `/api/media/${kind}/${id}/titles`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  deleteMedia: (kind: MediaKind, id: number) =>
    req<{ ok: boolean; id: number; kind: MediaKind; deletedFiles: boolean }>(
      `/api/media/${kind}/${id}`,
      { method: "DELETE" },
    ),
  probeMedia: (ownerKind: OwnerKind, ownerId: number) =>
    req<{ codec: CodecInfo; subtitles: SubtitleTrack[] }>(`/api/media/${ownerKind}/${ownerId}/probe`, {
      method: "POST",
    }),

  saveProgress: (profileId: number, ownerKind: OwnerKind, ownerId: number, positionSec: number, durationSec: number) =>
    req("/api/progress", {
      method: "POST",
      body: JSON.stringify({ profileId, ownerKind, ownerId, positionSec, durationSec }),
    }),
  markWatched: (profileId: number, ownerKind: OwnerKind, ownerId: number, completed: boolean) =>
    req<{ ok: boolean }>("/api/progress/mark-watched", {
      method: "POST",
      body: JSON.stringify({ profileId, ownerKind, ownerId, completed }),
    }),
  removeProgress: (profileId: number, ownerKind: OwnerKind, ownerId: number) =>
    req<{ ok: boolean }>(
      `/api/progress?profileId=${profileId}&ownerKind=${ownerKind}&ownerId=${ownerId}`,
      { method: "DELETE" },
    ),
  toggleWatchlist: (profileId: number, mediaId: number) =>
    req<{ inWatchlist: boolean }>("/api/watchlist/toggle", {
      method: "POST",
      body: JSON.stringify({ profileId, mediaId }),
    }),

  startScan: (force = false) =>
    req<ScanStatus>("/api/scan", { method: "POST", body: JSON.stringify({ force }) }),
  scanStatus: () => req<ScanStatus>("/api/scan/status"),
  clearImageCache: () =>
    req<{ ok: boolean; imageCacheVersion: number }>("/api/cache/clear", { method: "POST" }),

  tmdbSearch: (kind: MediaKind, q: string, year?: number | null) => {
    const sp = new URLSearchParams({ kind, q });
    if (year) sp.set("year", String(year));
    return req<TmdbSearchResult[]>(`/api/tmdb/search?${sp.toString()}`);
  },
  tmdbApply: (kind: MediaKind, id: number, tmdbId: number) =>
    req<MediaDetail>(`/api/tmdb/apply/${kind}/${id}`, {
      method: "POST",
      body: JSON.stringify({ tmdbId }),
    }),
  tmdbEnrichMissing: () => req<TmdbStatus>("/api/tmdb/enrich-missing", { method: "POST" }),
  tmdbSyncTranslations: () => req<TmdbStatus>("/api/tmdb/sync-translations", { method: "POST" }),
  tmdbStatus: () => req<TmdbStatus>("/api/tmdb/status"),

  imdbSync: (force = false) =>
    req<ImdbSyncStatus>("/api/imdb/sync", { method: "POST", body: JSON.stringify({ force }) }),
  imdbStatus: () => req<ImdbSyncStatus>("/api/imdb/status"),

  playNativeHost: (ownerKind: OwnerKind, ownerId: number) =>
    req<{ ok: boolean }>(`/api/play-native/${ownerKind}/${ownerId}`, { method: "POST" }),
};
