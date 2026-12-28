/**
 * @module web/src/lib/nativeLinks
 * Native player deep-link builders (Android Intent with subtitle, VLC, Infuse, M3U)
 * and lightweight platform/stream-mode detection.
 */

import type { OwnerKind } from "../../../shared/types";

export type ClientPlatform = "windows" | "android" | "ios" | "tv" | "other";
export type WebStreamMode = "direct" | "compat" | "hls";
export type MobileNavStyle = "ios-liquid" | "android-expressive";

export interface NativeLinks {
  streamUrl: string;
  subtitleUrl: string | null;
  m3uUrl: string;
  vlcUrl: string;
  infuseUrl: string;
  androidIntentUrl: string;
}

/** Detects device platform from user-agent string. */
export function detectPlatform(userAgent?: string): ClientPlatform {
  const ua = (userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "")).toLowerCase();
  if (/smart-tv|smarttv|tizen|webos|googletv|bravia|netcast|aftb|aftm|afts/.test(ua)) return "tv";
  if (/android/.test(ua)) return "android";
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/windows/.test(ua)) return "windows";
  return "other";
}

/** Selects the mobile tab bar design language matching the detected platform. */
export function getMobileNavStyle(platform: ClientPlatform): MobileNavStyle {
  return platform === "ios" ? "ios-liquid" : "android-expressive";
}

/** Returns `true` only when the browser runs on the host server machine (`localhost`). */
export function isLocalHostClient(hostname?: string): boolean {
  const host = (hostname ?? (typeof window !== "undefined" ? window.location.hostname : "")).toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/**
 * Selects the best **zero video re-encoding** streaming mode:
 * - iOS/Safari with `.mkv` (`matroska`) or incompatible audio -> `"hls"` (fMP4 `-c:v copy`)
 * - Other browsers with incompatible audio (AC-3/DTS) -> `"compat"` (fMP4 `-c:v copy`)
 * - Otherwise -> `"direct"` (`HTTP 206` zero-copy)
 */
export function chooseWebStreamMode(opts: {
  platform: ClientPlatform;
  container?: string | null;
  needsAudioCompat?: boolean;
}): WebStreamMode {
  const container = (opts.container ?? "").toLowerCase();
  if (opts.platform === "ios") {
    if (container.includes("matroska") || container.includes("mkv") || container.includes("avi") || opts.needsAudioCompat) {
      return "hls";
    }
    return "direct";
  }
  if (opts.needsAudioCompat) return "compat";
  return "direct";
}

/** Builds all external playback URLs for a movie or episode (attaches `?token=` when auth is enabled). */
export function buildNativeLinks(opts: {
  origin: string;
  ownerKind: OwnerKind;
  ownerId: number;
  title: string;
  defaultSubId?: number | null;
  token?: string | null;
}): NativeLinks {
  const origin = opts.origin.replace(/\/+$/, "");
  const tokenSuffix = opts.token ? `?token=${encodeURIComponent(opts.token)}` : "";
  const streamUrl = `${origin}/api/stream/${opts.ownerKind}/${opts.ownerId}${tokenSuffix}`;
  const subtitleUrl = opts.defaultSubId
    ? `${origin}/api/subtitles/${opts.defaultSubId}.vtt${tokenSuffix}`
    : null;
  const m3uUrl = `${origin}/api/playlist/${opts.ownerKind}/${opts.ownerId}.m3u${tokenSuffix}`;
  const vlcUrl = `vlc://${streamUrl}`;
  const infuseUrl = `infuse://x-callback-url/play?url=${encodeURIComponent(streamUrl)}`;

  const stripped = streamUrl.replace(/^https?:\/\//i, "");
  const scheme = streamUrl.startsWith("https://") ? "https" : "http";
  const extras: string[] = [
    `scheme=${scheme}`,
    `type=video/*`,
    `S.title=${encodeURIComponent(opts.title)}`,
  ];
  if (subtitleUrl) {
    extras.push(`S.subtitles_location=${encodeURIComponent(subtitleUrl)}`);
  }
  const androidIntentUrl = `intent://${stripped}#Intent;action=android.intent.action.VIEW;${extras.join(";")};end`;

  return {
    streamUrl,
    subtitleUrl,
    m3uUrl,
    vlcUrl,
    infuseUrl,
    androidIntentUrl,
  };
}
