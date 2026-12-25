/**
 * @module server/src/images
 * Local WebP thumbnail cache via `ffmpeg`, optimized for local, network, or cloud libraries (Google Drive, NAS, SMB).
 * Limits concurrency to 3 simultaneous processes and deduplicates identical in-flight requests.
 */

import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

export type ImageSlot = "poster" | "backdrop" | "landscape" | "logo" | "thumb";

export interface CachedImageResult {
  filePath: string;
  contentType: string;
}

const MAX_WORKERS = 3;

/** Creates a disk-backed WebP cache manager with a bounded queue and request deduplication. */
export function createImageCache(cacheDir: string) {
  mkdirSync(cacheDir, { recursive: true });
  const inflight = new Map<string, Promise<CachedImageResult>>();
  const queue: Array<() => void> = [];
  let running = 0;

  function acquire(): Promise<void> {
    if (running < MAX_WORKERS) {
      running++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => queue.push(resolve));
  }

  function release(): void {
    running--;
    const next = queue.shift();
    if (next) {
      running++;
      next();
    }
  }

  async function getCachedImage(
    sourcePath: string,
    width: number,
    slot: ImageSlot,
  ): Promise<CachedImageResult> {
    if (!existsSync(sourcePath)) {
      throw new Error("Source image not found.");
    }

    const safeWidth = Math.max(120, Math.min(2400, Math.floor(width || 600)));
    const st = statSync(sourcePath);
    const key = Bun.hash(`${sourcePath}:${Math.floor(st.mtimeMs)}:${safeWidth}:${slot}`).toString(16);
    const destPath = join(cacheDir, `${key}.webp`);

    if (existsSync(destPath)) {
      return { filePath: destPath, contentType: "image/webp" };
    }

    const pending = inflight.get(destPath);
    if (pending) return pending;

    const job = (async (): Promise<CachedImageResult> => {
      await acquire();
      try {
        if (existsSync(destPath)) {
          return { filePath: destPath, contentType: "image/webp" };
        }
        const scaleExpr =
          slot === "logo" ? `scale='min(${safeWidth},iw)':-1` : `scale='min(${safeWidth},iw)':-2`;
        const args =
          slot === "logo"
            ? ["ffmpeg", "-y", "-v", "error", "-i", sourcePath, "-vf", scaleExpr, "-c:v", "libwebp", "-lossless", "0", "-quality", "86", "-compression_level", "4", destPath]
            : ["ffmpeg", "-y", "-v", "error", "-i", sourcePath, "-vf", scaleExpr, "-c:v", "libwebp", "-quality", "82", "-compression_level", "4", destPath];

        const proc = Bun.spawn(args, { stdout: "ignore", stderr: "pipe" });
        const code = await proc.exited;
        if (code !== 0 || !existsSync(destPath)) {
          const err = await new Response(proc.stderr).text();
          // Fallback: return the original file if libwebp rejects an exotic format
          if (err) {
            return {
              filePath: sourcePath,
              contentType: sourcePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg",
            };
          }
          throw new Error(`Failed to convert image (exit code ${code}).`);
        }
        return { filePath: destPath, contentType: "image/webp" };
      } finally {
        release();
      }
    })();

    inflight.set(destPath, job);
    try {
      return await job;
    } finally {
      inflight.delete(destPath);
    }
  }

  function clearCache(): void {
    try {
      rmSync(cacheDir, { recursive: true, force: true });
      mkdirSync(cacheDir, { recursive: true });
    } catch {
      // ignore
    }
  }

  return { getCachedImage, clearCache };
}

export type ImageCache = ReturnType<typeof createImageCache>;
