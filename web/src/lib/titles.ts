/**
 * @module web/src/lib/titles
 * Pure helpers for resolving localized media titles (RFC 4647 fallback)
 * and collecting distinct per-language title badges for DetailsModal.
 */

import { getLanguageLabel } from "../../../shared/languages";

export interface TitleSource {
  title: string;
  originalTitle?: string | null;
  localizedTitles?: Record<string, string>;
}

/**
 * Resolves the best display title for the active UI locale using RFC 4647 precedence:
 * 1) exact case-insensitive BCP 47 match in `localizedTitles`
 * 2) base ISO 639-1 match (e.g. `pt-BR` -> `pt`)
 * 3) regional sibling sharing the same base language (e.g. `pt` -> `pt-BR`)
 * 4) fallback to `item.title`, then `item.originalTitle`
 */
export function resolveDisplayTitle(item: TitleSource, locale: string): string {
  const map = item.localizedTitles;
  const req = locale.trim().toLowerCase();

  if (map && req) {
    const entries = Object.entries(map).filter(([, v]) => typeof v === "string" && v.trim().length > 0);
    if (entries.length > 0) {
      // 1. Exact case-insensitive match
      for (const [k, v] of entries) {
        if (k.trim().toLowerCase() === req) return v.trim();
      }
      // 2. Base ISO 639-1 match
      const base = req.split("-")[0] ?? req;
      for (const [k, v] of entries) {
        if (k.trim().toLowerCase() === base) return v.trim();
      }
      // 3. Regional sibling match
      for (const [k, v] of entries) {
        const kBase = k.trim().toLowerCase().split("-")[0];
        if (kBase === base) return v.trim();
      }
    }
  }

  return item.title.trim() || item.originalTitle?.trim() || "";
}

export interface TitleBadgeEntry {
  code: string;
  label: string;
  value: string;
}

const PRIORITY_CODES = ["original", "pt-BR", "en"];

/**
 * Collects ordered localized title badges prioritizing Original, PT-BR, and EN,
 * followed by any additional configured language codes (skipping blank entries).
 */
export function collectDistinctTitleBadges(item: TitleSource): TitleBadgeEntry[] {
  const out: TitleBadgeEntry[] = [];
  const orig = item.originalTitle?.trim();
  if (orig) {
    out.push({ code: "original", label: "ORIG", value: orig });
  }

  const map = item.localizedTitles ?? {};
  const normalized = new Map<string, { code: string; value: string }>();
  for (const [k, v] of Object.entries(map)) {
    const val = typeof v === "string" ? v.trim() : "";
    if (!val) continue;
    normalized.set(k.toLowerCase(), { code: k, value: val });
  }

  const added = new Set<string>();
  for (const pCode of PRIORITY_CODES) {
    if (pCode === "original") continue;
    const hit = normalized.get(pCode.toLowerCase());
    if (hit) {
      out.push({ code: hit.code, label: getLanguageLabel(hit.code), value: hit.value });
      added.add(pCode.toLowerCase());
    }
  }

  const rest = Array.from(normalized.entries())
    .filter(([k]) => !added.has(k))
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [, entry] of rest) {
    out.push({ code: entry.code, label: getLanguageLabel(entry.code), value: entry.value });
  }

  return out;
}
