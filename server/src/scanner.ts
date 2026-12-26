/**
 * @module server/src/scanner
 * **Fully asynchronous** incremental scanner optimized for cloud or network mounts (Google Drive, NAS, SMB):
 * uses `node:fs/promises` + `readdir({ withFileTypes: true })` (zero event-loop blocking),
 * caps concurrency at 6 folders, skips unchanged folders via `folder_mtime`, and schedules periodic scans.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, parse } from "node:path";
import type { ScanStatus } from "../../shared/types";
import type { CineVaultDb, ExternalSubtitleInput } from "./db";
import { parseLogoFilenameLang } from "./images";
import { parseEpisodeNfo, parseMovieNfo, parseSeasonNfo, parseTvShowNfo } from "./nfo";
import { detectSubtitleLanguage } from "./subtitles";

const VIDEO_EXTS = new Set([".mkv", ".mp4", ".m4v", ".webm", ".mov", ".avi"]);
const SUB_EXTS = new Set([".srt", ".ass", ".ssa", ".vtt"]);
const MAX_CONCURRENCY = 6;

const POSTER_NAMES = ["folder.jpg", "poster.jpg", "folder.png", "poster.png"];
const BACKDROP_NAMES = ["backdrop.jpg", "fanart.jpg", "backdrop.png", "fanart.png"];
const LANDSCAPE_NAMES = ["landscape.jpg", "thumb.jpg", "landscape.png"];
const LOGO_NAMES = ["logo.png", "clearlogo.png", "logo.webp"];

/** Extracts title and year from folder names matching `Title (2024)`. */
export function parseTitleYearFromFolder(name: string): { title: string; year: number | null } {
  const m = name.trim().match(/^(.+?)\s*\((\d{4})\)\s*$/);
  if (m) {
    return { title: m[1]!.trim(), year: Number.parseInt(m[2]!, 10) };
  }
  return { title: name.trim(), year: null };
}

/** Extracts season, episode, and optional title from filenames (`S01E05` or `2x12`). */
export function parseEpisodeFromFilename(filename: string): {
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string | null;
} | null {
  const stem = parse(filename).name;
  const sxe = stem.match(/\bS(\d{1,2})\s*E(\d{1,3})\b(?:\s*-\s*(.+))?/i);
  if (sxe) {
    return {
      seasonNumber: Number.parseInt(sxe[1]!, 10),
      episodeNumber: Number.parseInt(sxe[2]!, 10),
      episodeTitle: sxe[3]?.trim() || null,
    };
  }
  const nxn = stem.match(/\b(\d{1,2})x(\d{1,3})\b(?:\s*-?\s*(.+))?/i);
  if (nxn) {
    return {
      seasonNumber: Number.parseInt(nxn[1]!, 10),
      episodeNumber: Number.parseInt(nxn[2]!, 10),
      episodeTitle: nxn[3]?.trim() || null,
    };
  }
  return null;
}

function findFileInsensitive(
  entries: Map<string, string>,
  candidates: string[],
  folder: string,
): string | null {
  for (const name of candidates) {
    const actual = entries.get(name.toLowerCase());
    if (actual) return join(folder, actual);
  }
  return null;
}

function logoPriorityScore(filename: string): number {
  const lower = filename.toLowerCase();
  const baseScore = lower.startsWith("logo.") ? 10 : 0;
  const extScore = lower.endsWith(".svg") ? 3 : lower.endsWith(".png") ? 2 : 1;
  return baseScore + extScore;
}

/** Collects industry-standard localized logos (`logo.<bcp47>.(png|webp|svg)`) inside a media folder. */
function collectLocalizedLogos(entries: Map<string, string>, folder: string): Record<string, string> {
  const best = new Map<string, { path: string; score: number }>();
  for (const actual of entries.values()) {
    const lang = parseLogoFilenameLang(actual);
    if (!lang) continue;
    const score = logoPriorityScore(actual);
    const prev = best.get(lang);
    if (!prev || score > prev.score) {
      best.set(lang, { path: join(folder, actual), score });
    }
  }
  const out: Record<string, string> = {};
  for (const [lang, entry] of best.entries()) {
    out[lang] = entry.path;
  }
  return out;
}

