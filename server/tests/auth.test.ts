import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePasswordHash, resolveAuthConfigFromEnv } from "../src/auth";
import { createDb, type CineVaultDb } from "../src/db";
import { createServer } from "../src/index";

describe("auth configuration helpers", () => {
  test("parsePasswordHash accepts raw Argon2id and b64:-wrapped hashes and rejects invalid strings", () => {
    const rawHash = Bun.password.hashSync("my-secret", {
      algorithm: "argon2id",
      memoryCost: 16384,
      timeCost: 2,
    });
    const b64Hash = `b64:${Buffer.from(rawHash, "utf8").toString("base64")}`;

    expect(parsePasswordHash(rawHash)).toBe(rawHash);
    expect(parsePasswordHash(b64Hash)).toBe(rawHash);
    expect(parsePasswordHash("")).toBeNull();
    expect(parsePasswordHash("plaintext")).toBeNull();
    expect(parsePasswordHash("b64:not-a-hash")).toBeNull();
  });

  test("resolveAuthConfigFromEnv handles default off, auto-enable, explicit false override, and fail-closed true", () => {
    expect(resolveAuthConfigFromEnv({}).enabled).toBe(false);
    expect(
      resolveAuthConfigFromEnv({ CINEVAULT_AUTH_USER: "admin", CINEVAULT_AUTH_PASSWORD: "pw" }).enabled,
    ).toBe(true);
    expect(
      resolveAuthConfigFromEnv({
        CINEVAULT_AUTH_ENABLED: "false",
        CINEVAULT_AUTH_USER: "admin",
        CINEVAULT_AUTH_PASSWORD: "pw",
      }).enabled,
    ).toBe(false);
    const forced = resolveAuthConfigFromEnv({ CINEVAULT_AUTH_ENABLED: "true" });
    expect(forced.enabled).toBe(true);
    expect(forced.username).toBeUndefined();
  });
});

