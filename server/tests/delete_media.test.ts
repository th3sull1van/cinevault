import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { createDb, type CineVaultDb } from "../src/db";
import { localizedLogoCachePath } from "../src/images";
import { createServer } from "../src/index";
import { assertSafeMediaFolderPath } from "../src/mediaDelete";

describe("assertSafeMediaFolderPath", () => {
  let rootDir: string;
  let moviesDir: string;
  let outsideDir: string;
  let movieFolder: string;

  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), "cinevault-del-guard-"));
    moviesDir = join(rootDir, "Movies");
    outsideDir = join(rootDir, "Outside");
    movieFolder = join(moviesDir, "Safe Movie (2024)");
    mkdirSync(movieFolder, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
  });

  afterAll(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  test("allows strict descendants inside configured library root", () => {
    const resolved = assertSafeMediaFolderPath(movieFolder, [moviesDir]);
    expect(resolved.toLowerCase()).toBe(movieFolder.toLowerCase());
  });

  test("rejects empty path, filesystem root, library root, traversal, and outside siblings", () => {
    expect(() => assertSafeMediaFolderPath("", [moviesDir])).toThrow();
    expect(() => assertSafeMediaFolderPath(parse(moviesDir).root, [moviesDir])).toThrow();
    expect(() => assertSafeMediaFolderPath(moviesDir, [moviesDir])).toThrow();
    expect(() => assertSafeMediaFolderPath(join(moviesDir, "..", "Outside"), [moviesDir])).toThrow();
    expect(() => assertSafeMediaFolderPath(outsideDir, [moviesDir])).toThrow();
    expect(() => assertSafeMediaFolderPath(movieFolder, [])).toThrow();
  });

  test("rejects symlink or junction pointing outside the configured library root", () => {
    const linkPath = join(moviesDir, "EscapeLink");
    try {
      symlinkSync(outsideDir, linkPath, "junction");
    } catch {
      return; // skip if environment disallows creating junctions/symlinks
    }
    expect(() => assertSafeMediaFolderPath(linkPath, [moviesDir])).toThrow();
  });
});

