/**
 * @module server/src/tmdb
 * TMDB v3 client with search, metadata/artwork/transparent logo application,
 * season/episode sync, and background metadata enrichment.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, parse } from "node:path";
import type {
  CastMember,
  MediaDetail,
  MediaKind,
  TmdbSearchResult,
  TmdbStatus,
} from "../../shared/types";
import type { CineVaultDb } from "./db";
import { buildEpisodeNfo, buildMovieNfo, buildSeasonNfo, buildTvShowNfo } from "./nfo";
import { localizedLogoCachePath, normalizeLogoLang } from "./images";

const TMDB_API = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/original";
const TMDB_IMG_W342 = "https://image.tmdb.org/t/p/w342";

interface TmdbImageEntry {
  iso_639_1: string | null;
  file_path: string;
  vote_average?: number;
}

function pickBestImage(
  entries: TmdbImageEntry[] | undefined,
  langPriority: Array<string | null>,
): string | null {
  if (!entries || entries.length === 0) return null;
  for (const lang of langPriority) {
    const matches = entries
      .filter((e) => (e.iso_639_1 ?? null) === lang)
      .sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
    if (matches[0]) return matches[0].file_path;
  }
  const sorted = [...entries].sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
  return sorted[0]?.file_path ?? null;
}

function preferredRegion(tmdbLanguage: string): "BR" | "US" {
  return tmdbLanguage.toLowerCase().startsWith("pt") ? "BR" : "US";
}

function formatRegionCert(region: string, raw: string): string {
  const cert = raw.trim();
  if (region === "BR") {
    return cert.toUpperCase() === "L" ? "BR-L" : cert.startsWith("BR-") ? cert : `BR-${cert}`;
  }
  return cert;
}

function extractMovieCert(releaseDates: any, tmdbLanguage: string): string | null {
  const results = releaseDates?.results as
    | Array<{ iso_3166_1: string; release_dates: Array<{ certification: string }> }>
    | undefined;
  const primary = preferredRegion(tmdbLanguage);
  const order = primary === "BR" ? ["BR", "US"] : ["US", "BR"];
  for (const region of order) {
    const entry = results?.find((r) => r.iso_3166_1 === region);
    const cert = entry?.release_dates?.find((d) => d.certification?.trim())?.certification?.trim();
    if (cert) return formatRegionCert(region, cert);
  }
  return null;
}

function extractTvCert(contentRatings: any, tmdbLanguage: string): string | null {
  const results = contentRatings?.results as Array<{ iso_3166_1: string; rating: string }> | undefined;
  const primary = preferredRegion(tmdbLanguage);
  const order = primary === "BR" ? ["BR", "US"] : ["US", "BR"];
  for (const region of order) {
    const rating = results?.find((r) => r.iso_3166_1 === region)?.rating?.trim();
    if (rating) return formatRegionCert(region, rating);
  }
  return null;
}

function extractTrailerKey(videos: any): string | null {
  const list = (videos?.results ?? []) as Array<{ site: string; type: string; key: string }>;
  const trailer =
    list.find((v) => v.site === "YouTube" && v.type === "Trailer") ??
    list.find((v) => v.site === "YouTube" && v.type === "Teaser");
  return trailer?.key ?? null;
}

function pickBestLogoPerLang(entries: TmdbImageEntry[] | undefined): Map<string, string> {
  const best = new Map<string, { filePath: string; score: number }>();
  if (!entries || entries.length === 0) return new Map();
  for (const e of entries) {
    const lang = normalizeLogoLang(e.iso_639_1);
    if (!lang) continue;
    const score = e.vote_average ?? 0;
    const prev = best.get(lang);
    if (!prev || score > prev.score) {
      best.set(lang, { filePath: e.file_path, score });
    }
  }
  const out = new Map<string, string>();
  for (const [lang, item] of best.entries()) {
    out.set(lang, item.filePath);
  }
  return out;
}

const REGIONAL_KEEP_PAIRS = new Set(["pt-BR", "zh-CN", "zh-TW"]);

/** Extracts localized titles from TMDB `/translations` payload into canonical BCP 47 keys. */
export function extractLocalizedTitles(translationsObj: any, kind: MediaKind): Record<string, string> {
  const list = (translationsObj?.translations ?? []) as Array<{
    iso_639_1?: string;
    iso_3166_1?: string;
    data?: { title?: string; name?: string };
  }>;
  const out: Record<string, string> = {};
  const priority = new Map<string, number>();

  for (const entry of list) {
    const rawTitle = (kind === "movie" ? entry.data?.title : entry.data?.name)?.trim();
    if (!rawTitle) continue;
    const lang = (entry.iso_639_1 ?? "").trim().toLowerCase();
    const region = (entry.iso_3166_1 ?? "").trim().toUpperCase();
    if (!lang) continue;

    const regionalTag = region ? `${lang}-${region}` : lang;
    const key = REGIONAL_KEEP_PAIRS.has(regionalTag)
      ? regionalTag
      : normalizeLogoLang(lang);
    if (!key) continue;

    const score =
      (key === "en" && region === "US") ||
      (key === "es" && region === "ES") ||
      (key === "fr" && region === "FR") ||
      (key === "de" && region === "DE") ||
      (key === "pt-BR" && region === "BR") ||
      (key === "zh-CN" && region === "CN") ||
      (key === "zh-TW" && region === "TW")
        ? 3
        : !region
          ? 2
          : 1;
    const prevScore = priority.get(key) ?? 0;
    if (score >= prevScore) {
      out[key] = rawTitle;
      priority.set(key, score);
    }
  }
  return out;
}

