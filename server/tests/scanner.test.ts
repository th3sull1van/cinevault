import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type CineVaultDb } from "../src/db";
import { buildEpisodeNfo, buildMovieNfo, buildSeasonNfo, buildTvShowNfo } from "../src/nfo";
import { createScanner, parseEpisodeFromFilename, parseTitleYearFromFolder } from "../src/scanner";

describe("scanner filename parsing helpers", () => {
  test("parses title and year from folder names", () => {
    expect(parseTitleYearFromFolder("28 Days Later (2002)")).toEqual({
      title: "28 Days Later",
      year: 2002,
    });
    expect(parseTitleYearFromFolder("No Year")).toEqual({
      title: "No Year",
      year: null,
    });
  });

  test("parses season and episode numbers", () => {
    expect(parseEpisodeFromFilename("Show (2024) - S01E05 - Title.mkv")).toEqual({
      seasonNumber: 1,
      episodeNumber: 5,
      episodeTitle: "Title",
    });
    expect(parseEpisodeFromFilename("Show 2x12 Pilot.mp4")).toEqual({
      seasonNumber: 2,
      episodeNumber: 12,
      episodeTitle: "Pilot",
    });
  });
});

describe("incremental library scanner", () => {
  let root = "";
  let db: CineVaultDb;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cinevault-scan-"));
    mkdirSync(join(root, "Movies"), { recursive: true });
    mkdirSync(join(root, "Shows"), { recursive: true });
    db = createDb(":memory:");
    db.updateSettings({ moviesPath: join(root, "Movies"), showsPath: join(root, "Shows") });
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  test("indexes movies (with/without NFO), shows, seasons, episodes, artwork and subtitles", async () => {
    // Movie 1 with complete NFO + art + subtitles
    const m1 = join(root, "Movies", "Blade Runner (1982)");
    mkdirSync(m1, { recursive: true });
    writeFileSync(join(m1, "Blade Runner (1982).mkv"), "fake");
    writeFileSync(join(m1, "folder.jpg"), "img");
    writeFileSync(join(m1, "backdrop.jpg"), "img");
    writeFileSync(join(m1, "landscape.jpg"), "img");
    writeFileSync(join(m1, "logo.png"), "img");
    writeFileSync(join(m1, "Blade Runner (1982).eng.srt"), "1\n00:00:01,000 --> 00:00:02,000\nHi\n");
    writeFileSync(
      join(m1, "movie.nfo"),
      buildMovieNfo({ title: "Blade Runner", year: 1982, plot: "Replicants.", tmdbId: "78" }),
    );

    // Movie 2 without NFO (metadataComplete must be false)
    const m2 = join(root, "Movies", "New Movie (2026)");
    mkdirSync(m2, { recursive: true });
    writeFileSync(join(m2, "New Movie (2026).mp4"), "fake");

    // Show with Season 01 + 2 episodes
    const showDir = join(root, "Shows", "Cool Show (2024)");
    const s1Dir = join(showDir, "Season 01");
    mkdirSync(s1Dir, { recursive: true });
    writeFileSync(join(showDir, "folder.jpg"), "img");
    writeFileSync(join(showDir, "backdrop.jpg"), "img");
    writeFileSync(join(showDir, "season01-poster.jpg"), "img");
    writeFileSync(
      join(showDir, "tvshow.nfo"),
      buildTvShowNfo({ title: "Cool Show", year: 2024, plot: "A great show.", tmdbId: "123" }),
    );
    writeFileSync(join(s1Dir, "season.nfo"), buildSeasonNfo({ seasonNumber: 1, title: "Season One" }));
    writeFileSync(join(s1Dir, "Cool Show - S01E01 - Pilot.mkv"), "fake");
    writeFileSync(join(s1Dir, "Cool Show - S01E01 - Pilot-thumb.jpg"), "img");
    writeFileSync(join(s1Dir, "Cool Show - S01E01 - Pilot.eng.ass"), "[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Test\n");
    writeFileSync(
      join(s1Dir, "Cool Show - S01E01 - Pilot.nfo"),
      buildEpisodeNfo({ title: "Pilot", seasonNumber: 1, episodeNumber: 1, plot: "The beginning." }),
    );
    writeFileSync(join(s1Dir, "Cool Show - S01E02 - Second.mkv"), "fake");

    const scanner = createScanner(db);
    await scanner.runScan();

    const status = scanner.getStatus();
    expect(status.running).toBe(false);
    expect(status.phase).toBe("done");
    expect(status.moviesCount).toBe(2);
    expect(status.showsCount).toBe(1);
    expect(status.episodesCount).toBe(2);

    const movies = db.queryLibrary({ kind: "movie" });
    const br = movies.find((m) => m.title === "Blade Runner")!;
    expect(br.metadataComplete).toBe(true);
    expect(br.hasPoster && br.hasBackdrop && br.hasLandscape && br.hasLogo).toBe(true);
    expect(db.getSubtitles("movie", br.id).length).toBe(1);

    const nm = movies.find((m) => m.title === "New Movie")!;
    expect(nm.year).toBe(2026);
    expect(nm.metadataComplete).toBe(false);

    const show = db.queryLibrary({ kind: "show" })[0]!;
    const detail = db.getMediaDetail("show", show.id, 1)!;
    expect(detail.seasons.length).toBe(1);
    expect(detail.seasons[0]?.title).toBe("Season One");
    expect(detail.seasons[0]?.hasPoster).toBe(true);
    expect(detail.seasons[0]?.episodes.length).toBe(2);
    expect(detail.seasons[0]?.episodes[0]?.title).toBe("Pilot");
    expect(detail.seasons[0]?.episodes[0]?.hasThumb).toBe(true);
    expect(detail.seasons[0]?.episodes[0]?.subtitles?.length).toBe(1);

    // Second incremental scan skips unchanged folders without duplicating
    await scanner.runScan();
    expect(db.getCounts()).toEqual({
      moviesCount: 2,
      showsCount: 1,
      episodesCount: 2,
      missingMetadataCount: 1,
    });

    // Delete New Movie folder and rescan -> removed cleanly
    rmSync(m2, { recursive: true, force: true });
    await scanner.runScan();
    expect(db.getCounts().moviesCount).toBe(1);
  });

  test("indexes BCP 47 localized logos without requiring a plain logo.png", async () => {
    const m = join(root, "Movies", "Spirited Away (2001)");
    mkdirSync(m, { recursive: true });
    writeFileSync(join(m, "Spirited Away (2001).mkv"), "fake");
    writeFileSync(join(m, "folder.jpg"), "img");
    writeFileSync(join(m, "backdrop.jpg"), "img");
    writeFileSync(join(m, "logo.pt-BR.png"), "pt");
    writeFileSync(join(m, "logo.en.png"), "en");
    writeFileSync(join(m, "logo.ja.svg"), "<svg/>");

    const scanner = createScanner(db);
    await scanner.runScan();

    const item = db.queryLibrary({ kind: "movie" })[0]!;
    expect(item.hasLogo).toBe(true);
    expect(item.availableLogoLangs).toEqual(["en", "ja", "pt-BR"]);
  });
});
