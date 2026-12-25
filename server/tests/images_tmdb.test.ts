import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../src/db";
import {
  createImageCache,
  localizedLogoCachePath,
  normalizeLogoLang,
  resolveLocalizedLogoPath,
} from "../src/images";
import { createTmdbClient } from "../src/tmdb";

let fixtureDir = "";
let landscapePath = "";
let logoPath = "";

beforeAll(() => {
  fixtureDir = mkdtempSync(join(tmpdir(), "cinevault-img-fixture-"));
  landscapePath = join(fixtureDir, "landscape.jpg");
  logoPath = join(fixtureDir, "logo.png");

  const r1 = Bun.spawnSync(
    [
      "ffmpeg",
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1920x1080",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      landscapePath,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  if (r1.exitCode !== 0) {
    throw new Error(`ffmpeg landscape.jpg failed: ${new TextDecoder().decode(r1.stderr)}`);
  }

  const r2 = Bun.spawnSync(
    [
      "ffmpeg",
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=red@0.5:s=800x300,format=rgba",
      "-frames:v",
      "1",
      logoPath,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  if (r2.exitCode !== 0) {
    throw new Error(`ffmpeg logo.png failed: ${new TextDecoder().decode(r2.stderr)}`);
  }
});

afterAll(() => {
  if (fixtureDir) {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
});

describe("WebP image cache", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("converts landscape.jpg and logo.png to smaller WebP and serves cache hits fast", async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), "cinevault-img-"));
    dirs.push(cacheDir);
    const cache = createImageCache(cacheDir);

    const first = await cache.getCachedImage(landscapePath, 480, "landscape");
    expect(first.contentType).toBe("image/webp");
    const bytes = new Uint8Array(readFileSync(first.filePath));
    // WebP magic: RIFF....WEBP
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe("WEBP");
    expect(bytes.byteLength).toBeLessThan(150_000);

    const t0 = performance.now();
    const hit = await cache.getCachedImage(landscapePath, 480, "landscape");
    const hitElapsed = performance.now() - t0;
    expect(hit.filePath).toBe(first.filePath);
    expect(hitElapsed).toBeLessThan(10);

    // Concurrent dedup on logo.png
    const [l1, l2] = await Promise.all([
      cache.getCachedImage(logoPath, 500, "logo"),
      cache.getCachedImage(logoPath, 500, "logo"),
    ]);
    expect(l1.filePath).toBe(l2.filePath);
    expect(l1.contentType).toBe("image/webp");
  }, 15000);
});