describe("CineVault HTTP auth & scoped playback tokens", () => {
  let tmpDir: string;
  let movieId = 0;
  let otherMovieId = 0;
  let subId = 0;
  let disabledServer: ReturnType<typeof createServer>;
  let disabledDb: CineVaultDb;
  let misconfiguredServer: ReturnType<typeof createServer>;
  let misconfiguredDb: CineVaultDb;
  let authServer: ReturnType<typeof createServer>;
  let authDb: CineVaultDb;
  let authBase = "";
  let authHash = "";

  function seedDb(targetDir: string) {
    const db = createDb(":memory:");
    const v1 = join(targetDir, "Film1.mp4");
    const v2 = join(targetDir, "Film2.mp4");
    const sub = join(targetDir, "Film1.srt");
    const img = join(targetDir, "poster.png");
    const id1 = db.upsertMedia({
      kind: "movie",
      title: "Protected Film",
      folderPath: join(targetDir, "f1"),
      videoPath: v1,
      posterPath: img,
      metadataComplete: true,
    });
    const id2 = db.upsertMedia({
      kind: "movie",
      title: "Other Film",
      folderPath: join(targetDir, "f2"),
      videoPath: v2,
      metadataComplete: true,
    });
    db.replaceExternalSubtitles("movie", id1, [
      { filePath: sub, language: "en", label: "English", format: "srt", isDefault: true },
    ]);
    return { db, id1, id2, subId: db.getSubtitles("movie", id1)[0]!.id };
  }

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "cinevault-auth-"));
    writeFileSync(join(tmpDir, "Film1.mp4"), Buffer.alloc(512, 0x42));
    writeFileSync(join(tmpDir, "Film2.mp4"), Buffer.alloc(512, 0x43));
    writeFileSync(join(tmpDir, "Film1.srt"), "1\n00:00:01,000 --> 00:00:02,000\nSecret line\n", "utf8");
    const imgRes = Bun.spawnSync(
      ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=200x300", "-frames:v", "1", join(tmpDir, "poster.png")],
      { stdout: "ignore", stderr: "ignore" },
    );
    expect(imgRes.exitCode).toBe(0);

    authHash = `b64:${Buffer.from(
      Bun.password.hashSync("SuperSecret!2026", {
        algorithm: "argon2id",
        memoryCost: 16384,
        timeCost: 2,
      }),
      "utf8",
    ).toString("base64")}`;

    disabledDb = seedDb(tmpDir).db;
    disabledServer = createServer({
      db: disabledDb,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      auth: { enabled: false },
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "img1"),
      logoCacheDir: join(tmpDir, "logo1"),
      subCacheDir: join(tmpDir, "sub1"),
    });

    misconfiguredDb = seedDb(tmpDir).db;
    misconfiguredServer = createServer({
      db: misconfiguredDb,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      auth: { enabled: true },
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "img2"),
      logoCacheDir: join(tmpDir, "logo2"),
      subCacheDir: join(tmpDir, "sub2"),
    });

    const seeded = seedDb(tmpDir);
    authDb = seeded.db;
    movieId = seeded.id1;
    otherMovieId = seeded.id2;
    subId = seeded.subId;
    authServer = createServer({
      db: authDb,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      auth: {
        enabled: true,
        username: "owner",
        passwordHash: authHash,
        trustProxy: true,
      },
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "img3"),
      logoCacheDir: join(tmpDir, "logo3"),
      subCacheDir: join(tmpDir, "sub3"),
    });
    authBase = `http://127.0.0.1:${authServer.port}`;
  });

  afterAll(() => {
    disabledServer.stop(true);
    misconfiguredServer.stop(true);
    authServer.stop(true);
    disabledDb.close();
    misconfiguredDb.close();
    authDb.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test("disabled mode leaves API open for local LAN/desktop usage", async () => {
    const base = `http://127.0.0.1:${disabledServer.port}`;
    const status = (await fetch(`${base}/api/auth/status`).then((r) => r.json())) as any;
    expect(status.enabled).toBe(false);
    expect(status.authenticated).toBe(true);
    expect((await fetch(`${base}/api/home?profileId=1`)).status).toBe(200);
  });

  test("misconfigured fail-closed mode blocks API and returns 503 on login", async () => {
    const base = `http://127.0.0.1:${misconfiguredServer.port}`;
    const status = (await fetch(`${base}/api/auth/status`).then((r) => r.json())) as any;
    expect(status.enabled).toBe(true);
    expect(status.configured).toBe(false);
    expect(status.authenticated).toBe(false);

    expect((await fetch(`${base}/api/home?profileId=1`)).status).toBe(401);
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "pw" }),
    });
    expect(loginRes.status).toBe(503);
    expect(((await loginRes.json()) as any).code).toBe("AUTH_NOT_CONFIGURED");
  });

  test("protects all API routes, sets Secure HttpOnly cookie behind HTTPS proxy, and enforces private caching", async () => {
    expect((await fetch(`${authBase}/api/health`)).status).toBe(200);
    const unauthStatus = (await fetch(`${authBase}/api/auth/status`).then((r) => r.json())) as any;
    expect(unauthStatus).toEqual({
      enabled: true,
      configured: true,
      authenticated: false,
      username: null,
    });

    for (const protectedPath of [
      "/api/home?profileId=1",
      "/api/library?profileId=1",
      "/api/profiles",
      "/api/settings",
      `/api/stream/movie/${movieId}`,
      `/api/image/movie/${movieId}/poster?w=200`,
      "/api/system/info",
    ]) {
      expect((await fetch(`${authBase}${protectedPath}`)).status).toBe(401);
    }
    expect((await fetch(`${authBase}/api/media/movie/${movieId}`, { method: "DELETE" })).status).toBe(401);

    // Wrong credentials return 401
    const badRes = await fetch(`${authBase}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
      body: JSON.stringify({ username: "owner", password: "wrong" }),
    });
    expect(badRes.status).toBe(401);
    expect(((await badRes.json()) as any).code).toBe("INVALID_CREDENTIALS");

    // Unknown user also returns 401 (no enumeration)
    const badUserRes = await fetch(`${authBase}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.11" },
      body: JSON.stringify({ username: "nope", password: "wrong" }),
    });
    expect(badUserRes.status).toBe(401);

    // Valid login behind HTTPS reverse proxy
    const okRes = await fetch(`${authBase}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.20",
        "X-Forwarded-Proto": "https",
      },
      body: JSON.stringify({ username: "owner", password: "SuperSecret!2026" }),
    });
    expect(okRes.status).toBe(200);
    const setCookie = okRes.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("cinevault_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
    const cookieHeader = setCookie.split(";")[0]!;

    // Session unlocks API & sets private Cache-Control on images
    expect((await fetch(`${authBase}/api/home?profileId=1`, { headers: { Cookie: cookieHeader } })).status).toBe(200);
    const imgRes = await fetch(`${authBase}/api/image/movie/${movieId}/poster?w=200`, {
      headers: { Cookie: cookieHeader },
    });
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("Cache-Control")).toContain("private");

    // Scoped media token works ONLY for its exact movie, subtitle, and M3U playlist
    const tkRes = await fetch(`${authBase}/api/auth/media-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({ ownerKind: "movie", ownerId: movieId }),
    });
    expect(tkRes.status).toBe(200);
    const { token } = (await tkRes.json()) as { token: string };
    expect(token.length).toBeGreaterThan(20);

    const streamRes = await fetch(`${authBase}/api/stream/movie/${movieId}?token=${encodeURIComponent(token)}`, {
      headers: { Range: "bytes=0-63" },
    });
    expect(streamRes.status).toBe(206);

    const subRes = await fetch(`${authBase}/api/subtitles/${subId}.vtt?token=${encodeURIComponent(token)}`);
    expect(subRes.status).toBe(200);
    expect(subRes.headers.get("Cache-Control")).toContain("private");

    const m3uRes = await fetch(`${authBase}/api/playlist/movie/${movieId}.m3u?token=${encodeURIComponent(token)}`);
    expect(m3uRes.status).toBe(200);
    const m3uText = await m3uRes.text();
    expect(m3uText).toContain(`token=${encodeURIComponent(token)}`);

    // Scoped token MUST NOT unlock other movies or non-playback routes
    expect((await fetch(`${authBase}/api/stream/movie/${otherMovieId}?token=${encodeURIComponent(token)}`)).status).toBe(401);
    expect((await fetch(`${authBase}/api/home?profileId=1&token=${encodeURIComponent(token)}`)).status).toBe(401);
    expect((await fetch(`${authBase}/api/settings?token=${encodeURIComponent(token)}`)).status).toBe(401);
    expect(
      (await fetch(`${authBase}/api/media/movie/${movieId}?token=${encodeURIComponent(token)}`, { method: "DELETE" })).status,
    ).toBe(401);

    // Logout clears session cookie
    const logoutRes = await fetch(`${authBase}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  test("rate limits repeated failed login attempts from the same IP with 429 and Retry-After", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${authBase}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
        body: JSON.stringify({ username: "owner", password: "bad" }),
      });
      expect(r.status).toBe(401);
    }
    const blocked = await fetch(`${authBase}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify({ username: "owner", password: "SuperSecret!2026" }),
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(((await blocked.json()) as any).code).toBe("RATE_LIMITED");
  });
});
