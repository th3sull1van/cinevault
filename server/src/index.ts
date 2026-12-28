/**
 * @module server/src/index
 * CineVault HTTP server (`Bun.serve`). Exports `createServer()` for isolated tests
 * and starts listening on `0.0.0.0:8096` when executed directly.
 */

import { existsSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import type { AuthStatus, CodecInfo, MediaKind, OwnerKind, PosterLogoPosition, SystemInfo } from "../../shared/types";
import { createAuthManager, resolveAuthConfigFromEnv, type AuthOptions } from "./auth";
import {
  APP_NAME,
  APP_VERSION,
  DB_PATH,
  getLanIps,
  HLS_CACHE_DIR,
  IMAGE_CACHE_DIR,
  LOGO_CACHE_DIR,
  SUB_CACHE_DIR,
  WEB_DIST_DIR,
} from "./config";
import { createDb, type CineVaultDb } from "./db";
import { createHlsManager } from "./hls";
import { createImdbRatingsSync } from "./imdb";
import {
  createImageCache,
  listCachedLogoLangs,
  normalizeLogoLang,
  resolveLocalizedLogoPath,
  type ImageSlot,
} from "./images";
import { probeMedia } from "./probe";
import { assertSafeMediaFolderPath, removeCachedMediaLogos } from "./mediaDelete";
import { createScanner } from "./scanner";
import {
  buildM3uPlaylist,
  handleCompatStream,
  handleDirectStream,
  launchNativePlayer,
} from "./streaming";
import { getSubtitleVtt } from "./subtitles";
import { createTmdbClient } from "./tmdb";

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorJson(message: string, status = 400): Response {
  return json({ error: message }, status);
}

function checkFfmpeg(): boolean {
  try {
    return Boolean(Bun.which("ffmpeg") && Bun.which("ffprobe"));
  } catch {
    return false;
  }
}

export interface ServerOptions {
  db?: CineVaultDb;
  port?: number;
  hostname?: string;
  autoScan?: boolean;
  auth?: AuthOptions;
  webDistDir?: string;
  imageCacheDir?: string;
  logoCacheDir?: string;
  subCacheDir?: string;
  hlsCacheDir?: string;
  imdbFetchFn?: typeof fetch;
}

/** Creates and starts the CineVault server. */
export function createServer(opts: ServerOptions = {}) {
  const startedAt = Date.now();
  const db = opts.db ?? createDb(DB_PATH);
  const webDistDir = opts.webDistDir ?? WEB_DIST_DIR;
  const imageCacheDir = opts.imageCacheDir ?? IMAGE_CACHE_DIR;
  const logoCacheDir = opts.logoCacheDir ?? LOGO_CACHE_DIR;
  const subCacheDir = opts.subCacheDir ?? SUB_CACHE_DIR;
  const hlsCacheDir = opts.hlsCacheDir ?? HLS_CACHE_DIR;
  const ffmpegAvailable = checkFfmpeg();

  const imageCache = createImageCache(imageCacheDir);
  const hlsManager = createHlsManager(hlsCacheDir);
  const imdbSync = createImdbRatingsSync(db, { fetchFn: opts.imdbFetchFn });
  const authManager = createAuthManager(opts.auth ?? resolveAuthConfigFromEnv(), {
    get: () => db.getMetaValue("authSecret"),
    set: (val) => db.setMetaValue("authSecret", val),
  });

  function getImageCacheVersion(): number {
    const raw = db.getMetaValue("imageCacheVersion");
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    const initial = Date.now();
    db.setMetaValue("imageCacheVersion", String(initial));
    return initial;
  }

  function bumpImageCacheVersion(): number {
    const next = Math.max(Date.now(), getImageCacheVersion() + 1);
    db.setMetaValue("imageCacheVersion", String(next));
    return next;
  }

  const tmdb = createTmdbClient(db, {
    logoCacheDir,
    onImageUpdated: () => {
      imageCache.clearCache();
      bumpImageCacheVersion();
    },
  });
  const scanner = createScanner(db, {
    onScanComplete: () => {
      const s = db.getSettings();
      if (s.tmdbApiKey && db.getCounts().missingMetadataCount > 0) {
        void tmdb.enrichMissingMetadata();
      }
      if (opts.autoScan !== false) {
        void imdbSync.sync(false);
      }
    },
  });

  const configuredPort = opts.port ?? db.getSettings().port ?? 8096;
  const hostname = opts.hostname ?? (process.env.CINEVAULT_HOST?.trim() || "0.0.0.0");

  function resolveOwnerVideo(ownerKind: OwnerKind, ownerId: number): { videoPath: string | null; title: string; codecInfoJson: string | null } | null {
    if (ownerKind === "movie") {
      const m = db.getMediaPaths(ownerId);
      if (!m || m.kind !== "movie") return null;
      return { videoPath: m.videoPath, title: m.title, codecInfoJson: m.codecInfoJson };
    }
    const ep = db.getEpisodePaths(ownerId);
    if (!ep) return null;
    const show = db.getMediaPaths(ep.showId);
    const label = `${show?.title ?? "Show"} - S${ep.seasonNumber}E${ep.episodeNumber} - ${ep.title}`;
    return { videoPath: ep.videoPath, title: label, codecInfoJson: ep.codecInfoJson };
  }

  async function ensureProbed(ownerKind: OwnerKind, ownerId: number): Promise<CodecInfo> {
    const target = resolveOwnerVideo(ownerKind, ownerId);
    if (!target?.videoPath) throw new Error("Video not found.");
    if (target.codecInfoJson) {
      try {
        return JSON.parse(target.codecInfoJson) as CodecInfo;
      } catch {
        // re-probe if corrupted
      }
    }
    const result = await probeMedia(target.videoPath);
    db.updateCodecInfo(ownerKind, ownerId, result.codec);
    db.replaceEmbeddedSubtitles(ownerKind, ownerId, result.embeddedSubtitles);
    return result.codec;
  }

  function resolveImagePath(kind: string, id: number, slot: ImageSlot, lang?: string | null): string | null {
    if (kind === "season") {
      return db.getSeasonPosterPath(id);
    }
    if (kind === "episode") {
      const ep = db.getEpisodePaths(id);
      if (!ep) return null;
      if (ep.thumbPath) return ep.thumbPath;
      const show = db.getMediaPaths(ep.showId);
      return show?.backdropPath ?? show?.landscapePath ?? null;
    }
    const m = db.getMediaPaths(id);
    if (!m) return null;
    if (slot === "poster") return m.posterPath;
    if (slot === "logo") {
      return resolveLocalizedLogoPath({
        kind: kind === "show" ? "show" : "movie",
        id,
        lang,
        defaultLogoPath: m.logoPath,
        folderLogos: m.localizedLogos,
        logoCacheDir,
      });
    }
    if (slot === "landscape") return m.landscapePath ?? m.backdropPath;
    if (slot === "backdrop") return m.backdropPath ?? m.landscapePath;
    return m.backdropPath ?? m.landscapePath ?? m.posterPath;
  }

  function serveStatic(pathname: string): Response {
    const safeRel = normalize(pathname === "/" ? "index.html" : pathname).replace(/^(\.\.(\/|\\|$))+/, "");
    let fullPath = join(webDistDir, safeRel);
    if (!existsSync(fullPath) || statSync(fullPath).isDirectory()) {
      fullPath = join(webDistDir, "index.html");
    }
    if (!existsSync(fullPath)) {
      return new Response("Frontend not built yet. Run: bun run build:web", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const ext = extname(fullPath).toLowerCase();
    const isAsset = pathname.startsWith("/assets/");
    return new Response(Bun.file(fullPath), {
      headers: {
        "Content-Type": STATIC_MIME[ext] ?? "application/octet-stream",
        "Cache-Control": isAsset ? "public, max-age=31536000, immutable" : "no-cache",
      },
    });
  }

  const server = Bun.serve({
    hostname,
    port: configuredPort,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url);
      const path = url.pathname;
      const method = req.method;

      if (method === "OPTIONS") {
        return new Response(null, { status: 204 });
      }

      if (!path.startsWith("/api/")) {
        return serveStatic(path);
      }

      try {
        // Health & Public Auth endpoints
        if (path === "/api/health" && method === "GET") {
          return json({ ok: true, uptimeSec: Math.floor((Date.now() - startedAt) / 1000) });
        }

        if (path === "/api/auth/status" && method === "GET") {
          const status: AuthStatus = authManager.getStatus(req);
          return json(status);
        }

        if (path === "/api/auth/login" && method === "POST") {
          if (!authManager.enabled) {
            return json({ ok: true, username: null });
          }
          const body = (await req.json().catch(() => ({}))) as {
            username?: unknown;
            password?: unknown;
          };
          const ip = authManager.getClientIp(req, server.requestIP(req)?.address);
          const result = await authManager.verifyLogin(
            typeof body.username === "string" ? body.username : "",
            typeof body.password === "string" ? body.password : "",
            ip,
          );
          if (!result.ok) {
            const headers: Record<string, string> = {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            };
            if (result.retryAfterSec) {
              headers["Retry-After"] = String(result.retryAfterSec);
            }
            return new Response(
              JSON.stringify({
                error: result.error,
                code: result.code,
                ...(result.retryAfterSec ? { retryAfterSec: result.retryAfterSec } : {}),
              }),
              { status: result.status, headers },
            );
          }
          const secure = authManager.isSecureRequest(req, url);
          return new Response(JSON.stringify({ ok: true, username: result.username }), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "Set-Cookie": authManager.buildSessionCookie(result.username, secure),
            },
          });
        }

        if (path === "/api/auth/logout" && method === "POST") {
          const secure = authManager.isSecureRequest(req, url);
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "Set-Cookie": authManager.buildClearSessionCookie(secure),
            },
          });
        }

        // Global auth gate for all remaining /api/* routes when authentication is enabled
        if (authManager.enabled) {
          const session = authManager.getSession(req);
          if (!session) {
            let tokenAllowed = false;
            const queryToken = url.searchParams.get("token");
            if (queryToken && (method === "GET" || method === "HEAD")) {
              const streamTokenMatch = path.match(
                /^\/api\/(?:stream\/(movie|episode)\/(\d+)(?:\/compat)?|hls\/(movie|episode)\/(\d+)\/(?:index\.m3u8|init\.mp4|seg_\d+\.m4s)|playlist\/(movie|episode)\/(\d+)\.m3u)$/,
              );
              if (streamTokenMatch) {
                const tkKind = (streamTokenMatch[1] ?? streamTokenMatch[3] ?? streamTokenMatch[5]) as OwnerKind;
                const tkId = Number.parseInt(
                  streamTokenMatch[2] ?? streamTokenMatch[4] ?? streamTokenMatch[6]!,
                  10,
                );
                tokenAllowed = authManager.verifyMediaToken(queryToken, tkKind, tkId);
              } else if (method === "GET") {
                const subTokenMatch = path.match(/^\/api\/subtitles\/(\d+)\.vtt$/);
                if (subTokenMatch) {
                  const subTrack = db.getSubtitleById(Number.parseInt(subTokenMatch[1]!, 10));
                  if (subTrack) {
                    tokenAllowed = authManager.verifyMediaToken(
                      queryToken,
                      subTrack.ownerKind,
                      subTrack.ownerId,
                    );
                  }
                }
              }
            }
            if (!tokenAllowed) {
              return new Response(
                JSON.stringify({ error: "Authentication required.", code: "UNAUTHORIZED" }),
                {
                  status: 401,
                  headers: {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                    "WWW-Authenticate": "Cookie",
                  },
                },
              );
            }
          }
        }

        if (path === "/api/auth/media-token" && method === "POST") {
          const body = (await req.json().catch(() => ({}))) as {
            ownerKind?: unknown;
            ownerId?: unknown;
          };
          const ownerKind: OwnerKind | null =
            body.ownerKind === "movie" || body.ownerKind === "episode" ? body.ownerKind : null;
          const ownerId = Number.parseInt(String(body.ownerId ?? ""), 10);
          if (!ownerKind || !Number.isFinite(ownerId) || ownerId <= 0) {
            return errorJson("Invalid ownerKind or ownerId.", 400);
          }
          return json(authManager.createMediaToken(ownerKind, ownerId));
        }

        if (path === "/api/system/info" && method === "GET") {
          const counts = db.getCounts();
          const lanIps = getLanIps();
          const actualPort = server.port ?? configuredPort;
          const info: SystemInfo = {
            appName: APP_NAME,
            version: APP_VERSION,
            port: actualPort,
            lanIps,
            lanUrls: lanIps.map((ip) => `http://${ip}:${actualPort}`),
            ...counts,
            ffmpegAvailable,
            rssMemoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
            uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
            tmdbConfigured: Boolean(db.getSettings().tmdbApiKey.trim()),
            imageCacheVersion: getImageCacheVersion(),
          };
          return json(info);
        }

        // Settings
        if (path === "/api/settings") {
          if (method === "GET") return json(db.getSettings());
          if (method === "PUT") {
            const body = (await req.json()) as Record<string, unknown>;
            const updated = db.updateSettings(body);
            scanner.startScheduler();
            return json(updated);
          }
        }

        // Profiles
        if (path === "/api/profiles") {
          if (method === "GET") return json(db.listProfiles());
          if (method === "POST") {
            const body = (await req.json()) as any;
            return json(db.createProfile(body), 201);
          }
        }
        const profileMatch = path.match(/^\/api\/profiles\/(\d+)$/);
        if (profileMatch) {
          const id = Number.parseInt(profileMatch[1]!, 10);
          if (method === "PUT") {
            const body = (await req.json()) as any;
            const updated = db.updateProfile(id, body);
            return updated ? json(updated) : errorJson("Profile not found.", 404);
          }
          if (method === "DELETE") {
            db.deleteProfile(id);
            return json({ ok: true });
          }
        }

        // Home & Library
        if (path === "/api/home" && method === "GET") {
          const profileId = Number.parseInt(url.searchParams.get("profileId") ?? "1", 10) || 1;
          return json(db.getHomeData(profileId));
        }

        if (path === "/api/library" && method === "GET") {
          const kindParam = url.searchParams.get("kind");
          const kind = kindParam === "movie" || kindParam === "show" ? kindParam : undefined;
          const sortParam = url.searchParams.get("sort");
          const sort =
            sortParam === "recent" || sortParam === "title" || sortParam === "rating" || sortParam === "year"
              ? sortParam
              : "recent";
          const profileId = Number.parseInt(url.searchParams.get("profileId") ?? "1", 10) || 1;
          const watchlistOnly = url.searchParams.get("watchlist") === "1";
          return json(
            db.queryLibrary({
              kind,
              genre: url.searchParams.get("genre") ?? undefined,
              q: url.searchParams.get("q") ?? undefined,
              sort,
              profileId,
              watchlistOnly,
            }),
          );
        }

        // Media Detail & Probe
        const probeMatch = path.match(/^\/api\/media\/(movie|episode)\/(\d+)\/probe$/);
        if (probeMatch && method === "POST") {
          const ownerKind = probeMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(probeMatch[2]!, 10);
          const codec = await ensureProbed(ownerKind, ownerId);
          const subtitles = db.getSubtitles(ownerKind, ownerId);
          return json({ codec, subtitles });
        }

        const mediaMatch = path.match(/^\/api\/media\/(movie|show)\/(\d+)$/);
        if (mediaMatch && method === "GET") {
          const kind = mediaMatch[1] as MediaKind;
          const id = Number.parseInt(mediaMatch[2]!, 10);
          const profileId = Number.parseInt(url.searchParams.get("profileId") ?? "1", 10) || 1;
          const detail = db.getMediaDetail(kind, id, profileId);
          if (!detail) return errorJson("Media item not found.", 404);
          const mergedLangs = Array.from(
            new Set([
              ...(detail.availableLogoLangs ?? []),
              ...listCachedLogoLangs(logoCacheDir, kind, id),
            ]),
          ).sort();
          detail.availableLogoLangs = mergedLangs;
          if (mergedLangs.length > 0) detail.hasLogo = true;
          return json(detail);
        }

        if (mediaMatch && method === "DELETE") {
          const kind = mediaMatch[1] as MediaKind;
          const id = Number.parseInt(mediaMatch[2]!, 10);
          const record = db.getMediaPaths(id);
          if (!record || record.kind !== kind) {
            return errorJson("Media item not found.", 404);
          }
          const settings = db.getSettings();
          const allowedRoots = kind === "movie" ? [settings.moviesPath] : [settings.showsPath];
          let safeFolder: string;
          try {
            safeFolder = assertSafeMediaFolderPath(record.folderPath, allowedRoots);
          } catch (err) {
            return errorJson(err instanceof Error ? err.message : "Invalid media folder path.", 400);
          }

          let deletedFiles = false;
          if (existsSync(safeFolder)) {
            try {
              await rm(safeFolder, { recursive: true, force: false, maxRetries: 3, retryDelay: 150 });
              deletedFiles = true;
            } catch (err) {
              const code = (err as { code?: string })?.code;
              const status = code === "EBUSY" || code === "EPERM" || code === "EACCES" ? 409 : 500;
              return errorJson(
                err instanceof Error ? err.message : "Failed to delete media files from disk.",
                status,
              );
            }
          }

          removeCachedMediaLogos(logoCacheDir, kind, id);
          bumpImageCacheVersion();
          db.deleteMediaById(id);
          return json({ ok: true, id, kind, deletedFiles });
        }

        const displayMatch = path.match(/^\/api\/media\/(movie|show)\/(\d+)\/display$/);
        if (displayMatch && (method === "PATCH" || method === "PUT")) {
          const kind = displayMatch[1] as MediaKind;
          const id = Number.parseInt(displayMatch[2]!, 10);
          const body = (await req.json().catch(() => ({}))) as { posterLogoPosition?: unknown };
          if (
            body.posterLogoPosition !== "top" &&
            body.posterLogoPosition !== "center" &&
            body.posterLogoPosition !== "bottom"
          ) {
            return errorJson("Invalid posterLogoPosition. Expected 'top', 'center', or 'bottom'.", 400);
          }
          const updated = db.updatePosterLogoPosition(
            kind,
            id,
            body.posterLogoPosition as PosterLogoPosition,
          );
          if (!updated) return errorJson("Media item not found.", 404);
          return json({ ok: true, posterLogoPosition: body.posterLogoPosition });
        }

        const titlesMatch = path.match(/^\/api\/media\/(movie|show)\/(\d+)\/titles$/);
        if (titlesMatch && (method === "PATCH" || method === "PUT")) {
          const kind = titlesMatch[1] as MediaKind;
          const id = Number.parseInt(titlesMatch[2]!, 10);
          const body = (await req.json().catch(() => null)) as {
            originalTitle?: unknown;
            localizedTitles?: unknown;
          } | null;
          if (
            !body ||
            !body.localizedTitles ||
            typeof body.localizedTitles !== "object" ||
            Array.isArray(body.localizedTitles)
          ) {
            return errorJson("Invalid localizedTitles payload.", 400);
          }
          const sanitized: Record<string, string> = {};
          for (const [rawKey, rawVal] of Object.entries(body.localizedTitles as Record<string, unknown>)) {
            if (typeof rawVal !== "string") continue;
            const normKey = normalizeLogoLang(rawKey);
            const cleanVal = rawVal.trim();
            if (normKey && cleanVal) sanitized[normKey] = cleanVal;
          }
          const originalTitle =
            body.originalTitle === undefined
              ? undefined
              : body.originalTitle === null
                ? null
                : String(body.originalTitle).trim() || null;
          const updated = db.updateLocalizedTitles(kind, id, {
            ...(originalTitle !== undefined ? { originalTitle } : {}),
            localizedTitles: sanitized,
          });
          if (!updated) return errorJson("Media item not found.", 404);
          return json({ ok: true, ...updated });
        }

        // Watch progress & Watchlist
        if (path === "/api/progress" && method === "POST") {
          const body = (await req.json()) as any;
          const prog = db.saveProgress(
            Number(body.profileId) || 1,
            body.ownerKind === "episode" ? "episode" : "movie",
            Number(body.ownerId),
            Number(body.positionSec) || 0,
            Number(body.durationSec) || 0,
          );
          return json(prog);
        }
        if (path === "/api/progress" && method === "DELETE") {
          const profileId = Number.parseInt(url.searchParams.get("profileId") ?? "1", 10) || 1;
          const ownerKind: OwnerKind = url.searchParams.get("ownerKind") === "episode" ? "episode" : "movie";
          const ownerId = Number.parseInt(url.searchParams.get("ownerId") ?? "0", 10);
          db.deleteProgress(profileId, ownerKind, ownerId);
          return json({ ok: true });
        }
        if (path === "/api/progress/mark-watched" && method === "POST") {
          const body = (await req.json()) as any;
          db.markWatched(
            Number(body.profileId) || 1,
            body.ownerKind === "episode" ? "episode" : "movie",
            Number(body.ownerId),
            Boolean(body.completed),
          );
          return json({ ok: true });
        }
        if (path === "/api/watchlist/toggle" && method === "POST") {
          const body = (await req.json()) as any;
          const inWatchlist = db.toggleWatchlist(Number(body.profileId) || 1, Number(body.mediaId));
          return json({ inWatchlist });
        }

        // Scanner
        if (path === "/api/scan" && method === "POST") {
          const body = (await req.json().catch(() => ({}))) as { force?: boolean };
          if (body.force) {
            imageCache.clearCache();
            bumpImageCacheVersion();
          }
          void scanner.runScan(Boolean(body.force));
          return json(scanner.getStatus(), 202);
        }
        if (path === "/api/scan/status" && method === "GET") {
          return json(scanner.getStatus());
        }
        if (path === "/api/cache/clear" && method === "POST") {
          imageCache.clearCache();
          const imageCacheVersion = bumpImageCacheVersion();
          return json({ ok: true, imageCacheVersion });
        }

        // TMDB
        if (path === "/api/tmdb/search" && method === "GET") {
          const kind: MediaKind = url.searchParams.get("kind") === "show" ? "show" : "movie";
          const q = url.searchParams.get("q") ?? "";
          const yearRaw = url.searchParams.get("year");
          const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;
          if (!q.trim()) return json([]);
          return json(await tmdb.search(kind, q, year));
        }
        const tmdbApplyMatch = path.match(/^\/api\/tmdb\/apply\/(movie|show)\/(\d+)$/);
        if (tmdbApplyMatch && method === "POST") {
          const kind = tmdbApplyMatch[1] as MediaKind;
          const id = Number.parseInt(tmdbApplyMatch[2]!, 10);
          const body = (await req.json()) as { tmdbId: number };
          const detail = await tmdb.applyMetadata(kind, id, Number(body.tmdbId));
          if (opts.autoScan !== false && detail.imdbId && detail.imdbRating == null) {
            void imdbSync.sync(false);
          }
          return json(detail);
        }
        if (path === "/api/tmdb/enrich-missing" && method === "POST") {
          void tmdb.enrichMissingMetadata();
          return json(tmdb.getStatus(), 202);
        }
        if (path === "/api/tmdb/sync-translations" && method === "POST") {
          void tmdb.syncAllTranslations();
          return json(tmdb.getStatus(), 202);
        }
        if (path === "/api/tmdb/status" && method === "GET") {
          return json(tmdb.getStatus());
        }

        // IMDb official ratings sync
        if (path === "/api/imdb/sync" && method === "POST") {
          const body = (await req.json().catch(() => ({}))) as { force?: boolean };
          void imdbSync.sync(Boolean(body.force));
          return json(imdbSync.getStatus(), 202);
        }
        if (path === "/api/imdb/status" && method === "GET") {
          return json(imdbSync.getStatus());
        }

        // Subtitles WebVTT
        const subMatch = path.match(/^\/api\/subtitles\/(\d+)\.vtt$/);
        if (subMatch && method === "GET") {
          const subId = Number.parseInt(subMatch[1]!, 10);
          const track = db.getSubtitleById(subId);
          if (!track) return new Response("Subtitle not found.", { status: 404 });
          const owner = resolveOwnerVideo(track.ownerKind, track.ownerId);
          const vtt = await getSubtitleVtt(track, owner?.videoPath ?? null, subCacheDir);
          return new Response(vtt, {
            headers: {
              "Content-Type": "text/vtt; charset=utf-8",
              "Cache-Control": authManager.enabled ? "private, max-age=3600" : "public, max-age=3600",
            },
          });
        }

        // Images WebP Cache
        const imgMatch = path.match(/^\/api\/image\/(movie|show|season|episode)\/(\d+)\/(poster|backdrop|landscape|logo|thumb)$/);
        if (imgMatch && method === "GET") {
          const kind = imgMatch[1]!;
          const id = Number.parseInt(imgMatch[2]!, 10);
          const slot = imgMatch[3] as ImageSlot;
          const w = Number.parseInt(url.searchParams.get("w") ?? "600", 10) || 600;
          const lang = url.searchParams.get("lang");
          const src = resolveImagePath(kind, id, slot, lang);
          if (!src || !existsSync(src)) {
            return new Response("Image not found.", { status: 404 });
          }
          const cached = await imageCache.getCachedImage(src, w, slot);
          const imgCacheControl = authManager.enabled
            ? "private, max-age=60, must-revalidate"
            : "public, max-age=60, must-revalidate";
          const ifNoneMatch = req.headers.get("If-None-Match");
          if (ifNoneMatch && ifNoneMatch === cached.etag) {
            return new Response(null, {
              status: 304,
              headers: {
                ETag: cached.etag,
                "Cache-Control": imgCacheControl,
              },
            });
          }
          return new Response(Bun.file(cached.filePath), {
            headers: {
              "Content-Type": cached.contentType,
              ETag: cached.etag,
              "Cache-Control": imgCacheControl,
            },
          });
        }

        // HLS fMP4 Zero-Reencode (iOS / Safari MKV support)
        const hlsPlaylistMatch = path.match(/^\/api\/hls\/(movie|episode)\/(\d+)\/index\.m3u8$/);
        if (hlsPlaylistMatch && method === "GET") {
          const ownerKind = hlsPlaylistMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(hlsPlaylistMatch[2]!, 10);
          const audioIdx = Number.parseInt(url.searchParams.get("audioIdx") ?? "0", 10) || 0;
          const target = resolveOwnerVideo(ownerKind, ownerId);
          if (!target?.videoPath) return new Response("Video not found.", { status: 404 });
          let videoCodec: string | null = null;
          if (target.codecInfoJson) {
            try {
              videoCodec = (JSON.parse(target.codecInfoJson) as CodecInfo).video?.codec ?? null;
            } catch {
              // ignore
            }
          }
          const session = await hlsManager.ensureSession(`${ownerKind}:${ownerId}`, target.videoPath, {
            audioIdx,
            videoCodec,
          });
          // Rewrite init/segment URLs preserving ?audioIdx= and ?token= when present
          let m3u8 = await Bun.file(session.playlistPath).text();
          const segParams = new URLSearchParams();
          if (audioIdx > 0) segParams.set("audioIdx", String(audioIdx));
          const reqToken = url.searchParams.get("token");
          if (reqToken) segParams.set("token", reqToken);
          const segQuery = segParams.toString();
          if (segQuery) {
            m3u8 = m3u8
              .replace(/URI="init\.mp4"/g, `URI="init.mp4?${segQuery}"`)
              .replace(/(seg_\d+\.m4s)/g, `$1?${segQuery}`);
          }
          return new Response(m3u8, {
            headers: {
              "Content-Type": "application/vnd.apple.mpegurl",
              "Cache-Control": "no-store",
            },
          });
        }

        const hlsSegMatch = path.match(/^\/api\/hls\/(movie|episode)\/(\d+)\/(init\.mp4|seg_\d+\.m4s)$/);
        if (hlsSegMatch && (method === "GET" || method === "HEAD")) {
          const ownerKind = hlsSegMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(hlsSegMatch[2]!, 10);
          const segName = hlsSegMatch[3]!;
          const audioIdx = Number.parseInt(url.searchParams.get("audioIdx") ?? "0", 10) || 0;
          const segPath = hlsManager.getSegmentPath(`${ownerKind}:${ownerId}`, segName, audioIdx);
          if (!segPath) return new Response("Segment not found.", { status: 404 });
          return handleDirectStream(req, segPath);
        }

        // Streaming Direct Play & Compat Audio-Only Remux
        const compatMatch = path.match(/^\/api\/stream\/(movie|episode)\/(\d+)\/compat$/);
        if (compatMatch && (method === "GET" || method === "HEAD")) {
          const ownerKind = compatMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(compatMatch[2]!, 10);
          const target = resolveOwnerVideo(ownerKind, ownerId);
          if (!target?.videoPath) return new Response("Video not found.", { status: 404 });
          const startSec = Number.parseFloat(url.searchParams.get("start") ?? "0") || 0;
          const audioIdx = Number.parseInt(url.searchParams.get("audioIdx") ?? "0", 10) || 0;
          let videoCodec: string | null = null;
          if (target.codecInfoJson) {
            try {
              videoCodec = (JSON.parse(target.codecInfoJson) as CodecInfo).video?.codec ?? null;
            } catch {
              // ignore
            }
          }
          return handleCompatStream(req, target.videoPath, { startSec, audioIdx, videoCodec });
        }

        const streamMatch = path.match(/^\/api\/stream\/(movie|episode)\/(\d+)$/);
        if (streamMatch && (method === "GET" || method === "HEAD")) {
          const ownerKind = streamMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(streamMatch[2]!, 10);
          const target = resolveOwnerVideo(ownerKind, ownerId);
          if (!target?.videoPath) return new Response("Video not found.", { status: 404 });
          return handleDirectStream(req, target.videoPath);
        }

        // Native Player & M3U Playlist
        const nativeMatch = path.match(/^\/api\/play-native\/(movie|episode)\/(\d+)$/);
        if (nativeMatch && method === "POST") {
          const ownerKind = nativeMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(nativeMatch[2]!, 10);
          const target = resolveOwnerVideo(ownerKind, ownerId);
          if (!target?.videoPath) return errorJson("Video not found.", 404);
          const subs = db.getSubtitles(ownerKind, ownerId).filter((s) => s.source === "external");
          const defaultSub = subs.find((s) => s.isDefault) ?? subs[0] ?? null;
          const result = launchNativePlayer(
            db.getSettings().nativePlayerCmd,
            target.videoPath,
            defaultSub?.filePath ?? null,
          );
          return result.ok ? json({ ok: true }) : errorJson(result.error ?? "Failed to launch player.", 500);
        }

        const m3uMatch = path.match(/^\/api\/playlist\/(movie|episode)\/(\d+)\.m3u$/);
        if (m3uMatch && method === "GET") {
          const ownerKind = m3uMatch[1] as OwnerKind;
          const ownerId = Number.parseInt(m3uMatch[2]!, 10);
          const target = resolveOwnerVideo(ownerKind, ownerId);
          if (!target) return new Response("Media item not found.", { status: 404 });
          const streamToken = authManager.enabled
            ? url.searchParams.get("token") ?? authManager.createMediaToken(ownerKind, ownerId).token
            : null;
          const tokenSuffix = streamToken ? `?token=${encodeURIComponent(streamToken)}` : "";
          const streamUrl = `${url.origin}/api/stream/${ownerKind}/${ownerId}${tokenSuffix}`;
          const m3u = buildM3uPlaylist(target.title, streamUrl);
          const safeName = target.title.replace(/[^\w\- ]+/g, "").trim() || "cinevault";
          return new Response(m3u, {
            headers: {
              "Content-Type": "audio/x-mpegurl; charset=utf-8",
              "Content-Disposition": `attachment; filename="${safeName}.m3u"`,
            },
          });
        }

        return errorJson("Route not found.", 404);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return errorJson(msg, 500);
      }
    },
  });

  if (opts.autoScan !== false) {
    scanner.startScheduler();
    void scanner.runScan(false);
  }

  return {
    port: server.port,
    server,
    db,
    scanner,
    tmdb,
    imdbSync,
    stop: (closeActive = true) => {
      scanner.stopScheduler();
      hlsManager.stopAll();
      server.stop(closeActive);
    },
  };
}

if (import.meta.main) {
  const instance = createServer();
  const ips = getLanIps();
  console.log(`\n  CineVault v${APP_VERSION} running!`);
  console.log(`  Local: http://localhost:${instance.port}`);
  for (const ip of ips) {
    console.log(`  LAN:   http://${ip}:${instance.port}`);
  }
  console.log("");

  const shutdown = () => {
    instance.stop(true);
    instance.db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