describe("TMDB client (mocked fetch)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("searches movies in pt-BR and normalizes results", async () => {
    const db = createDb(":memory:");
    db.updateSettings({ tmdbApiKey: "fake-key", tmdbLanguage: "pt-BR" });

    const mockFetch = async (input: URL | RequestInfo) => {
      const url = String(input);
      expect(url).toContain("language=pt-BR");
      expect(url).toContain("api_key=fake-key");
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 170,
              title: "Extermínio",
              original_title: "28 Days Later",
              release_date: "2002-10-31",
              overview: "Vírus mortal.",
              vote_average: 7.3,
              poster_path: "/poster.jpg",
            },
          ],
        }),
      );
    };

    const tmdb = createTmdbClient(db, { fetchFn: mockFetch as typeof fetch });
    const results = await tmdb.search("movie", "Extermínio", 2002);
    expect(results.length).toBe(1);
    expect(results[0]?.tmdbId).toBe(170);
    expect(results[0]?.year).toBe(2002);
    expect(results[0]?.posterUrl).toContain("/poster.jpg");
    db.close();
  });

  test("applies metadata and writes local NFO + images only when writeLocalMetadata=true", async () => {
    const folder = mkdtempSync(join(tmpdir(), "cinevault-tmdb-"));
    dirs.push(folder);
    const db = createDb(":memory:");
    db.updateSettings({ tmdbApiKey: "fake-key", tmdbLanguage: "pt-BR", writeLocalMetadata: true });

    const id = db.upsertMedia({
      kind: "movie",
      title: "Temp Movie",
      folderPath: folder,
      videoPath: join(folder, "Temp Movie.mkv"),
      metadataComplete: false,
    });

    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const mockFetch = async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.includes("image.tmdb.org")) {
        return new Response(fakePng, { headers: { "Content-Type": "image/png" } });
      }
      return new Response(
        JSON.stringify({
          id: 170,
          title: "Extermínio",
          original_title: "28 Days Later",
          overview: "Um vírus mortal assola o Reino Unido.",
          tagline: "Os dias estão contados.",
          vote_average: 7.2,
          runtime: 113,
          release_date: "2002-10-31",
          imdb_id: "tt0289043",
          poster_path: "/p.jpg",
          backdrop_path: "/b.jpg",
          genres: [{ name: "Terror" }, { name: "Ficção científica" }],
          production_companies: [{ name: "DNA Films" }],
          credits: {
            cast: [{ name: "Cillian Murphy", character: "Jim", order: 0 }],
            crew: [{ name: "Danny Boyle", job: "Director" }],
          },
          videos: {
            results: [{ site: "YouTube", type: "Trailer", key: "mWEhfF27O0c" }],
          },
          release_dates: {
            results: [
              { iso_3166_1: "BR", release_dates: [{ certification: "16" }] },
            ],
          },
          images: {
            logos: [
              { iso_639_1: "en", file_path: "/logo-en.png", vote_average: 5 },
              { iso_639_1: "pt", file_path: "/logo-pt.png", vote_average: 3 },
            ],
            backdrops: [
              { iso_639_1: null, file_path: "/clean-bg.jpg", vote_average: 8 },
              { iso_639_1: "pt", file_path: "/land-pt.jpg", vote_average: 6 },
            ],
          },
        }),
      );
    };

    const tmdb = createTmdbClient(db, { fetchFn: mockFetch as typeof fetch });
    const detail = await tmdb.applyMetadata("movie", id, 170);

    expect(detail.title).toBe("Extermínio");
    expect(detail.mpaa).toBe("BR-16");
    expect(detail.trailerYoutubeId).toBe("mWEhfF27O0c");
    expect(detail.metadataComplete).toBe(true);
    expect(existsSync(join(folder, "movie.nfo"))).toBe(true);
    expect(existsSync(join(folder, "folder.jpg"))).toBe(true);
    expect(existsSync(join(folder, "backdrop.jpg"))).toBe(true);
    expect(existsSync(join(folder, "landscape.jpg"))).toBe(true);
    expect(existsSync(join(folder, "logo.png"))).toBe(true);
    expect(readFileSync(join(folder, "movie.nfo"), "utf8")).toContain("BR-16");

    // When writeLocalMetadata=false, does not touch media folder but still caches localized logos
    const folder2 = mkdtempSync(join(tmpdir(), "cinevault-tmdb-ro-"));
    const logoCache = mkdtempSync(join(tmpdir(), "cinevault-logo-cache-"));
    dirs.push(folder2, logoCache);
    db.updateSettings({ writeLocalMetadata: false });
    const id2 = db.upsertMedia({
      kind: "movie",
      title: "Readonly Movie",
      folderPath: folder2,
      videoPath: join(folder2, "Readonly.mkv"),
      metadataComplete: false,
    });
    const tmdbCached = createTmdbClient(db, {
      fetchFn: mockFetch as typeof fetch,
      logoCacheDir: logoCache,
    });
    const detail2 = await tmdbCached.applyMetadata("movie", id2, 170);
    expect(detail2.title).toBe("Extermínio");
    expect(detail2.hasLogo).toBe(true);
    expect(existsSync(join(folder2, "movie.nfo"))).toBe(false);
    expect(existsSync(localizedLogoCachePath(logoCache, "movie", id2, "en"))).toBe(true);
    expect(existsSync(localizedLogoCachePath(logoCache, "movie", id2, "pt"))).toBe(true);

    db.close();
  });
});

describe("localized logo resolution", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("normalizes locale codes cleanly", () => {
    expect(normalizeLogoLang("pt-BR")).toBe("pt");
    expect(normalizeLogoLang("pt")).toBe("pt");
    expect(normalizeLogoLang("en-US")).toBe("en");
    expect(normalizeLogoLang("en")).toBe("en");
    expect(normalizeLogoLang("fr-FR")).toBeNull();
    expect(normalizeLogoLang(null)).toBeNull();
  });

  test("resolves localized cached logo, then default logo.png, then alternate cached logo", () => {
    const dir = mkdtempSync(join(tmpdir(), "cinevault-logo-res-"));
    const cacheDir = join(dir, "logos");
    dirs.push(dir);
    mkdirSync(cacheDir, { recursive: true });

    const defaultLogo = join(dir, "logo.png");
    const enLogo = localizedLogoCachePath(cacheDir, "movie", 7, "en");
    const ptLogo = localizedLogoCachePath(cacheDir, "movie", 7, "pt");
    writeFileSync(enLogo, "en");
    expect(
      resolveLocalizedLogoPath({ kind: "movie", id: 7, lang: "pt-BR", defaultLogoPath: null, logoCacheDir: cacheDir }),
    ).toBe(enLogo);

    writeFileSync(defaultLogo, "def");
    expect(
      resolveLocalizedLogoPath({ kind: "movie", id: 7, lang: "pt-BR", defaultLogoPath: defaultLogo, logoCacheDir: cacheDir }),
    ).toBe(defaultLogo);

    writeFileSync(ptLogo, "pt");
    expect(
      resolveLocalizedLogoPath({ kind: "movie", id: 7, lang: "pt-BR", defaultLogoPath: defaultLogo, logoCacheDir: cacheDir }),
    ).toBe(ptLogo);
    expect(
      resolveLocalizedLogoPath({ kind: "movie", id: 7, lang: "en-US", defaultLogoPath: defaultLogo, logoCacheDir: cacheDir }),
    ).toBe(enLogo);
  });
});
