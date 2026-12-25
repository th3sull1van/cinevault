/**
 * @module server/src/hls
 * On-demand fMP4 HLS remux manager (`-c:v copy`, **zero video re-encoding**)
 * for full `.mkv` compatibility (H.264, HEVC/hvc1, AV1) on iOS/iPadOS Safari.
 * Keeps at most 2 concurrent active sessions and reaps idle sessions after 2 minutes.
 */

import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

export interface HlsSessionOptions {
  audioIdx?: number;
  videoCodec?: string | null;
}

interface HlsSession {
  key: string;
  dir: string;
  proc: ReturnType<typeof Bun.spawn> | null;
  lastAccessMs: number;
  ready: Promise<void>;
}

const MAX_SESSIONS = 2;
const IDLE_TIMEOUT_MS = 2 * 60 * 1000;
const START_TIMEOUT_MS = 10_000;

/** Creates the HLS session manager backed by a temporary cache directory (`cacheDir`). */
export function createHlsManager(cacheDir: string) {
  mkdirSync(cacheDir, { recursive: true });
  const sessions = new Map<string, HlsSession>();

  const reaper = setInterval(() => {
    const now = Date.now();
    for (const [key, s] of sessions.entries()) {
      if (now - s.lastAccessMs > IDLE_TIMEOUT_MS) {
        stopSession(key);
      }
    }
  }, 30_000);
  reaper.unref?.();

  function sessionDir(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9_-]/g, "_");
    return join(cacheDir, safe);
  }

  function stopSession(key: string): void {
    const s = sessions.get(key);
    if (!s) return;
    sessions.delete(key);
    try {
      s.proc?.kill();
    } catch {
      // Process already exited
    }
    try {
      rmSync(s.dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  function stopAll(): void {
    clearInterval(reaper);
    for (const key of Array.from(sessions.keys())) {
      stopSession(key);
    }
  }

  function evictOldestIfNeeded(): void {
    if (sessions.size < MAX_SESSIONS) return;
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, s] of sessions.entries()) {
      if (s.lastAccessMs < oldestTime) {
        oldestTime = s.lastAccessMs;
        oldestKey = key;
      }
    }
    if (oldestKey) stopSession(oldestKey);
  }

  async function waitForFirstSegment(dir: string, proc: ReturnType<typeof Bun.spawn>): Promise<void> {
    const playlist = join(dir, "index.m3u8");
    const initFile = join(dir, "init.mp4");
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (existsSync(playlist) && existsSync(initFile)) {
        const text = readFileSync(playlist, "utf8");
        if (/seg_\d+\.m4s/.test(text)) return;
      }
      if (proc.exitCode !== null && proc.exitCode !== 0) {
        throw new Error(`ffmpeg HLS failed (exit code ${proc.exitCode}).`);
      }
      await Bun.sleep(100);
    }
    throw new Error("Timed out waiting for the first HLS segment.");
  }

  async function ensureSession(
    key: string,
    videoPath: string,
    opts: HlsSessionOptions = {},
  ): Promise<{ key: string; dir: string; playlistPath: string }> {
    if (!existsSync(videoPath)) {
      throw new Error("Video file not found.");
    }

    const audioIdx = Math.max(0, Math.floor(opts.audioIdx ?? 0));
    const fullKey = `${key}_a${audioIdx}`;
    const existing = sessions.get(fullKey);
    if (existing) {
      existing.lastAccessMs = Date.now();
      await existing.ready;
      return { key: fullKey, dir: existing.dir, playlistPath: join(existing.dir, "index.m3u8") };
    }

    evictOldestIfNeeded();

    const dir = sessionDir(fullKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });

    const playlistPath = join(dir, "index.m3u8");

    const args = [
      "ffmpeg",
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      videoPath,
      "-map",
      "0:v:0",
      "-map",
      `0:a:${audioIdx}?`,
      "-c:v",
      "copy",
      ...(opts.videoCodec?.toLowerCase() === "hevc" ? ["-tag:v", "hvc1"] : []),
      "-c:a",
      "aac",
      "-ac",
      "2",
      "-b:a",
      "192k",
      "-f",
      "hls",
      "-hls_time",
      "4",
      "-hls_list_size",
      "0",
      "-hls_playlist_type",
      "event",
      "-hls_segment_type",
      "fmp4",
      "-hls_fmp4_init_filename",
      "init.mp4",
      "-hls_segment_filename",
      "seg_%05d.m4s",
      "index.m3u8",
    ];

    const proc = Bun.spawn(args, { cwd: dir, stdout: "ignore", stderr: "ignore" });
    const session: HlsSession = {
      key: fullKey,
      dir,
      proc,
      lastAccessMs: Date.now(),
      ready: waitForFirstSegment(dir, proc),
    };
    sessions.set(fullKey, session);

    try {
      await session.ready;
      return { key: fullKey, dir, playlistPath };
    } catch (err) {
      stopSession(fullKey);
      throw err;
    }
  }

  function getSegmentPath(key: string, segmentName: string, audioIdx = 0): string | null {
    const safeName = basename(segmentName);
    if (!/^(init\.mp4|seg_\d+\.m4s)$/.test(safeName)) return null;
    const fullKey = `${key}_a${Math.max(0, Math.floor(audioIdx))}`;
    const s = sessions.get(fullKey);
    const dir = s?.dir ?? sessionDir(fullKey);
    if (s) s.lastAccessMs = Date.now();
    const target = join(dir, safeName);
    return existsSync(target) ? target : null;
  }

  return { ensureSession, getSegmentPath, stopSession, stopAll };
}

export type HlsManager = ReturnType<typeof createHlsManager>;
