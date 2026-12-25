import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../src/db";
import { createHlsManager } from "../src/hls";
import { createServer } from "../src/index";

let fixtureDir = "";
let sampleMkv = "";

beforeAll(() => {
  fixtureDir = mkdtempSync(join(tmpdir(), "cinevault-hls-fixture-"));
  sampleMkv = join(fixtureDir, "sample-hevc.mkv");
  const r = Bun.spawnSync(
    [
      "ffmpeg",
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000",
      "-t",
      "4",
      "-c:v",
      "libx265",
      "-preset",
      "ultrafast",
      "-x265-params",
      "log-level=error",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ac",
      "2",
      sampleMkv,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  if (r.exitCode !== 0) {
    throw new Error(`ffmpeg sample-hevc.mkv failed: ${new TextDecoder().decode(r.stderr)}`);
  }
});

afterAll(() => {
  if (fixtureDir) {
    try {
      rmSync(fixtureDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    } catch {
      // Ignore delayed temp handle release on Windows
    }
  }
});

describe("HLS zero-reencode remux manager (iOS Safari MKV support)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) {
      try {
        rmSync(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      } catch {
        // Windows can hold temp cwd handle for a few ms after killing ffmpeg
      }
    }
  });

  test("starts fMP4 HLS session with -c:v copy and produces valid playlist + segment", async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), "cinevault-hls-"));
    dirs.push(cacheDir);
    const hls = createHlsManager(cacheDir);

    try {
      const s1 = await hls.ensureSession("movie:8", sampleMkv, {
        audioIdx: 0,
        videoCodec: "hevc",
      });
      const s2 = await hls.ensureSession("movie:8", sampleMkv, {
        audioIdx: 0,
        videoCodec: "hevc",
      });
      // Reuses existing session instead of spawning duplicate ffmpeg
      expect(s2.dir).toBe(s1.dir);

      const playlistPath = join(s1.dir, "index.m3u8");
      expect(existsSync(playlistPath)).toBe(true);
      const m3u8 = readFileSync(playlistPath, "utf8");
      expect(m3u8).toContain("#EXTM3U");
      expect(m3u8).toContain("#EXT-X-TARGETDURATION");
      expect(existsSync(join(s1.dir, "init.mp4"))).toBe(true);
      expect(m3u8).toMatch(/seg_\d+\.m4s/);

      const segMatch = m3u8.match(/(seg_\d+\.m4s)/);
      expect(segMatch).not.toBeNull();
      const segPath = hls.getSegmentPath("movie:8", segMatch![1]!);
      expect(segPath).not.toBeNull();
      expect(existsSync(segPath!)).toBe(true);
    } finally {
      hls.stopAll();
    }
  }, 20000);

  test("serves HLS playlist, init.mp4 and byte-range .m4s segment over HTTP", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "cinevault-hls-http-"));
    dirs.push(tmpDir);
    const db = createDb(":memory:");
    const movieId = db.upsertMedia({
      kind: "movie",
      title: "Extermínio",
      folderPath: fixtureDir,
      videoPath: sampleMkv,
      metadataComplete: true,
    });
    const srv = createServer({
      db,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "img"),
      subCacheDir: join(tmpDir, "sub"),
      hlsCacheDir: join(tmpDir, "hls"),
    });
    const base = `http://127.0.0.1:${srv.port}`;

    try {
      const m3u8Res = await fetch(`${base}/api/hls/movie/${movieId}/index.m3u8`);
      expect(m3u8Res.status).toBe(200);
      expect(m3u8Res.headers.get("Content-Type")).toContain("mpegurl");
      const m3u8 = await m3u8Res.text();
      expect(m3u8).toContain('#EXT-X-MAP:URI="init.mp4"');
      const seg = m3u8.match(/(seg_\d+\.m4s)/)?.[1];
      expect(seg).toBeTruthy();

      const initRes = await fetch(`${base}/api/hls/movie/${movieId}/init.mp4`);
      expect(initRes.status).toBe(200);
      const initBytes = new Uint8Array(await initRes.arrayBuffer());
      expect(initBytes.byteLength).toBeGreaterThan(8);
      expect(new TextDecoder().decode(initBytes.subarray(4, 8))).toBe("ftyp");

      const segRes = await fetch(`${base}/api/hls/movie/${movieId}/${seg}`, {
        headers: { Range: "bytes=0-1023" },
      });
      expect(segRes.status).toBe(206);
      expect((await segRes.arrayBuffer()).byteLength).toBe(1024);
    } finally {
      srv.stop(true);
      db.close();
    }
  }, 20000);
});
