import { describe, expect, test } from "bun:test";
import { createDb } from "../src/db";
import { createImdbRatingsSync, parseImdbRatingsStream } from "../src/imdb";

function gzipTsv(lines: string[]): ReadableStream<Uint8Array> {
  const bytes = Bun.gzipSync(Buffer.from(lines.join("\n"), "utf8"));
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe("IMDb official ratings dataset parser", () => {
  test("streams gzipped TSV, skips header/invalid rows, and stops early when all matched", async () => {
    const stream = gzipTsv([
      "tconst\taverageRating\tnumVotes",
      "tt0000001\t5.7\t2100",
      "tt0289043\t7.54\t450000",
      "tt0999999\t\\N\t100",
      "tt1375666\t8.8\t2612345",
      "tt9999999\t9.9\t999",
    ]);

    const wanted = new Set(["tt0289043", "tt1375666"]);
    const map = await parseImdbRatingsStream(stream, wanted);

    expect(map.size).toBe(2);
    expect(map.get("tt0289043")).toEqual({ rating: 7.5, votes: 450000 });
    expect(map.get("tt1375666")).toEqual({ rating: 8.8, votes: 2612345 });
    expect(map.has("tt0000001")).toBe(false);
    expect(map.has("tt9999999")).toBe(false);
  });
});

describe("IMDb ratings sync & DB persistence", () => {
  test("syncs ratings, skips redundant fetches inside minInterval, supports force=true, and preserves on rescan", async () => {
    const db = createDb(":memory:");
    let fetchCalls = 0;

    const id = db.upsertMedia({
      kind: "movie",
      title: "Inception",
      imdbId: "tt1375666",
      tmdbId: "27205",
      rating: 8.4,
      folderPath: "/movies/Inception",
      videoPath: "/movies/Inception/inception.mp4",
      metadataComplete: true,
    });

    const mockFetch = (async () => {
      fetchCalls++;
      return new Response(
        gzipTsv([
          "tconst\taverageRating\tnumVotes",
          "tt1375666\t8.8\t2612345",
        ]),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const syncer = createImdbRatingsSync(db, {
      fetchFn: mockFetch,
      minIntervalMs: 24 * 60 * 60 * 1000,
    });

    const first = await syncer.sync(false);
    expect(fetchCalls).toBe(1);
    expect(first.matched).toBe(1);
    expect(first.totalWithImdbId).toBe(1);
    expect(first.error).toBeNull();

    const detail = db.getMediaDetail("movie", id, 1)!;
    expect(detail.imdbRating).toBe(8.8);
    expect(detail.imdbVotes).toBe(2612345);

    // Calling sync again without force skips download because item is already rated & fresh
    const second = await syncer.sync(false);
    expect(fetchCalls).toBe(1);
    expect(second.matched).toBe(1);

    // Calling with force=true fetches again
    await syncer.sync(true);
    expect(fetchCalls).toBe(2);

    // Rescanning with same imdbId and omitted imdbRating preserves synced values
    db.upsertMedia({
      kind: "movie",
      title: "Inception",
      imdbId: "tt1375666",
      tmdbId: "27205",
      rating: 8.4,
      folderPath: "/movies/Inception",
      videoPath: "/movies/Inception/inception.mp4",
      metadataComplete: true,
    });
    const preserved = db.getMediaDetail("movie", id, 1)!;
    expect(preserved.imdbRating).toBe(8.8);
    expect(preserved.imdbVotes).toBe(2612345);

    // Changing imdbId clears old imdbRating/imdbVotes
    db.upsertMedia({
      kind: "movie",
      title: "Inception",
      imdbId: "tt9999999",
      tmdbId: "27205",
      rating: 8.4,
      folderPath: "/movies/Inception",
      videoPath: "/movies/Inception/inception.mp4",
      metadataComplete: true,
    });
    const cleared = db.getMediaDetail("movie", id, 1)!;
    expect(cleared.imdbRating).toBeNull();
    expect(cleared.imdbVotes).toBeNull();

    db.close();
  });
});
