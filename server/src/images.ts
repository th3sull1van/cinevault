/**
 * @module server/src/images
 * Local WebP thumbnail cache via `ffmpeg`, optimized for local, network, or cloud libraries (Google Drive, NAS, SMB).
 * Supports industry-standard BCP 47 localized logo resolution (`logo.pt-BR.png`, `logo.en.png`, `logo.ja.png`, etc.)
 * with RFC 4647 fallback lookup order.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

export type ImageSlot = "poster" | "backdrop" | "landscape" | "logo" | "thumb";

const ISO3_TO_BCP47: Record<string, string> = {
  pob: "pt-BR",
  por: "pt",
  eng: "en",
  jpn: "ja",
  spa: "es",
  fre: "fr",
  fra: "fr",
  deu: "de",
  ger: "de",
  ita: "it",
  kor: "ko",
  zho: "zh",
  chi: "zh",
};

const BCP47_TAG_RE = /^([a-z]{2})(?:[-_]([a-z]{2}))?$/i;
const LOGO_FILENAME_RE = /^(?:logo|clearlogo)\.([a-z]{2,3}(?:[-_][a-z]{2})?)\.(png|webp|svg)$/i;

/**
 * Normalizes locale strings (`pt-BR`, `pt_br`, `pob`, `en-US`, `jpn`) into canonical BCP 47 tags
 * (lowercase language, uppercase region). Returns `null` for invalid tags or `"default"`.
 */
export function normalizeLogoLang(raw?: string | null): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.toLowerCase() === "default") return null;
  const lower = trimmed.toLowerCase();
  if (ISO3_TO_BCP47[lower]) return ISO3_TO_BCP47[lower]!;
  const m = BCP47_TAG_RE.exec(trimmed);
  if (!m) return null;
  const lang = m[1]!.toLowerCase();
  const region = m[2]?.toUpperCase();
  return region ? `${lang}-${region}` : lang;
}

/**
 * Parses a localized logo filename such as `logo.pt-BR.png` or `clearlogo.ja.webp`
 * into its canonical BCP 47 tag. Returns `null` for generic `logo.png` or unrelated files.
 */
export function parseLogoFilenameLang(filename: string): string | null {
  const m = LOGO_FILENAME_RE.exec(filename.trim());
  if (!m) return null;
  return normalizeLogoLang(m[1]);
}

function baseLangOf(tag: string): string {
  const dash = tag.indexOf("-");
  return dash > 0 ? tag.slice(0, dash) : tag;
}

/** Returns the local cache path for a localized transparent logo PNG. */
export function localizedLogoCachePath(
  logoCacheDir: string,
  kind: "movie" | "show",
  id: number,
  lang: string,
): string {
  const norm = normalizeLogoLang(lang) ?? "en";
  return join(logoCacheDir, `${kind}_${id}_${norm}.png`);
}

/** Discovers canonical BCP 47 logo language tags cached for a movie or show. */
export function listCachedLogoLangs(
  logoCacheDir: string,
  kind: "movie" | "show",
  id: number,
): string[] {
  const prefix = `${kind}_${id}_`;
  try {
    const files = readdirSync(logoCacheDir);
    const langs = new Set<string>();
    for (const file of files) {
      if (!file.startsWith(prefix) || !file.toLowerCase().endsWith(".png")) continue;
      const rawLang = file.slice(prefix.length, -4);
      const norm = normalizeLogoLang(rawLang);
      if (norm) langs.add(norm);
    }
    return Array.from(langs).sort();
  } catch {
    return [];
  }
}

function findExistingByPredicate(
  entries: Record<string, string> | undefined,
  predicate: (lang: string) => boolean,
): string | null {
  if (!entries) return null;
  const keys = Object.keys(entries).sort();
  for (const key of keys) {
    if (!predicate(key)) continue;
    const filePath = entries[key];
    if (filePath && existsSync(filePath)) return filePath;
  }
  return null;
}

/**
 * Resolves the best local logo path using RFC 4647-style BCP 47 fallback precedence:
 * 1) exact BCP 47 match in `folderLogos`, then `logoCacheDir`
 * 2) base ISO 639-1 match (e.g. `pt` for `pt-BR`) in `folderLogos`, then `logoCacheDir`
 * 3) regional sibling of same base language (e.g. `pt-BR` for `pt`) in `folderLogos`, then `logoCacheDir`
 * 4) standard `defaultLogoPath` (`logo.png`)
 * 5) fallback `en` (folder then cache), then first available folder/cached logo
 *
 * When `lang="default"`, prefers `defaultLogoPath` directly.
 */
