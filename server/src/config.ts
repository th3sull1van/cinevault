/**
 * @module server/src/config
 * Path configuration, defaults, and automatic private IPv4 LAN address detection.
 */

import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { AppSettings } from "../../shared/types";

export const SERVER_DIR = resolve(dirname(import.meta.dir));
export const ROOT_DIR = resolve(SERVER_DIR, "..");
export const DATA_DIR = join(ROOT_DIR, "data");
export const DB_PATH = join(DATA_DIR, "cinevault.db");
export const IMAGE_CACHE_DIR = join(DATA_DIR, "cache", "images");
export const LOGO_CACHE_DIR = join(DATA_DIR, "cache", "logos");
export const SUB_CACHE_DIR = join(DATA_DIR, "cache", "subs");
export const HLS_CACHE_DIR = join(DATA_DIR, "cache", "hls");
export const WEB_DIST_DIR = join(ROOT_DIR, "web", "dist");

export const APP_NAME = "CineVault";
export const APP_VERSION = "1.0.0";

export const DEFAULT_SETTINGS: AppSettings = {
  moviesPath: process.env.CINEVAULT_MOVIES_PATH ?? "",
  showsPath: process.env.CINEVAULT_SHOWS_PATH ?? "",
  tmdbApiKey: process.env.CINEVAULT_TMDB_API_KEY ?? "",
  tmdbLanguage: process.env.CINEVAULT_TMDB_LANGUAGE ?? "en-US",
  writeLocalMetadata: true,
  scanIntervalMin: 30,
  nativePlayerCmd: process.env.CINEVAULT_NATIVE_PLAYER ?? "",
  port: Number.parseInt(process.env.CINEVAULT_PORT ?? "", 10) || 8096,
};

/**
 * Returns private IPv4 addresses on the local network (LAN), skipping loopback and common virtual interfaces.
 */
export function getLanIps(): string[] {
  const ifaces = networkInterfaces();
  const preferred: string[] = [];
  const others: string[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const isVirtual = /vethernet|wsl|docker|virtualbox|vmware|loopback|hyper-v/i.test(name);
    for (const info of entries) {
      if (info.internal || info.family !== "IPv4") continue;
      if (info.address.startsWith("169.254.")) continue; // link-local without DHCP
      if (isVirtual) {
        others.push(info.address);
      } else if (
        info.address.startsWith("192.168.") ||
        info.address.startsWith("10.") ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(info.address)
      ) {
        preferred.unshift(info.address);
      } else {
        others.push(info.address);
      }
    }
  }

  return Array.from(new Set([...preferred, ...others]));
}