async function safeReadDirEntries(dir: string) {
  if (!dir.trim()) return [];
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function safeStat(path: string): Promise<{ mtimeMs: number; size: number; isDir: boolean } | null> {
  try {
    const s = await stat(path);
    return { mtimeMs: Math.floor(s.mtimeMs), size: s.size, isDir: s.isDirectory() };
  } catch {
    return null;
  }
}

async function safeReadUtf8(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function safeExists(path: string): Promise<boolean> {
  return (await safeStat(path)) !== null;
}

function collectSubtitlesForVideo(
  folder: string,
  allFiles: string[],
  videoStem: string,
  isMovieSingleVideo: boolean,
): ExternalSubtitleInput[] {
  const stemLower = videoStem.toLowerCase();
  const subs: ExternalSubtitleInput[] = [];

  for (const file of allFiles) {
    const ext = extname(file).toLowerCase();
    if (!SUB_EXTS.has(ext)) continue;
    const lower = file.toLowerCase();
    if (isMovieSingleVideo || lower.startsWith(stemLower + ".") || lower === `${stemLower}${ext}`) {
      const lang = detectSubtitleLanguage(file);
      subs.push({
        filePath: join(folder, file),
        language: lang.language,
        label: lang.label,
        format: ext.slice(1),
        isDefault: lang.isDefault,
      });
    }
  }
  return subs;
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
}

/** Creates the asynchronous incremental scanner connected to SQLite and an optional TMDB callback. */
export function createScanner(
  db: CineVaultDb,
  options: { onScanComplete?: () => void } = {},
) {
  let timer: ReturnType<typeof setInterval> | null = null;
  let activePromise: Promise<ScanStatus> | null = null;

  const status: ScanStatus = {
    running: false,
    phase: "idle",
    currentItem: "",
    processed: 0,
    total: 0,
    moviesCount: 0,
    showsCount: 0,
    episodesCount: 0,
    lastScanAt: null,
    lastDurationMs: null,
    error: null,
  };

  function refreshCounts(): void {
    const c = db.getCounts();
    status.moviesCount = c.moviesCount;
    status.showsCount = c.showsCount;
    status.episodesCount = c.episodesCount;
  }

  async function scanMovieFolder(folderPath: string, folderName: string, force: boolean): Promise<boolean> {
    const folderStat = await safeStat(folderPath);
    if (!folderStat?.isDir) return false;
    const mtime = folderStat.mtimeMs;
    const existing = db.getMediaByFolderPath(folderPath);
    if (!force && existing && existing.folderMtime === mtime && mtime > 0) {
      return true;
    }

    const entries = await safeReadDirEntries(folderPath);
    const fileMap = new Map<string, string>();
    const videos: string[] = [];
    for (const dirent of entries) {
      if (!dirent.isFile()) continue;
      fileMap.set(dirent.name.toLowerCase(), dirent.name);
      if (VIDEO_EXTS.has(extname(dirent.name).toLowerCase())) videos.push(dirent.name);
    }

    if (videos.length === 0) return false;

    let videoFile = videos[0]!;
    let videoSize = (await safeStat(join(folderPath, videoFile)))?.size ?? 0;
    if (videos.length > 1) {
      for (let i = 1; i < videos.length; i++) {
        const sz = (await safeStat(join(folderPath, videos[i]!)))?.size ?? 0;
        if (sz > videoSize) {
          videoSize = sz;
          videoFile = videos[i]!;
        }
      }
    }

    const videoPath = join(folderPath, videoFile);
    const videoStem = parse(videoFile).name;

    const posterPath = findFileInsensitive(fileMap, POSTER_NAMES, folderPath);
    const backdropPath = findFileInsensitive(fileMap, BACKDROP_NAMES, folderPath);
    const landscapePath = findFileInsensitive(fileMap, LANDSCAPE_NAMES, folderPath);
    const logoPath = findFileInsensitive(fileMap, LOGO_NAMES, folderPath);
    const localizedLogos = collectLocalizedLogos(fileMap, folderPath);

    const nfoName =
      fileMap.get("movie.nfo") ?? fileMap.get(`${videoStem.toLowerCase()}.nfo`) ?? null;
    const nfoRaw = nfoName ? await safeReadUtf8(join(folderPath, nfoName)) : null;
    const parsed = nfoRaw ? parseMovieNfo(nfoRaw) : null;
    const fallback = parseTitleYearFromFolder(folderName);

    const metadataComplete = Boolean(parsed?.plot && posterPath && backdropPath);

    const movieId = db.upsertMedia({
      kind: "movie",
      title: parsed?.title ?? fallback.title,
      originalTitle: parsed?.originalTitle ?? null,
      year: parsed?.year ?? fallback.year,
      tagline: parsed?.tagline ?? null,
      plot: parsed?.plot ?? null,
      rating: parsed?.rating ?? null,
      criticRating: parsed?.criticRating ?? null,
      mpaa: parsed?.mpaa ?? null,
      runtimeMin: parsed?.runtimeMin ?? null,
      premiered: parsed?.premiered ?? null,
      genres: parsed?.genres ?? [],
      tags: parsed?.tags ?? [],
      cast: parsed?.cast ?? [],
      directors: parsed?.directors ?? [],
      studios: parsed?.studios ?? [],
      tmdbId: parsed?.tmdbId ?? null,
      imdbId: parsed?.imdbId ?? null,
      ...(parsed?.imdbRating != null ? { imdbRating: parsed.imdbRating, imdbVotes: parsed.imdbVotes } : {}),
      tvdbId: parsed?.tvdbId ?? null,
      collectionId: parsed?.collectionId ?? null,
      trailerYoutubeId: parsed?.trailerYoutubeId ?? null,
      folderPath,
      videoPath,
      posterPath,
      backdropPath,
      landscapePath,
      logoPath,
      localizedLogos,
      ...(parsed?.localizedTitles && Object.keys(parsed.localizedTitles).length > 0
        ? { localizedTitles: parsed.localizedTitles }
        : {}),
      fileSize: videoSize,
      dateAdded: parsed?.dateAdded ?? null,
      metadataComplete,
      folderMtime: mtime,
    });

    const subs = collectSubtitlesForVideo(folderPath, Array.from(fileMap.values()), videoStem, true);
    db.replaceExternalSubtitles("movie", movieId, subs);
    return true;
  }

  async function scanShowFolder(folderPath: string, folderName: string, force: boolean): Promise<boolean> {
    const folderStat = await safeStat(folderPath);
    if (!folderStat?.isDir) return false;

    const entries = await safeReadDirEntries(folderPath);
    const fileMap = new Map<string, string>();
    const subDirs: string[] = [];

    for (const dirent of entries) {
      if (dirent.isDirectory()) subDirs.push(dirent.name);
      else if (dirent.isFile()) fileMap.set(dirent.name.toLowerCase(), dirent.name);
    }

    let aggMtime = folderStat.mtimeMs;
    for (const sd of subDirs) {
      const sStat = await safeStat(join(folderPath, sd));
      if (sStat && sStat.mtimeMs > aggMtime) aggMtime = sStat.mtimeMs;
    }
    const existing = db.getMediaByFolderPath(folderPath);
    if (!force && existing && existing.folderMtime === aggMtime && aggMtime > 0) {
      return true;
    }

    const posterPath = findFileInsensitive(fileMap, POSTER_NAMES, folderPath);
    const backdropPath = findFileInsensitive(fileMap, BACKDROP_NAMES, folderPath);
    const landscapePath = findFileInsensitive(fileMap, LANDSCAPE_NAMES, folderPath);
    const logoPath = findFileInsensitive(fileMap, LOGO_NAMES, folderPath);
    const localizedLogos = collectLocalizedLogos(fileMap, folderPath);

    const nfoName = fileMap.get("tvshow.nfo") ?? null;
    const nfoRaw = nfoName ? await safeReadUtf8(join(folderPath, nfoName)) : null;
    const parsed = nfoRaw ? parseTvShowNfo(nfoRaw) : null;
    const fallback = parseTitleYearFromFolder(folderName);
    const metadataComplete = Boolean(parsed?.plot && posterPath && backdropPath);

    const showId = db.upsertMedia({
      kind: "show",
      title: parsed?.title ?? fallback.title,
      originalTitle: parsed?.originalTitle ?? null,
      year: parsed?.year ?? fallback.year,
      tagline: parsed?.tagline ?? null,
      plot: parsed?.plot ?? null,
      rating: parsed?.rating ?? null,
      criticRating: parsed?.criticRating ?? null,
      mpaa: parsed?.mpaa ?? null,
      runtimeMin: parsed?.runtimeMin ?? null,
      premiered: parsed?.premiered ?? null,
      genres: parsed?.genres ?? [],
      tags: parsed?.tags ?? [],
      cast: parsed?.cast ?? [],
      directors: parsed?.directors ?? [],
      studios: parsed?.studios ?? [],
      tmdbId: parsed?.tmdbId ?? null,
      imdbId: parsed?.imdbId ?? null,
      ...(parsed?.imdbRating != null ? { imdbRating: parsed.imdbRating, imdbVotes: parsed.imdbVotes } : {}),
      tvdbId: parsed?.tvdbId ?? null,
      collectionId: parsed?.collectionId ?? null,
      trailerYoutubeId: parsed?.trailerYoutubeId ?? null,
      folderPath,
      videoPath: null,
      posterPath,
      backdropPath,
      landscapePath,
      logoPath,
      localizedLogos,
      ...(parsed?.localizedTitles && Object.keys(parsed.localizedTitles).length > 0
        ? { localizedTitles: parsed.localizedTitles }
        : {}),
      fileSize: 0,
      dateAdded: parsed?.dateAdded ?? null,
      metadataComplete,
      folderMtime: aggMtime,
    });

    const validVideoPaths = new Set<string>();
    const scanDirs =
      subDirs.length > 0
        ? subDirs.map((sd) => ({ dir: join(folderPath, sd), name: sd }))
        : [{ dir: folderPath, name: "Season 01" }];

    for (const sd of scanDirs) {
      const seasonMatch = sd.name.match(/season\s*(\d+)|temporada\s*(\d+)/i);
      const isSpecials = /specials|especiais/i.test(sd.name);
      const defaultSeasonNum = isSpecials
        ? 0
        : seasonMatch
          ? Number.parseInt(seasonMatch[1] ?? seasonMatch[2] ?? "1", 10)
          : 1;

      const sEntries = await safeReadDirEntries(sd.dir);
      const sFileMap = new Map<string, string>();
      const epVideos: string[] = [];
      for (const dirent of sEntries) {
        if (!dirent.isFile()) continue;
        sFileMap.set(dirent.name.toLowerCase(), dirent.name);
        if (VIDEO_EXTS.has(extname(dirent.name).toLowerCase())) epVideos.push(dirent.name);
      }
      if (epVideos.length === 0) continue;

      const padded = String(defaultSeasonNum).padStart(2, "0");
      const seasonPosterCandidates = isSpecials
        ? ["season-specials-poster.jpg", "season-specials-poster.png", `season${padded}-poster.jpg`]
        : [`season${padded}-poster.jpg`, `season${padded}-poster.png`];
      const seasonPoster =
        findFileInsensitive(fileMap, seasonPosterCandidates, folderPath) ??
        findFileInsensitive(sFileMap, POSTER_NAMES, sd.dir);

      const sNfoName = sFileMap.get("season.nfo") ?? null;
      const sNfoRaw = sNfoName ? await safeReadUtf8(join(sd.dir, sNfoName)) : null;
      const sNfo = sNfoRaw ? parseSeasonNfo(sNfoRaw) : null;

      const seasonId = db.upsertSeason({
        showId,
        seasonNumber: defaultSeasonNum,
        title: sNfo?.title ?? (defaultSeasonNum === 0 ? "Specials" : `Season ${defaultSeasonNum}`),
        plot: sNfo?.plot ?? null,
        posterPath: seasonPoster,
        folderPath: sd.dir,
      });

      const allSFiles = Array.from(sFileMap.values());
      for (let i = 0; i < epVideos.length; i++) {
        const videoFile = epVideos[i]!;
        const videoPath = join(sd.dir, videoFile);
        const stem = parse(videoFile).name;
        const parsedEp = parseEpisodeFromFilename(videoFile);
        const seasonNum = parsedEp?.seasonNumber ?? defaultSeasonNum;
        const epNum = parsedEp?.episodeNumber ?? i + 1;

        const epNfoName = sFileMap.get(`${stem.toLowerCase()}.nfo`) ?? null;
        const epNfoRaw = epNfoName ? await safeReadUtf8(join(sd.dir, epNfoName)) : null;
        const epNfo = epNfoRaw ? parseEpisodeNfo(epNfoRaw) : null;
        const thumbPath = findFileInsensitive(
          sFileMap,
          [`${stem}-thumb.jpg`, `${stem}-thumb.png`, `${stem}.jpg`, `${stem}.png`],
          sd.dir,
        );
        const epSize = (await safeStat(videoPath))?.size ?? 0;

        const epId = db.upsertEpisode({
          showId,
          seasonId,
          seasonNumber: seasonNum,
          episodeNumber: epNum,
          title: epNfo?.title ?? parsedEp?.episodeTitle ?? `Episode ${epNum}`,
          plot: epNfo?.plot ?? null,
          rating: epNfo?.rating ?? null,
          runtimeMin: epNfo?.runtimeMin ?? null,
          airDate: epNfo?.airDate ?? null,
          videoPath,
          thumbPath,
          fileSize: epSize,
          metadataComplete: Boolean(epNfo?.title),
        });

        const subs = collectSubtitlesForVideo(sd.dir, allSFiles, stem, false);
        db.replaceExternalSubtitles("episode", epId, subs);
        validVideoPaths.add(videoPath);
      }
    }

    db.deleteStaleEpisodes(showId, validVideoPaths);
    return true;
  }

  async function runScan(force = false): Promise<ScanStatus> {
    if (activePromise) return activePromise;

    activePromise = (async () => {
      const t0 = performance.now();
      status.running = true;
      status.phase = "movies";
      status.currentItem = "";
      status.processed = 0;
      status.total = 0;
      status.error = null;

      try {
        const settings = db.getSettings();
        const movieEntries = (await safeReadDirEntries(settings.moviesPath))
          .filter((d) => d.isDirectory())
          .map((d) => ({ name: d.name, path: join(settings.moviesPath, d.name) }));
        const showEntries = (await safeReadDirEntries(settings.showsPath))
          .filter((d) => d.isDirectory())
          .map((d) => ({ name: d.name, path: join(settings.showsPath, d.name) }));

        status.total = movieEntries.length + showEntries.length;
        const seenFolders = new Set<string>();

        await runPool(movieEntries, MAX_CONCURRENCY, async (entry) => {
          try {
            status.currentItem = entry.name;
            if (await scanMovieFolder(entry.path, entry.name, force)) {
              seenFolders.add(entry.path);
            }
          } catch {
            // Skip temporarily inaccessible folder
          } finally {
            status.processed++;
          }
        });

        status.phase = "shows";
        await runPool(showEntries, MAX_CONCURRENCY, async (entry) => {
          try {
            status.currentItem = entry.name;
            if (await scanShowFolder(entry.path, entry.name, force)) {
              seenFolders.add(entry.path);
            }
          } catch {
            // Skip inaccessible folder
          } finally {
            status.processed++;
          }
        });

        status.phase = "cleanup";
        for (const row of db.listAllFolderPaths()) {
          if (!seenFolders.has(row.folderPath) && !(await safeExists(row.folderPath))) {
            db.deleteMediaById(row.id);
          }
        }

        refreshCounts();
        status.phase = "done";
        status.currentItem = "";
        status.lastScanAt = new Date().toISOString();
        status.lastDurationMs = Math.round(performance.now() - t0);
        options.onScanComplete?.();
      } catch (err) {
        status.phase = "error";
        status.error = err instanceof Error ? err.message : String(err);
      } finally {
        status.running = false;
        activePromise = null;
      }

      return getStatus();
    })();

    return activePromise;
  }

  function startScheduler(): void {
    stopScheduler();
    const min = db.getSettings().scanIntervalMin;
    if (min <= 0) return;
    timer = setInterval(() => {
      void runScan(false);
    }, min * 60 * 1000);
  }

  function stopScheduler(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getStatus(): ScanStatus {
    refreshCounts();
    return { ...status };
  }

  return { runScan, getStatus, startScheduler, stopScheduler };
}

export type LibraryScanner = ReturnType<typeof createScanner>;
