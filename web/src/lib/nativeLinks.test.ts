import { describe, expect, test } from "bun:test";
import { buildNativeLinks, chooseWebStreamMode, detectPlatform, getMobileNavStyle, isLocalHostClient } from "./nativeLinks";

describe("native player links builder", () => {
  test("builds Android intent, vlc, infuse and m3u URLs including subtitle location", () => {
    const links = buildNativeLinks({
      origin: "http://192.168.1.20:8096",
      ownerKind: "movie",
      ownerId: 42,
      title: "Extermínio",
      defaultSubId: 9,
    });
    expect(links.streamUrl).toBe("http://192.168.1.20:8096/api/stream/movie/42");
    expect(links.subtitleUrl).toBe("http://192.168.1.20:8096/api/subtitles/9.vtt");
    expect(links.m3uUrl).toBe("http://192.168.1.20:8096/api/playlist/movie/42.m3u");
    expect(links.vlcUrl).toBe("vlc://http://192.168.1.20:8096/api/stream/movie/42");
    expect(links.infuseUrl).toContain("infuse://x-callback-url/play?url=");
    expect(links.androidIntentUrl).toContain("intent://192.168.1.20:8096/api/stream/movie/42");
    expect(links.androidIntentUrl).toContain("S.subtitles_location=");
    expect(links.streamUrl).not.toContain("?token=");
  });

  test("appends scoped playback token to stream, subtitle, m3u, and native player deep links", () => {
    const links = buildNativeLinks({
      origin: "https://vault.example.com",
      ownerKind: "episode",
      ownerId: 7,
      title: "Pilot",
      defaultSubId: 12,
      token: "abc.def+123",
    });
    const enc = encodeURIComponent("abc.def+123");
    expect(links.streamUrl).toBe(`https://vault.example.com/api/stream/episode/7?token=${enc}`);
    expect(links.subtitleUrl).toBe(`https://vault.example.com/api/subtitles/12.vtt?token=${enc}`);
    expect(links.m3uUrl).toBe(`https://vault.example.com/api/playlist/episode/7.m3u?token=${enc}`);
    expect(links.vlcUrl).toBe(`vlc://https://vault.example.com/api/stream/episode/7?token=${enc}`);
    expect(links.androidIntentUrl).toContain(`token=${enc}`);
  });

  test("detects user platform from user agent", () => {
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe("android");
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("ios");
    expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(detectPlatform("Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0)")).toBe("tv");
  });

  test("detects localhost vs LAN client correctly", () => {
    expect(isLocalHostClient("localhost")).toBe(true);
    expect(isLocalHostClient("127.0.0.1")).toBe(true);
    expect(isLocalHostClient("::1")).toBe(true);
    expect(isLocalHostClient("192.168.1.50")).toBe(false);
  });

  test("chooses optimal zero-reencode web stream mode (HLS for iOS MKV)", () => {
    expect(
      chooseWebStreamMode({
        platform: "ios",
        container: "matroska",
        needsAudioCompat: false,
      }),
    ).toBe("hls");
    expect(
      chooseWebStreamMode({
        platform: "ios",
        container: "mov",
        needsAudioCompat: false,
      }),
    ).toBe("direct");
    expect(
      chooseWebStreamMode({
        platform: "ios",
        container: "mov",
        needsAudioCompat: true,
      }),
    ).toBe("hls");
    expect(
      chooseWebStreamMode({
        platform: "windows",
        container: "matroska",
        needsAudioCompat: true,
      }),
    ).toBe("compat");
    expect(
      chooseWebStreamMode({
        platform: "windows",
        container: "matroska",
        needsAudioCompat: false,
      }),
    ).toBe("direct");
  });

  test("resolves mobile tab bar design language per platform", () => {
    expect(getMobileNavStyle("ios")).toBe("ios-liquid");
    expect(getMobileNavStyle("android")).toBe("android-expressive");
    expect(getMobileNavStyle("windows")).toBe("android-expressive");
    expect(getMobileNavStyle("tv")).toBe("android-expressive");
    expect(getMobileNavStyle("other")).toBe("android-expressive");
  });
});
