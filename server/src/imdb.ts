/**
 * @module server/src/imdb
 * Zero-dependency IMDb official daily ratings sync (`title.ratings.tsv.gz`).
 * Streams and gunzips the official non-commercial IMDb dataset (~8.8 MB compressed)
 * directly in memory while retaining only IDs present in the local library.
 */

import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import type { ImdbSyncStatus } from "../../shared/types";
import type { CineVaultDb } from "./db";

export const IMDB_RATINGS_URL = "https://datasets.imdbws.com/title.ratings.tsv.gz";
const DEFAULT_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LAST_SYNC_META_KEY = "imdbLastSyncAt";

export interface ImdbRatingEntry {
  rating: number;
  votes: number;
}

/**
 * Streams a gzipped `title.ratings.tsv.gz` ReadableStream and extracts ratings for `wantedIds`.
 * Stops reading early as soon as every wanted ID has been matched.
 */
export async function parseImdbRatingsStream(
  body: ReadableStream<Uint8Array>,
  wantedIds: ReadonlySet<string>,
): Promise<Map<string, ImdbRatingEntry>> {
  const found = new Map<string, ImdbRatingEntry>();
  if (wantedIds.size === 0) return found;

  const gunzip = createGunzip();
  const webStream = Readable.fromWeb(body as any);
  // Swallow errors caused by early teardown once all wanted IDs are matched
  webStream.on("error", () => {});
  gunzip.on("error", () => {});

  const decompressed = webStream.pipe(gunzip);
  const rl = createInterface({ input: decompressed, crlfDelay: Infinity });

  let isHeader = true;
  try {
    for await (const line of rl) {
      if (isHeader) {
        isHeader = false;
        if (line.startsWith("tconst\t")) continue;
      }
      const tab1 = line.indexOf("\t");
      if (tab1 <= 0) continue;
      const id = line.slice(0, tab1);
      if (!wantedIds.has(id)) continue;

      const tab2 = line.indexOf("\t", tab1 + 1);
      if (tab2 <= tab1) continue;
      const ratingRaw = line.slice(tab1 + 1, tab2);
      const votesRaw = line.slice(tab2 + 1);
      if (ratingRaw === "\\N" || votesRaw === "\\N") continue;

      const rating = Number.parseFloat(ratingRaw);
      const votes = Number.parseInt(votesRaw, 10);
      if (!Number.isFinite(rating) || !Number.isFinite(votes)) continue;

      found.set(id, { rating: Math.round(rating * 10) / 10, votes });
      if (found.size >= wantedIds.size) {
        break;
      }
    }
  } finally {
    rl.close();
    decompressed.destroy();
    webStream.destroy();
  }

  return found;
}

/** Creates an IMDb ratings synchronizer backed by SQLite and an injectable `fetchFn`. */
export function createImdbRatingsSync(
  db: CineVaultDb,
  options: { fetchFn?: typeof fetch; datasetUrl?: string; minIntervalMs?: number } = {},
) {
  const fetchFn = options.fetchFn ?? fetch;
  const datasetUrl = options.datasetUrl ?? IMDB_RATINGS_URL;
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  let activePromise: Promise<ImdbSyncStatus> | null = null;

  const status: ImdbSyncStatus = {
    running: false,
    matched: 0,
    totalWithImdbId: 0,
    lastSyncAt: db.getMetaValue(LAST_SYNC_META_KEY),
    error: null,
  };

  function refreshCounts(): void {
    const items = db.listImdbIds();
    status.totalWithImdbId = items.length;
    status.matched = items.filter((i) => i.hasImdbRating).length;
    status.lastSyncAt = db.getMetaValue(LAST_SYNC_META_KEY);
  }

  async function sync(force = false): Promise<ImdbSyncStatus> {
    if (activePromise) return activePromise;

    const items = db.listImdbIds();
    status.totalWithImdbId = items.length;
    status.error = null;

    if (items.length === 0) {
      status.matched = 0;
      status.running = false;
      return { ...status };
    }

    const hasMissing = items.some((i) => !i.hasImdbRating);
    const lastSyncAt = db.getMetaValue(LAST_SYNC_META_KEY);
    status.lastSyncAt = lastSyncAt;
    if (!force && !hasMissing && lastSyncAt) {
      const ageMs = Date.now() - Date.parse(lastSyncAt);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < minIntervalMs) {
        status.matched = items.length;
        return { ...status };
      }
    }

    status.running = true;
    const run = (async () => {
      try {
        const res = await fetchFn(datasetUrl);
        if (!res.ok || !res.body) {
          throw new Error(`IMDb dataset HTTP ${res.status}`);
        }
        const wantedIds = new Set(items.map((i) => i.imdbId));
        const found = await parseImdbRatingsStream(res.body, wantedIds);
        const entries = Array.from(found.entries()).map(([imdbId, data]) => ({
          imdbId,
          rating: data.rating,
          votes: data.votes,
        }));
        if (entries.length > 0) {
          db.updateImdbRatings(entries);
        }
        const now = new Date().toISOString();
        db.setMetaValue(LAST_SYNC_META_KEY, now);
        status.lastSyncAt = now;
        const refreshed = db.listImdbIds();
        status.totalWithImdbId = refreshed.length;
        status.matched = refreshed.filter((i) => i.hasImdbRating).length;
      } catch (err) {
        status.error = err instanceof Error ? err.message : String(err);
      } finally {
        status.running = false;
        activePromise = null;
      }

      return { ...status };
    })();

    activePromise = run;
    return run;
  }

  function getStatus(): ImdbSyncStatus {
    if (!status.running) refreshCounts();
    return { ...status };
  }

  return { sync, getStatus };
}

export type ImdbRatingsSync = ReturnType<typeof createImdbRatingsSync>;