/** Creates a TMDB client with injectable `fetchFn` for fast unit tests. */
export function createTmdbClient(
  db: CineVaultDb,
  options: { fetchFn?: typeof fetch; logoCacheDir?: string; onImageUpdated?: () => void } = {},
) {
  const fetchFn = options.fetchFn ?? fetch;
  let enrichPromise: Promise<TmdbStatus> | null = null;

  const status: TmdbStatus = {
    running: false,
    currentItem: "",
    processed: 0,
    total: 0,
    updated: 0,
    failed: 0,
    lastRunAt: null,
    error: null,
  };

  function requireKey(): string {
    const key = db.getSettings().tmdbApiKey.trim();
    if (!key) {
      throw new Error("Configure your TMDB API key in Settings.");
    }
    return key;
  }

  async function apiGet(path: string, params: Record<string, string> = {}): Promise<any> {
    const key = requireKey();
    const url = new URL(`${TMDB_API}${path}`);
    url.searchParams.set("api_key", key);
    for (const [k, v] of Object.entries(params)) {
      if (v) url.searchParams.set(k, v);
    }
    const res = await fetchFn(url.toString());
    if (!res.ok) {
      throw new Error(`TMDB HTTP ${res.status} on ${path}`);
    }
    return res.json();
  }

  async function downloadImage(filePath: string, destFile: string): Promise<boolean> {
    try {
      const res = await fetchFn(`${TMDB_IMG}${filePath}`);
      if (!res.ok) return false;
      const bytes = new Uint8Array(await res.arrayBuffer());
      mkdirSync(join(destFile, ".."), { recursive: true });
      writeFileSync(destFile, bytes);
      return true;
    } catch {
      return false;
    }
  }

  async function search(
    kind: MediaKind,
    query: string,
    year?: number | null,
  ): Promise<TmdbSearchResult[]> {
    const lang = db.getSettings().tmdbLanguage || "en-US";
    const endpoint = kind === "movie" ? "/search/movie" : "/search/tv";
    const params: Record<string, string> = { query: query.trim(), language: lang };
    if (year) {
      params[kind === "movie" ? "year" : "first_air_date_year"] = String(year);
    }
    const data = await apiGet(endpoint, params);
    const list = (data.results ?? []) as any[];
    return list.slice(0, 12).map((item) => {
      const dateStr = (kind === "movie" ? item.release_date : item.first_air_date) as string | undefined;
      return {
        tmdbId: item.id,
        kind,
        title: (kind === "movie" ? item.title : item.name) ?? "",
        originalTitle: (kind === "movie" ? item.original_title : item.original_name) ?? "",
        year: dateStr && dateStr.length >= 4 ? Number.parseInt(dateStr.slice(0, 4), 10) : null,
        overview: item.overview ?? "",
        rating: typeof item.vote_average === "number" ? Math.round(item.vote_average * 10) / 10 : null,
        posterUrl: item.poster_path ? `${TMDB_IMG_W342}${item.poster_path}` : null,
      };
    });
  }

  async function applyMetadata(kind: MediaKind, id: number, tmdbId: number): Promise<MediaDetail> {
    const settings = db.getSettings();
    const paths = db.getMediaPaths(id);
    if (!paths || paths.kind !== kind) {
      throw new Error("Media item not found.");
    }

    const lang = settings.tmdbLanguage || "en-US";
    const imageLang = lang.toLowerCase().startsWith("pt") ? "pt" : "en";
    const append =
      kind === "movie"
        ? "credits,images,videos,release_dates,translations"
        : "credits,images,videos,content_ratings,external_ids,translations";
    const data = await apiGet(`/${kind === "movie" ? "movie" : "tv"}/${tmdbId}`, {
      language: lang,
      append_to_response: append,
      include_image_language: "en,pt,es,fr,de,it,ja,ko,null",
    });

    const title: string = (kind === "movie" ? data.title : data.name) || paths.title;
    const originalTitle: string | null = (kind === "movie" ? data.original_title : data.original_name) ?? null;
    const localizedTitles = extractLocalizedTitles(data.translations, kind);
    const activeLangKey = normalizeLogoLang(lang);
    if (activeLangKey && title) {
      localizedTitles[activeLangKey] = title;
    }
    const premiered: string | null = (kind === "movie" ? data.release_date : data.first_air_date) ?? null;
    const year = premiered && premiered.length >= 4 ? Number.parseInt(premiered.slice(0, 4), 10) : null;
    const plot: string | null = data.overview?.trim() || null;
    const tagline: string | null = data.tagline?.trim() || null;
    const rating: number | null = typeof data.vote_average === "number" ? Math.round(data.vote_average * 10) / 10 : null;
    const runtimeMin: number | null =
      kind === "movie"
        ? data.runtime ?? null
        : Array.isArray(data.episode_run_time) && data.episode_run_time.length > 0
          ? data.episode_run_time[0]
          : null;
    const mpaa = kind === "movie" ? extractMovieCert(data.release_dates, lang) : extractTvCert(data.content_ratings, lang);
    const genres: string[] = (data.genres ?? []).map((g: any) => g.name).filter(Boolean);
    const studios: string[] = (data.production_companies ?? []).map((c: any) => c.name).filter(Boolean);
    const directors: string[] = ((data.credits?.crew ?? []) as any[])
      .filter((c) => c.job === "Director")
      .map((c) => c.name)
      .filter(Boolean)
      .slice(0, 5);
    const cast: CastMember[] = ((data.credits?.cast ?? []) as any[])
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      .slice(0, 15)
      .map((c) => ({ name: c.name ?? "", role: c.character ?? "" }))
      .filter((c) => c.name);
    const trailerYoutubeId = extractTrailerKey(data.videos);
    const imdbId: string | null = data.imdb_id ?? data.external_ids?.imdb_id ?? null;
    const collectionId: string | null = data.belongs_to_collection?.id ? String(data.belongs_to_collection.id) : null;

    let posterPath = paths.posterPath;
    let backdropPath = paths.backdropPath;
    let landscapePath = paths.landscapePath;
    let logoPath = paths.logoPath;

    const bestPoster = data.poster_path as string | null;
    const bestBackdrop =
      pickBestImage(data.images?.backdrops, [null, imageLang, "en", "pt"]) ?? (data.backdrop_path as string | null);
    const bestLandscape =
      pickBestImage(data.images?.backdrops, [imageLang, "en", "pt", null]) ?? bestBackdrop;
    const bestLogo = pickBestImage(data.images?.logos, [imageLang, "en", "pt", null]);
    const localizedLogoEntries = pickBestLogoPerLang(data.images?.logos);
    const localizedLogos: Record<string, string> = { ...paths.localizedLogos };
    const localizedDownloads: Promise<void>[] = [];

    if (options.logoCacheDir) {
      for (const [l, langFile] of localizedLogoEntries.entries()) {
        const dest = localizedLogoCachePath(options.logoCacheDir, kind, id, l);
        localizedDownloads.push(
          downloadImage(langFile, dest).then((ok) => {
            if (ok && !logoPath) logoPath = dest;
          }),
        );
      }
    }

    const writeLocal = settings.writeLocalMetadata && existsSync(paths.folderPath);

    if (writeLocal) {
      const downloads: Promise<void>[] = [...localizedDownloads];
      if (bestPoster) {
        const dest = join(paths.folderPath, "folder.jpg");
        downloads.push(
          downloadImage(bestPoster, dest).then((ok) => {
            if (ok) posterPath = dest;
          }),
        );
      }
      if (bestBackdrop) {
        const dest = join(paths.folderPath, "backdrop.jpg");
        downloads.push(
          downloadImage(bestBackdrop, dest).then((ok) => {
            if (ok) backdropPath = dest;
          }),
        );
      }
      if (bestLandscape) {
        const dest = join(paths.folderPath, "landscape.jpg");
        downloads.push(
          downloadImage(bestLandscape, dest).then((ok) => {
            if (ok) landscapePath = dest;
          }),
        );
      }
      if (bestLogo) {
        const dest = join(paths.folderPath, "logo.png");
        downloads.push(
          downloadImage(bestLogo, dest).then((ok) => {
            if (ok) logoPath = dest;
          }),
        );
      }
      for (const [l, langFile] of localizedLogoEntries.entries()) {
        const dest = join(paths.folderPath, `logo.${l}.png`);
        downloads.push(
          downloadImage(langFile, dest).then((ok) => {
            if (ok) localizedLogos[l] = dest;
          }),
        );
      }
      await Promise.all(downloads);

      const nfoInput = {
        title,
        originalTitle,
        localizedTitles,
        year,
        tagline,
        plot,
        rating,
        mpaa,
        runtimeMin,
        premiered,
        genres,
        directors,
        studios,
        cast,
        tmdbId: String(tmdbId),
        imdbId,
        collectionId,
        trailerYoutubeId,
      };
      const nfoFile = join(paths.folderPath, kind === "movie" ? "movie.nfo" : "tvshow.nfo");
      writeFileSync(nfoFile, kind === "movie" ? buildMovieNfo(nfoInput) : buildTvShowNfo(nfoInput), "utf8");
    } else if (localizedDownloads.length > 0) {
      await Promise.all(localizedDownloads);
    }

    db.upsertMedia({
      kind,
      title,
      originalTitle,
      localizedTitles,
      year,
      tagline,
      plot,
      rating,
      mpaa,
      runtimeMin,
      premiered,
      genres,
      cast,
      directors,
      studios,
      tmdbId: String(tmdbId),
      imdbId,
      collectionId,
      trailerYoutubeId,
      folderPath: paths.folderPath,
      videoPath: paths.videoPath,
      posterPath,
      backdropPath,
      landscapePath,
      logoPath,
      localizedLogos,
      metadataComplete: true,
      folderMtime: paths.folderMtime,
    });

    // Update local seasons and episodes for TV shows
    if (kind === "show") {
      const existingDetail = db.getMediaDetail("show", id, 1);
      if (existingDetail) {
        for (const season of existingDetail.seasons) {
          try {
            const sData = await apiGet(`/tv/${tmdbId}/season/${season.seasonNumber}`, {
              language: lang,
            });
            const sTitle = sData.name || season.title;
            const sPlot = sData.overview?.trim() || season.plot;
            let sPoster: string | null = null;
            if (writeLocal && sData.poster_path) {
              const padded = String(season.seasonNumber).padStart(2, "0");
              const dest = join(paths.folderPath, `season${padded}-poster.jpg`);
              if (await downloadImage(sData.poster_path, dest)) sPoster = dest;
            }
            const firstEp = season.episodes[0];
            if (firstEp) {
              const epPaths = db.getEpisodePaths(firstEp.id);
              const seasonFolder = epPaths ? join(epPaths.videoPath, "..") : paths.folderPath;
              db.upsertSeason({
                showId: id,
                seasonNumber: season.seasonNumber,
                title: sTitle,
                plot: sPlot,
                posterPath: sPoster,
                folderPath: seasonFolder,
              });
              if (writeLocal) {
                writeFileSync(
                  join(seasonFolder, "season.nfo"),
                  buildSeasonNfo({ seasonNumber: season.seasonNumber, title: sTitle, plot: sPlot, year }),
                  "utf8",
                );
              }
            }

            const epMap = new Map<number, any>();
            for (const remoteEp of sData.episodes ?? []) {
              epMap.set(remoteEp.episode_number, remoteEp);
            }
            for (const localEp of season.episodes) {
              const remoteEp = epMap.get(localEp.episodeNumber);
              if (!remoteEp) continue;
              const epPaths = db.getEpisodePaths(localEp.id);
              if (!epPaths) continue;
              let thumbPath = epPaths.thumbPath;
              const stem = parse(epPaths.videoPath).name;
              const epFolder = join(epPaths.videoPath, "..");
              if (writeLocal && remoteEp.still_path) {
                const dest = join(epFolder, `${stem}-thumb.jpg`);
                if (await downloadImage(remoteEp.still_path, dest)) thumbPath = dest;
              }
              db.upsertEpisode({
                showId: id,
                seasonId: localEp.seasonId,
                seasonNumber: localEp.seasonNumber,
                episodeNumber: localEp.episodeNumber,
                title: remoteEp.name || localEp.title,
                plot: remoteEp.overview?.trim() || localEp.plot,
                rating: typeof remoteEp.vote_average === "number" ? Math.round(remoteEp.vote_average * 10) / 10 : localEp.rating,
                runtimeMin: remoteEp.runtime ?? localEp.runtimeMin,
                airDate: remoteEp.air_date ?? localEp.airDate,
                videoPath: epPaths.videoPath,
                thumbPath,
                fileSize: localEp.fileSize,
                metadataComplete: true,
              });
              if (writeLocal) {
                writeFileSync(
                  join(epFolder, `${stem}.nfo`),
                  buildEpisodeNfo({
                    title: remoteEp.name || localEp.title,
                    seasonNumber: localEp.seasonNumber,
                    episodeNumber: localEp.episodeNumber,
                    plot: remoteEp.overview?.trim() || null,
                    rating: typeof remoteEp.vote_average === "number" ? Math.round(remoteEp.vote_average * 10) / 10 : null,
                    runtimeMin: remoteEp.runtime ?? null,
                    airDate: remoteEp.air_date ?? null,
                    tmdbId: remoteEp.id ? String(remoteEp.id) : null,
                  }),
                  "utf8",
                );
              }
            }
          } catch {
            // Continue to the next season even if one fails
          }
        }
      }
    }

    options.onImageUpdated?.();
    return db.getMediaDetail(kind, id, 1)!;
  }

  async function enrichMissingMetadata(): Promise<TmdbStatus> {
    if (enrichPromise) return enrichPromise;

    enrichPromise = (async () => {
      status.running = true;
      status.currentItem = "";
      status.processed = 0;
      status.updated = 0;
      status.failed = 0;
      status.error = null;

      try {
        requireKey();
        const missing = db.listMissingMetadataMedia();
        status.total = missing.length;

        for (const item of missing) {
          status.currentItem = item.title;
          try {
            const folderName = item.folderPath.split(/[\\/]/).pop() ?? item.title;
            const yearMatch = folderName.match(/\((\d{4})\)/);
            const year = yearMatch ? Number.parseInt(yearMatch[1]!, 10) : null;
            const cleanTitle = folderName.replace(/\(\d{4}\)/, "").trim() || item.title;
            const results = await search(item.kind, cleanTitle, year);
            if (results[0]) {
              await applyMetadata(item.kind, item.id, results[0].tmdbId);
              status.updated++;
            } else {
              status.failed++;
            }
          } catch {
            status.failed++;
          } finally {
            status.processed++;
          }
        }
        status.lastRunAt = new Date().toISOString();
      } catch (err) {
        status.error = err instanceof Error ? err.message : String(err);
      } finally {
        status.running = false;
        status.currentItem = "";
        enrichPromise = null;
      }

      return { ...status };
    })();

    return enrichPromise;
  }

  async function syncAllTranslations(): Promise<TmdbStatus> {
    if (enrichPromise) return enrichPromise;

    enrichPromise = (async () => {
      status.running = true;
      status.currentItem = "";
      status.processed = 0;
      status.updated = 0;
      status.failed = 0;
      status.error = null;

      try {
        requireKey();
        const items = db.listMediaWithTmdbId();
        status.total = items.length;

        for (const item of items) {
          status.currentItem = item.title;
          try {
            const payload = await apiGet(
              `/${item.kind === "movie" ? "movie" : "tv"}/${item.tmdbId}/translations`,
            );
            const fetched = extractLocalizedTitles(payload, item.kind);
            const merged = { ...item.localizedTitles, ...fetched };
            db.updateLocalizedTitles(item.kind, item.id, { localizedTitles: merged });
            status.updated++;
          } catch {
            status.failed++;
          } finally {
            status.processed++;
          }
        }
        status.lastRunAt = new Date().toISOString();
      } catch (err) {
        status.error = err instanceof Error ? err.message : String(err);
      } finally {
        status.running = false;
        status.currentItem = "";
        enrichPromise = null;
      }

      return { ...status };
    })();

    return enrichPromise;
  }

  function getStatus(): TmdbStatus {
    return { ...status };
  }

  return { search, applyMetadata, enrichMissingMetadata, syncAllTranslations, getStatus };
}

export type TmdbClient = ReturnType<typeof createTmdbClient>;