export function resolveLocalizedLogoPath(opts: {
  kind: "movie" | "show";
  id: number;
  lang?: string | null;
  defaultLogoPath: string | null;
  folderLogos?: Record<string, string>;
  logoCacheDir: string;
}): string | null {
  const rawLang = (opts.lang ?? "").trim().toLowerCase();
  const cachedLangs = listCachedLogoLangs(opts.logoCacheDir, opts.kind, opts.id);
  const cachedMap: Record<string, string> = {};
  for (const l of cachedLangs) {
    cachedMap[l] = localizedLogoCachePath(opts.logoCacheDir, opts.kind, opts.id, l);
  }

  if (rawLang === "default") {
    if (opts.defaultLogoPath && existsSync(opts.defaultLogoPath)) {
      return opts.defaultLogoPath;
    }
    const enFolder = findExistingByPredicate(opts.folderLogos, (k) => k === "en");
    if (enFolder) return enFolder;
    const enCache = findExistingByPredicate(cachedMap, (k) => k === "en");
    if (enCache) return enCache;
    return (
      findExistingByPredicate(opts.folderLogos, () => true) ??
      findExistingByPredicate(cachedMap, () => true)
    );
  }

  const requested = normalizeLogoLang(opts.lang);
  if (requested) {
    const base = baseLangOf(requested);

    // 1. Exact BCP 47 match
    const exactFolder = findExistingByPredicate(opts.folderLogos, (k) => k === requested);
    if (exactFolder) return exactFolder;
    const exactCache = findExistingByPredicate(cachedMap, (k) => k === requested);
    if (exactCache) return exactCache;

    // 2. Base ISO 639-1 match (e.g. pt-BR -> pt)
    if (base !== requested) {
      const baseFolder = findExistingByPredicate(opts.folderLogos, (k) => k === base);
      if (baseFolder) return baseFolder;
      const baseCache = findExistingByPredicate(cachedMap, (k) => k === base);
      if (baseCache) return baseCache;
    }

    // 3. Regional sibling match (e.g. pt -> pt-BR)
    const siblingFolder = findExistingByPredicate(
      opts.folderLogos,
      (k) => baseLangOf(k) === base,
    );
    if (siblingFolder) return siblingFolder;
    const siblingCache = findExistingByPredicate(cachedMap, (k) => baseLangOf(k) === base);
    if (siblingCache) return siblingCache;
  }

  // 4. Standard generic logo.png
  if (opts.defaultLogoPath && existsSync(opts.defaultLogoPath)) {
    return opts.defaultLogoPath;
  }

  // 5. Fallback to English, then any available localized logo
  const enFolder = findExistingByPredicate(opts.folderLogos, (k) => baseLangOf(k) === "en");
  if (enFolder) return enFolder;
  const enCache = findExistingByPredicate(cachedMap, (k) => baseLangOf(k) === "en");
  if (enCache) return enCache;

  const anyFolder = findExistingByPredicate(opts.folderLogos, () => true);
  if (anyFolder) return anyFolder;

  for (const preferred of ["en", "pt"] as const) {
    const candidate = cachedMap[preferred];
    if (candidate && existsSync(candidate)) return candidate;
  }
  return findExistingByPredicate(cachedMap, () => true);
}

export interface CachedImageResult {
  filePath: string;
  contentType: string;
  etag: string;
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

    // Serve vector SVG logos directly with zero transcoding
    if (sourcePath.toLowerCase().endsWith(".svg")) {
      const svgStat = statSync(sourcePath);
      const svgKey = Bun.hash(`${sourcePath}:${Math.floor(svgStat.mtimeMs)}:svg`).toString(16);
      return { filePath: sourcePath, contentType: "image/svg+xml", etag: `"${svgKey}"` };
    }

    const safeWidth = Math.max(120, Math.min(2400, Math.floor(width || 600)));
    const st = statSync(sourcePath);
    const key = Bun.hash(`${sourcePath}:${Math.floor(st.mtimeMs)}:${safeWidth}:${slot}`).toString(16);
    const destPath = join(cacheDir, `${key}.webp`);
    const etag = `"${key}"`;

    if (existsSync(destPath)) {
      return { filePath: destPath, contentType: "image/webp", etag };
    }

    const pending = inflight.get(destPath);
    if (pending) return pending;

    const job = (async (): Promise<CachedImageResult> => {
      await acquire();
      try {
        if (existsSync(destPath)) {
          return { filePath: destPath, contentType: "image/webp", etag };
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
          if (err) {
            return {
              filePath: sourcePath,
              contentType: sourcePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg",
              etag,
            };
          }
          throw new Error(`Failed to convert image (exit code ${code}).`);
        }
        return { filePath: destPath, contentType: "image/webp", etag };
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