describe("DELETE /api/media/:kind/:id", () => {
  let tmpDir: string;
  let moviesDir: string;
  let showsDir: string;
  let outsideDir: string;
  let logoCacheDir: string;
  let db: CineVaultDb;
  let server: ReturnType<typeof createServer>;
  let baseUrl = "";

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "cinevault-del-api-"));
    moviesDir = join(tmpDir, "Movies");
    showsDir = join(tmpDir, "Shows");
    outsideDir = join(tmpDir, "Outside");
    logoCacheDir = join(tmpDir, "logocache");
    mkdirSync(moviesDir, { recursive: true });
    mkdirSync(showsDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    mkdirSync(logoCacheDir, { recursive: true });

    db = createDb(":memory:");
    db.updateSettings({ moviesPath: moviesDir, showsPath: showsDir });

    server = createServer({
      db,
      port: 0,
      hostname: "127.0.0.1",
      autoScan: false,
      webDistDir: tmpDir,
      imageCacheDir: join(tmpDir, "imgcache"),
      logoCacheDir,
      subCacheDir: join(tmpDir, "subcache"),
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(() => {
    server.stop(true);
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test("deletes a movie folder, cached logos, subtitles, progress, watchlist, and DB record", async () => {
    const folder = join(moviesDir, "Delete Me (2025)");
    mkdirSync(folder, { recursive: true });
    const video = join(folder, "DeleteMe.mp4");
    const sub = join(folder, "DeleteMe.srt");
    writeFileSync(video, "video-bytes", "utf8");
    writeFileSync(sub, "1\n00:00:01,000 --> 00:00:02,000\nhi\n", "utf8");

    const id = db.upsertMedia({
      kind: "movie",
      title: "Delete Me",
      year: 2025,
      folderPath: folder,
      videoPath: video,
      metadataComplete: true,
    });
    db.replaceExternalSubtitles("movie", id, [
      { filePath: sub, language: "en", label: "English", format: "srt", isDefault: true },
    ]);
    db.saveProgress(1, "movie", id, 60, 600);
    db.toggleWatchlist(1, id);

    const logoPt = localizedLogoCachePath(logoCacheDir, "movie", id, "pt-BR");
    const logoEn = localizedLogoCachePath(logoCacheDir, "movie", id, "en");
    writeFileSync(logoPt, "png", "utf8");
    writeFileSync(logoEn, "png", "utf8");

    const res = await fetch(`${baseUrl}/api/media/movie/${id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; id: number; kind: string; deletedFiles: boolean };
    expect(body).toEqual({ ok: true, id, kind: "movie", deletedFiles: true });

    expect(existsSync(folder)).toBe(false);
    expect(existsSync(moviesDir)).toBe(true);
    expect(existsSync(logoPt)).toBe(false);
    expect(existsSync(logoEn)).toBe(false);
    expect(db.getSubtitles("movie", id).length).toBe(0);

    const getRes = await fetch(`${baseUrl}/api/media/movie/${id}?profileId=1`);
    expect(getRes.status).toBe(404);
  });

  test("deletes a show folder recursively including season subfolders and episode records", async () => {
    const showFolder = join(showsDir, "Delete Show (2024)");
    const seasonFolder = join(showFolder, "Season 01");
    mkdirSync(seasonFolder, { recursive: true });
    const epFile = join(seasonFolder, "DeleteShow.S01E01.mkv");
    writeFileSync(epFile, "ep-bytes", "utf8");

    const showId = db.upsertMedia({
      kind: "show",
      title: "Delete Show",
      year: 2024,
      folderPath: showFolder,
      metadataComplete: true,
    });
    const seasonId = db.upsertSeason({
      showId,
      seasonNumber: 1,
      title: "Season 1",
      folderPath: seasonFolder,
    });
    const epId = db.upsertEpisode({
      showId,
      seasonId,
      seasonNumber: 1,
      episodeNumber: 1,
      title: "Pilot",
      videoPath: epFile,
    });
    db.saveProgress(1, "episode", epId, 120, 1200);

    const res = await fetch(`${baseUrl}/api/media/show/${showId}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; deletedFiles: boolean };
    expect(body.ok).toBe(true);
    expect(body.deletedFiles).toBe(true);
    expect(existsSync(showFolder)).toBe(false);
    expect(existsSync(showsDir)).toBe(true);
    expect(db.getMediaDetail("show", showId, 1)).toBeNull();
    expect(db.getEpisodePaths(epId)).toBeNull();
  });

  test("cleans DB record cleanly when folder was already deleted manually", async () => {
    const missingFolder = join(moviesDir, "Already Gone (2020)");
    const id = db.upsertMedia({
      kind: "movie",
      title: "Already Gone",
      year: 2020,
      folderPath: missingFolder,
      videoPath: join(missingFolder, "Gone.mp4"),
      metadataComplete: false,
    });

    const res = await fetch(`${baseUrl}/api/media/movie/${id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; deletedFiles: boolean };
    expect(body.ok).toBe(true);
    expect(body.deletedFiles).toBe(false);
    expect(db.getMediaDetail("movie", id, 1)).toBeNull();
  });

  test("refuses to delete a folder outside the configured library directory", async () => {
    const rogueFolder = join(outsideDir, "Rogue Film");
    mkdirSync(rogueFolder, { recursive: true });
    const rogueFile = join(rogueFolder, "Rogue.mp4");
    writeFileSync(rogueFile, "keep-me", "utf8");

    const id = db.upsertMedia({
      kind: "movie",
      title: "Rogue Film",
      year: 2022,
      folderPath: rogueFolder,
      videoPath: rogueFile,
      metadataComplete: false,
    });

    const res = await fetch(`${baseUrl}/api/media/movie/${id}`, { method: "DELETE" });
    expect(res.status).toBe(400);
    expect(existsSync(rogueFile)).toBe(true);
    expect(db.getMediaDetail("movie", id, 1)).not.toBeNull();
  });

  test("returns 404 when media ID does not exist", async () => {
    const res = await fetch(`${baseUrl}/api/media/movie/999999`, { method: "DELETE" });
    expect(res.status).toBe(404);
  });
});
