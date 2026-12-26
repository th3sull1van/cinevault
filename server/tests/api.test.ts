import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type CineVaultDb } from "../src/db";
import { localizedLogoCachePath } from "../src/images";
import { createServer } from "../src/index";

describe("CineVault HTTP API integration", () => {
  let db: CineVaultDb;
  let tmpDir: string;
  let server: ReturnType<typeof createServer>;
  let baseUrl = "";
  let movieId = 0;
  let subId = 0;

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "cinevault-api-"));
    const fakeVideo = join(tmpDir, "Sample.mp4");
    const fakeSub = join(tmpDir, "Sample.pob.srt");
    writeFileSync(fakeVideo, Buffer.alloc(1024, 0x41));
    writeFileSync(fakeSub, "1\n00:00:01,000 --> 00:00:03,000\nHello CineVault!\n", "utf8");

    db = createDb(":memory:");
    movieId = db.upsertMedia({
      kind: "movie",
      title: "API Test Film",
      year: 2025,
      plot: "Test synopsis.",
      rating: 8.5,
      imdbId: "tt1375666",
      tmdbId: "27205",
      genres: ["Action"],
      folderPath: tmpDir,
      videoPath: fakeVideo,
      metadataComplete: true,
    });
    db.replaceExternalSubtitles("movie", movieId, [
      {
        filePath: fakeSub,
        language: "en",
        label: "English",
        format: "srt",
        isDefault: true,
      },
    ]);
    subId = db.getSubtitles("movie", movieId)[0]!.id;

    server = createServer({
      db,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "imgcache"),
      logoCacheDir: join(tmpDir, "logocache"),
      subCacheDir: join(tmpDir, "subcache"),
      imdbFetchFn: (async () =>
        new Response(
          Bun.gzipSync(
            Buffer.from("tconst\taverageRating\tnumVotes\ntt1375666\t8.8\t2612345\n", "utf8"),
          ),
          { status: 200 },
        )) as unknown as typeof fetch,
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
    writeFileSync(join(tmpDir, "index.html"), "<!doctype html><title>CineVault</title>", "utf8");
  });

  afterAll(() => {
    server.stop(true);
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test("health and system info return valid metadata", async () => {
    const h = await fetch(`${baseUrl}/api/health`).then((r) => r.json() as any);
    expect(h.ok).toBe(true);

    const info = await fetch(`${baseUrl}/api/system/info`).then((r) => r.json() as any);
    expect(info.appName).toBe("CineVault");
    expect(info.moviesCount).toBe(1);
    expect(typeof info.rssMemoryMb).toBe("number");
    expect(typeof info.imageCacheVersion).toBe("number");
  });

  test("settings GET/PUT and profiles CRUD work over HTTP", async () => {
    const s = await fetch(`${baseUrl}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tmdbLanguage: "pt-BR", scanIntervalMin: 15 }),
    }).then((r) => r.json() as any);
    expect(s.scanIntervalMin).toBe(15);

    const created = await fetch(`${baseUrl}/api/profiles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Living Room TV", avatarBg: "#16A34A", avatarIcon: "tv" }),
    }).then((r) => r.json() as any);
    expect(created.name).toBe("Living Room TV");

    const updated = await fetch(`${baseUrl}/api/profiles/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaultPlayer: "native" }),
    }).then((r) => r.json() as any);
    expect(updated.defaultPlayer).toBe("native");

    const delRes = await fetch(`${baseUrl}/api/profiles/${created.id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
  });

  test("home, library, media detail, progress and watchlist flow", async () => {
    const home = await fetch(`${baseUrl}/api/home?profileId=1`).then((r) => r.json() as any);
    expect(home.rows.length).toBeGreaterThan(0);

    const lib = (await fetch(`${baseUrl}/api/library?kind=movie&q=API&profileId=1`).then((r) => r.json())) as any[];
    expect(lib.length).toBe(1);

    const detail = await fetch(`${baseUrl}/api/media/movie/${movieId}?profileId=1`).then((r) => r.json() as any);
    expect(detail.title).toBe("API Test Film");
    expect(detail.subtitles.length).toBe(1);

    await fetch(`${baseUrl}/api/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profileId: 1,
        ownerKind: "movie",
        ownerId: movieId,
        positionSec: 120,
        durationSec: 600,
      }),
    });
    const home2 = await fetch(`${baseUrl}/api/home?profileId=1`).then((r) => r.json() as any);
    expect(home2.continueWatching.length).toBe(1);

    await fetch(`${baseUrl}/api/progress/mark-watched`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profileId: 1,
        ownerKind: "movie",
        ownerId: movieId,
        completed: true,
      }),
    });
    const home3 = await fetch(`${baseUrl}/api/home?profileId=1`).then((r) => r.json() as any);
    expect(home3.continueWatching.length).toBe(0);

    const wl = await fetch(`${baseUrl}/api/watchlist/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId: 1, mediaId: movieId }),
    }).then((r) => r.json() as any);
    expect(wl.inWatchlist).toBe(true);
  });

  test("stream 206, subtitle VTT, playlist M3U and SPA fallback work", async () => {
    const streamRes = await fetch(`${baseUrl}/api/stream/movie/${movieId}`, {
      headers: { Range: "bytes=0-127" },
    });
    expect(streamRes.status).toBe(206);
    expect((await streamRes.arrayBuffer()).byteLength).toBe(128);

    const vtt = await fetch(`${baseUrl}/api/subtitles/${subId}.vtt`).then((r) => r.text());
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("Hello CineVault!");

    const m3u = await fetch(`${baseUrl}/api/playlist/movie/${movieId}.m3u`).then((r) => r.text());
    expect(m3u).toContain("#EXTM3U");
    expect(m3u).toContain(`/api/stream/movie/${movieId}`);

    const spa = await fetch(`${baseUrl}/some-spa-route`).then((r) => r.text());
    expect(spa).toContain("CineVault");
  });

  test("serves localized logo images when cached for en and pt-BR", async () => {
    const logoDir = join(tmpDir, "logocache");
    mkdirSync(logoDir, { recursive: true });
    const ptLogo = localizedLogoCachePath(logoDir, "movie", movieId, "pt");
    const enLogo = localizedLogoCachePath(logoDir, "movie", movieId, "en");
    const r1 = Bun.spawnSync(
      ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red@0.8:s=200x80,format=rgba", "-frames:v", "1", ptLogo],
      { stdout: "ignore", stderr: "ignore" },
    );
    const r2 = Bun.spawnSync(
      ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue@0.8:s=200x80,format=rgba", "-frames:v", "1", enLogo],
      { stdout: "ignore", stderr: "ignore" },
    );
    expect(r1.exitCode).toBe(0);
    expect(r2.exitCode).toBe(0);

    const ptRes = await fetch(`${baseUrl}/api/image/movie/${movieId}/logo?w=200&lang=pt-BR`);
    const enRes = await fetch(`${baseUrl}/api/image/movie/${movieId}/logo?w=200&lang=en`);
    expect(ptRes.status).toBe(200);
    expect(enRes.status).toBe(200);
    expect(ptRes.headers.get("Content-Type")).toBe("image/webp");
    expect(enRes.headers.get("Content-Type")).toBe("image/webp");
    expect(ptRes.headers.get("Cache-Control")).toContain("must-revalidate");
    const ptEtag = ptRes.headers.get("ETag");
    expect(ptEtag).toBeTruthy();

    const notModified = await fetch(`${baseUrl}/api/image/movie/${movieId}/logo?w=200&lang=pt-BR`, {
      headers: { "If-None-Match": ptEtag! },
    });
    expect(notModified.status).toBe(304);

    const beforeClear = (await fetch(`${baseUrl}/api/system/info`).then((r) => r.json()) as any).imageCacheVersion;
    const clearRes = await fetch(`${baseUrl}/api/cache/clear`, { method: "POST" }).then((r) => r.json()) as any;
    expect(clearRes.ok).toBe(true);
    expect(clearRes.imageCacheVersion).toBeGreaterThan(beforeClear);

    const ptBytes = new Uint8Array(await ptRes.arrayBuffer());
    const enBytes = new Uint8Array(await enRes.arrayBuffer());
    expect(Buffer.compare(ptBytes, enBytes)).not.toBe(0);
  });

  test("syncs IMDb ratings via HTTP API and exposes them on media detail", async () => {
    const syncRes = await fetch(`${baseUrl}/api/imdb/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: true }),
    });
    expect(syncRes.status).toBe(202);

    // Wait briefly for in-process mock sync to complete
    let status: any = null;
    for (let i = 0; i < 20; i++) {
      status = await fetch(`${baseUrl}/api/imdb/status`).then((r) => r.json());
      if (!status.running && status.matched === 1) break;
      await Bun.sleep(20);
    }
    expect(status.matched).toBe(1);
    expect(status.totalWithImdbId).toBe(1);

    const detail = await fetch(`${baseUrl}/api/media/movie/${movieId}?profileId=1`).then((r) =>
      r.json() as Promise<any>,
    );
    expect(detail.imdbRating).toBe(8.8);
    expect(detail.imdbVotes).toBe(2612345);
    expect(detail.imdbId).toBe("tt1375666");
    expect(detail.tmdbId).toBe("27205");
  });

  test("updates and validates per-cover posterLogoPosition via PATCH /api/media/:kind/:id/display", async () => {
    const badRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/display`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posterLogoPosition: "middle" }),
    });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${baseUrl}/api/media/movie/999999/display`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posterLogoPosition: "top" }),
    });
    expect(missingRes.status).toBe(404);

    const topRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/display`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posterLogoPosition: "top" }),
    });
    expect(topRes.status).toBe(200);
    expect(((await topRes.json()) as any).posterLogoPosition).toBe("top");

    const detailTop = (await fetch(`${baseUrl}/api/media/movie/${movieId}?profileId=1`).then((r) => r.json())) as any;
    expect(detailTop.posterLogoPosition).toBe("top");

    const libTop = (await fetch(`${baseUrl}/api/library?kind=movie&profileId=1`).then((r) => r.json())) as any[];
    expect(libTop.find((i) => i.id === movieId)?.posterLogoPosition).toBe("top");

    const centerRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/display`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posterLogoPosition: "center" }),
    });
    expect(centerRes.status).toBe(200);
    expect(((await centerRes.json()) as any).posterLogoPosition).toBe("center");
    const detailCenter = (await fetch(`${baseUrl}/api/media/movie/${movieId}?profileId=1`).then((r) => r.json())) as any;
    expect(detailCenter.posterLogoPosition).toBe("center");

    const bottomRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/display`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ posterLogoPosition: "bottom" }),
    });
    expect(bottomRes.status).toBe(200);
    const detailBottom = (await fetch(`${baseUrl}/api/media/movie/${movieId}?profileId=1`).then((r) => r.json())) as any;
    expect(detailBottom.posterLogoPosition).toBe("bottom");
  });

  test("updates and searches localized titles via PATCH /api/media/:kind/:id/titles", async () => {
    const badRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/titles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localizedTitles: ["invalid"] }),
    });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${baseUrl}/api/media/movie/999999/titles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localizedTitles: { en: "Ghost" } }),
    });
    expect(missingRes.status).toBe(404);

    const okRes = await fetch(`${baseUrl}/api/media/movie/${movieId}/titles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        originalTitle: "API テスト映画",
        localizedTitles: { en: "API Test Film", "pt-BR": "Filme de Teste API", ja: "APIテスト", empty: "   " },
      }),
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.originalTitle).toBe("API テスト映画");
    expect(body.localizedTitles).toEqual({
      en: "API Test Film",
      "pt-BR": "Filme de Teste API",
      ja: "APIテスト",
    });

    const foundByPt = (await fetch(`${baseUrl}/api/library?q=${encodeURIComponent("Filme de Teste")}&profileId=1`).then((r) => r.json())) as any[];
    expect(foundByPt.length).toBe(1);
    expect(foundByPt[0].id).toBe(movieId);
  });
});
