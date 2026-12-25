import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeMedia } from "../src/probe";
import {
  buildM3uPlaylist,
  buildNativeLaunchArgs,
  handleCompatStream,
  handleDirectStream,
} from "../src/streaming";

let tmpDir = "";
let compatMkv = "";
let directMkv = "";

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "cinevault-stream-test-"));
  compatMkv = join(tmpDir, "compat.mkv");
  directMkv = join(tmpDir, "direct.mkv");

  const r1 = Bun.spawnSync(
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
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "ac3",
      "-ac",
      "6",
      "-b:a",
      "384k",
      compatMkv,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  if (r1.exitCode !== 0) {
    throw new Error(`ffmpeg compat.mkv failed: ${new TextDecoder().decode(r1.stderr)}`);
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
      "testsrc2=size=320x180:rate=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440",
      "-t",
      "2",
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
      directMkv,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  if (r2.exitCode !== 0) {
    throw new Error(`ffmpeg direct.mkv failed: ${new TextDecoder().decode(r2.stderr)}`);
  }

  expect(statSync(compatMkv).size).toBeGreaterThan(65536);
});

afterAll(() => {
  if (tmpDir) {
    try {
      rmSync(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    } catch {
      // Ignore delayed temp handle release on Windows
    }
  }
});

describe("ffprobe media inspector", () => {
  test("detects H.264 + AC-3 5.1 (needsAudioCompat=true)", async () => {
    const info = await probeMedia(compatMkv);
    expect(info.codec.video?.codec).toBe("h264");
    expect(info.codec.audioTracks.length).toBeGreaterThanOrEqual(1);
    expect(info.codec.audioTracks[0]?.codec).toBe("ac3");
    expect(info.codec.audioTracks[0]?.channels).toBe(6);
    expect(info.codec.audioTracks[0]?.webCompatible).toBe(false);
    expect(info.codec.needsAudioCompat).toBe(true);
    expect(info.codec.durationSec).toBeGreaterThanOrEqual(3.5);
  });

  test("detects HEVC + AAC (needsAudioCompat=false)", async () => {
    const info = await probeMedia(directMkv);
    expect(info.codec.video?.codec).toBe("hevc");
    expect(info.codec.audioTracks[0]?.codec).toBe("aac");
    expect(info.codec.audioTracks[0]?.webCompatible).toBe(true);
    expect(info.codec.needsAudioCompat).toBe(false);
  });
});

describe("Direct Play HTTP 206 streaming", () => {
  test("serves exact 64KB byte range with 206 Partial Content", async () => {
    const req = new Request("http://localhost:8096/api/stream/movie/1", {
      headers: { Range: "bytes=0-65535" },
    });
    const t0 = performance.now();
    const res = handleDirectStream(req, compatMkv);
    const body = new Uint8Array(await res.arrayBuffer());
    const elapsed = performance.now() - t0;

    expect(res.status).toBe(206);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Range")).toMatch(/^bytes 0-65535\/\d+$/);
    expect(body.byteLength).toBe(65536);
    expect(elapsed).toBeLessThan(500);
  });

  test("handles HEAD request without body", () => {
    const req = new Request("http://localhost:8096/api/stream/movie/1", { method: "HEAD" });
    const res = handleDirectStream(req, compatMkv);
    expect(res.status).toBe(200);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(Number(res.headers.get("Content-Length"))).toBeGreaterThan(0);
    expect(res.body).toBeNull();
  });
});

describe("Audio-only compat remux (-c:v copy)", () => {
  test("produces fragmented MP4 with ftyp signature and aborts cleanly", async () => {
    const ac = new AbortController();
    const req = new Request("http://localhost:8096/api/stream/movie/1/compat?start=0&audioIdx=0", {
      signal: ac.signal,
    });
    const res = handleCompatStream(req, compatMkv, {
      startSec: 0,
      audioIdx: 0,
      videoCodec: "h264",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("video/mp4");
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(first.value!.byteLength).toBeGreaterThan(8);
    // MP4 box 'ftyp' at offset 4..8
    const boxType = new TextDecoder().decode(first.value!.subarray(4, 8));
    expect(boxType).toBe("ftyp");

    ac.abort();
    await reader.cancel().catch(() => {});
  }, 15000);
});

describe("Native player & playlist helpers", () => {
  test("builds valid M3U playlist", () => {
    const m3u = buildM3uPlaylist("Extermínio", "http://192.168.1.10:8096/api/stream/movie/1");
    expect(m3u).toContain("#EXTM3U");
    expect(m3u).toContain("#EXTINF:-1,Extermínio");
    expect(m3u).toContain("http://192.168.1.10:8096/api/stream/movie/1");
  });

  test("builds launch arguments for Windows default, mpv and vlc with subtitle", () => {
    const def = buildNativeLaunchArgs("", "D:\\video.mkv", "D:\\video.pob.srt");
    expect(def.cmd).toEqual(["cmd", "/c", "start", "", "D:\\video.mkv"]);

    const mpv = buildNativeLaunchArgs("C:\\mpv\\mpv.exe", "D:\\video.mkv", "D:\\video.pob.srt");
    expect(mpv.cmd).toEqual(["C:\\mpv\\mpv.exe", "--sub-file=D:\\video.pob.srt", "D:\\video.mkv"]);

    const vlc = buildNativeLaunchArgs("C:\\VLC\\vlc.exe", "D:\\video.mkv", "D:\\video.pob.srt");
    expect(vlc.cmd).toEqual(["C:\\VLC\\vlc.exe", "--sub-file", "D:\\video.pob.srt", "D:\\video.mkv"]);
  });
});
