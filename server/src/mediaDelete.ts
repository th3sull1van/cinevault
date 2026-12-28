/**
 * @module server/src/mediaDelete
 * Safety guards and cache cleanup helpers for permanent media folder deletion.
 */

import { existsSync, lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { isAbsolute, join, parse, relative, resolve } from "node:path";
import type { MediaKind } from "../../shared/types";

function normalizeForCompare(p: string): string {
  const resolved = resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isStrictDescendant(parent: string, child: string): boolean {
  const cmpParent = normalizeForCompare(parent);
  const cmpChild = normalizeForCompare(child);
  const rel = relative(cmpParent, cmpChild);
  return rel !== "" && rel !== "." && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Validates that `folderPath` is a strict descendant of at least one configured library root
 * and is not a filesystem root or symlink/junction escaping the library root.
 * Returns the resolved target path on success, or throws an Error describing the violation.
 */
export function assertSafeMediaFolderPath(folderPath: string, allowedRoots: string[]): string {
  const trimmed = folderPath.trim();
  if (!trimmed) {
    throw new Error("Media folder path is empty.");
  }

  const target = resolve(trimmed);
  if (parse(target).root === target) {
    throw new Error("Refusing to delete a filesystem root directory.");
  }

  const roots = allowedRoots.map((r) => r.trim()).filter(Boolean).map((r) => resolve(r));
  if (roots.length === 0) {
    throw new Error("Library directory is not configured.");
  }

  const matchedRoot = roots.find((root) => isStrictDescendant(root, target));
  if (!matchedRoot) {
    throw new Error("Cannot delete folder outside the configured library directory.");
  }

  if (existsSync(target)) {
    const lst = lstatSync(target);
    if (lst.isSymbolicLink()) {
      throw new Error("Refusing to delete a symbolic link or junction.");
    }
    if (existsSync(matchedRoot)) {
      const realRoot = realpathSync(matchedRoot);
      const realTarget = realpathSync(target);
      if (!isStrictDescendant(realRoot, realTarget)) {
        throw new Error("Cannot delete folder resolving outside the configured library directory.");
      }
    }
  }

  return target;
}

/** Best-effort removal of cached localized logo PNGs (`${kind}_${id}_*.png`). */
export function removeCachedMediaLogos(logoCacheDir: string, kind: MediaKind, id: number): void {
  const prefix = `${kind}_${id}_`;
  try {
    if (!existsSync(logoCacheDir)) return;
    for (const entry of readdirSync(logoCacheDir)) {
      if (entry.startsWith(prefix) && entry.toLowerCase().endsWith(".png")) {
        try {
          rmSync(join(logoCacheDir, entry), { force: true });
        } catch {
          // ignore individual cache file cleanup errors
        }
      }
    }
  } catch {
    // ignore missing/inaccessible cache dir
  }
}
