import { describe, expect, test } from "bun:test";
import { createDb, DEFAULT_SUBTITLE_PREFS } from "../src/db";

describe("SQLite WAL database & settings", () => {
  test("initializes schema, default settings and Main profile", () => {
    const db = createDb(":memory:");
    const settings = db.getSettings();
    expect(typeof settings.moviesPath).toBe("string");
    expect(typeof settings.showsPath).toBe("string");
    expect(settings.tmdbLanguage).toBe("en-US");
    expect(settings.writeLocalMetadata).toBe(true);
    expect(settings.scanIntervalMin).toBe(30);
    expect(settings.port).toBe(8096);

    const profiles = db.listProfiles();
    expect(profiles.length).toBe(1);
    expect(profiles[0]?.name).toBe("Main");
    expect(profiles[0]?.defaultPlayer).toBe("web");
    expect(profiles[0]?.subtitlePrefs).toEqual(DEFAULT_SUBTITLE_PREFS);
    db.close();
  });

  test("updates settings persistently", () => {
    const db = createDb(":memory:");
    db.updateSettings({ tmdbApiKey: "abc123", writeLocalMetadata: false, scanIntervalMin: 15 });
    const s = db.getSettings();
    expect(s.tmdbApiKey).toBe("abc123");
    expect(s.writeLocalMetadata).toBe(false);
    expect(s.scanIntervalMin).toBe(15);
    db.close();
  });
});

describe("Profiles CRUD", () => {
  test("creates, updates, deletes profiles and protects the last one", () => {
    const db = createDb(":memory:");
    const initial = db.listProfiles()[0]!;
    expect(() => db.deleteProfile(initial.id)).toThrow();

    const p2 = db.createProfile({
      name: "Cinema",
      avatarBg: "#E50914",
      avatarIcon: "popcorn",
      defaultPlayer: "native",
    });
    expect(p2.name).toBe("Cinema");
    expect(p2.defaultPlayer).toBe("native");

    const updated = db.updateProfile(p2.id, {
      name: "Living Room TV",
      subtitlePrefs: { language: "pt-BR", size: "lg", style: "yellow", syncOffset: 0.5 },
    });
    expect(updated?.name).toBe("Living Room TV");
    expect(updated?.subtitlePrefs.size).toBe("lg");
    expect(updated?.subtitlePrefs.syncOffset).toBe(0.5);

    db.deleteProfile(p2.id);
    expect(db.listProfiles().length).toBe(1);
    db.close();
  });
});

describe("Catalog, Watch Progress, Watchlist & Search", () => {
  test("upserts movies, shows, seasons, episodes and subtitles", () => {
    const db = createDb(":memory:");
    const movieId = db.upsertMedia({
      kind: "movie",
      title: "Extermínio",
      originalTitle: "28 Days Later",
      year: 2002,
      plot: "Um vírus mortal toma conta de Londres.",
      rating: 7.3,
      mpaa: "BR-16",
      runtimeMin: 114,
      genres: ["Terror", "Ficção científica"],
      cast: [{ name: "Cillian Murphy", role: "Jim" }],
      directors: ["Danny Boyle"],
      folderPath: "C:/Movies/28 Days Later (2002)",
      videoPath: "C:/Movies/28 Days Later (2002)/movie.mkv",
      posterPath: "C:/Movies/28 Days Later (2002)/folder.jpg",
      backdropPath: "C:/Movies/28 Days Later (2002)/backdrop.jpg",
      landscapePath: "C:/Movies/28 Days Later (2002)/landscape.jpg",
      logoPath: "C:/Movies/28 Days Later (2002)/logo.png",
      metadataComplete: true,
    });
    db.replaceExternalSubtitles("movie", movieId, [
      { filePath: "C:/Movies/28 Days Later (2002)/movie.pob.srt", language: "pt-BR", label: "Português (BR)", format: "srt", isDefault: true },
    ]);

    const showId = db.upsertMedia({
      kind: "show",
      title: "Delicious in Dungeon",
      originalTitle: "ダンジョン飯",
      year: 2024,
      genres: ["Animação", "Aventura"],
      folderPath: "C:/Shows/Dungeon (2024)",
      metadataComplete: true,
    });
    const seasonId = db.upsertSeason({
      showId,
      seasonNumber: 1,
      title: "Temporada 1",
      folderPath: "C:/Shows/Dungeon (2024)/Season 01",
    });
    const ep1Id = db.upsertEpisode({
      showId,
      seasonId,
      seasonNumber: 1,
      episodeNumber: 1,
      title: "Caldeirada",
      videoPath: "C:/Shows/Dungeon (2024)/Season 01/S01E01.mkv",
      metadataComplete: true,
    });
    const ep2Id = db.upsertEpisode({
      showId,
      seasonId,
      seasonNumber: 1,
      episodeNumber: 2,
      title: "Omelete",
      videoPath: "C:/Shows/Dungeon (2024)/Season 01/S01E02.mkv",
      metadataComplete: true,
    });

    const movieDetail = db.getMediaDetail("movie", movieId, 1);
    expect(movieDetail?.subtitles.length).toBe(1);
    expect(movieDetail?.subtitles[0]?.language).toBe("pt-BR");

    // Watch progress: < 92% stays in Continue Watching
    db.saveProgress(1, "movie", movieId, 600, 3600);
    let home = db.getHomeData(1);
    expect(home.continueWatching.length).toBe(1);
    expect(home.continueWatching[0]?.mediaId).toBe(movieId);

    // >= 92% auto-completes and disappears from Continue Watching
    db.saveProgress(1, "movie", movieId, 3400, 3600);
    home = db.getHomeData(1);
    expect(home.continueWatching.length).toBe(0);

    // Episode 1 marked watched -> nextEpisode should be Episode 2
    db.markWatched(1, "episode", ep1Id, true);
    const showDetail = db.getMediaDetail("show", showId, 1);
    expect(showDetail?.nextEpisode?.episodeId).toBe(ep2Id);

    // Watchlist isolated per profile
    const p2 = db.createProfile({ name: "Guest", avatarBg: "#2563EB", avatarIcon: "star" });
    expect(db.toggleWatchlist(1, movieId)).toBe(true);
    expect(db.getHomeData(1).watchlist.length).toBe(1);
    expect(db.getHomeData(p2.id).watchlist.length).toBe(0);
    expect(db.toggleWatchlist(1, movieId)).toBe(false);
    expect(db.getHomeData(1).watchlist.length).toBe(0);

    // Cascade delete removes seasons/episodes
    db.deleteMediaById(showId);
    expect(db.getMediaDetail("show", showId, 1)).toBeNull();
    db.close();
  });

  test("searches 150 items by title, originalTitle, genre, actor and director under 20ms", () => {
    const db = createDb(":memory:");
    for (let i = 0; i < 150; i++) {
      db.upsertMedia({
        kind: i % 5 === 0 ? "show" : "movie",
        title: i === 77 ? "Cidade de Deus" : `Sample Film ${i}`,
        originalTitle: i === 77 ? "City of God" : `Sample Movie ${i}`,
        year: 2000 + (i % 25),
        genres: i === 77 ? ["Crime", "Drama"] : ["Ação"],
        cast: i === 77 ? [{ name: "Alexandre Rodrigues", role: "Buscapé" }] : [],
        directors: i === 77 ? ["Fernando Meirelles"] : [],
        folderPath: `C:/Media/Item_${i}`,
        metadataComplete: true,
      });
    }

    const t0 = performance.now();
    expect(db.queryLibrary({ q: "Cidade" }).length).toBe(1);
    expect(db.queryLibrary({ q: "City of God" }).length).toBe(1);
    expect(db.queryLibrary({ q: "Meirelles" }).length).toBe(1);
    expect(db.queryLibrary({ q: "Alexandre" }).length).toBe(1);
    expect(db.queryLibrary({ q: "Crime" }).length).toBe(1);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(20);
    db.close();
  });

  test("deduplicates genres case-insensitively in getHomeData", () => {
    const db = createDb(":memory:");
    db.upsertMedia({
      kind: "movie",
      title: "Filme A",
      genres: ["Ficção científica"],
      folderPath: "C:/Media/A",
      metadataComplete: true,
    });
    db.upsertMedia({
      kind: "movie",
      title: "Filme B",
      genres: ["Ficção Científica"],
      folderPath: "C:/Media/B",
      metadataComplete: true,
    });
    const home = db.getHomeData(1);
    expect(home.genres.length).toBe(1);
    db.close();
  });

  test("persists per-cover posterLogoPosition across queries and rescans", () => {
    const db = createDb(":memory:");
    const folderPath = "C:/Movies/TopLogoFilm (2025)";
    const movieId = db.upsertMedia({
      kind: "movie",
      title: "Top Logo Film",
      folderPath,
      logoPath: `${folderPath}/logo.png`,
      posterPath: `${folderPath}/folder.jpg`,
      metadataComplete: true,
    });

    expect(db.getMediaDetail("movie", movieId, 1)?.posterLogoPosition).toBe("bottom");
    expect(db.updatePosterLogoPosition("movie", movieId, "top")).toBe(true);
    expect(db.updatePosterLogoPosition("show", movieId, "top")).toBe(false);
    expect(db.getMediaDetail("movie", movieId, 1)?.posterLogoPosition).toBe("top");
    expect(db.queryLibrary({ kind: "movie" })[0]?.posterLogoPosition).toBe("top");
    expect(db.getHomeData(1).rows[0]?.items[0]?.posterLogoPosition).toBe("top");

    // Re-upserting the same folder on scan/TMDB refresh must preserve the user's choice
    db.upsertMedia({
      kind: "movie",
      title: "Top Logo Film (Updated)",
      folderPath,
      logoPath: `${folderPath}/logo.png`,
      posterPath: `${folderPath}/folder.jpg`,
      metadataComplete: true,
    });
    expect(db.getMediaDetail("movie", movieId, 1)?.posterLogoPosition).toBe("top");
    expect(db.updatePosterLogoPosition("movie", movieId, "center")).toBe(true);
    expect(db.getMediaDetail("movie", movieId, 1)?.posterLogoPosition).toBe("center");
    expect(db.queryLibrary({ kind: "movie" })[0]?.posterLogoPosition).toBe("center");
    expect(db.getHomeData(1).rows[0]?.items[0]?.posterLogoPosition).toBe("center");

    // Re-upserting the same folder on scan/TMDB refresh must preserve the user's choice
    db.upsertMedia({
      kind: "movie",
      title: "Top Logo Film (Updated)",
      folderPath,
      logoPath: `${folderPath}/logo.png`,
      posterPath: `${folderPath}/folder.jpg`,
      metadataComplete: true,
    });
    expect(db.getMediaDetail("movie", movieId, 1)?.posterLogoPosition).toBe("center");
    db.close();
  });

  test("persists, merges, and searches localizedTitles across rescans", () => {
    const db = createDb(":memory:");
    const folderPath = "C:/Movies/The Sadness (2021)";
    const movieId = db.upsertMedia({
      kind: "movie",
      title: "A Tristeza",
      originalTitle: "哭悲",
      localizedTitles: { "pt-BR": "A Tristeza", en: "The Sadness" },
      folderPath,
      metadataComplete: true,
    });

    expect(db.queryLibrary({ q: "The Sadness" }).length).toBe(1);
    expect(db.queryLibrary({ q: "哭悲" }).length).toBe(1);
    expect(db.queryLibrary({ q: "Tristeza" }).length).toBe(1);

    db.updateLocalizedTitles("movie", movieId, {
      localizedTitles: { "pt-BR": "A Tristeza", en: "The Sadness", ja: "ザ・サッドネス" },
    });

    // Rescan with only pt-BR preserves existing en and ja titles
    db.upsertMedia({
      kind: "movie",
      title: "A Tristeza",
      originalTitle: "哭悲",
      localizedTitles: { "pt-BR": "A Tristeza" },
      folderPath,
      metadataComplete: true,
    });

    const detail = db.getMediaDetail("movie", movieId, 1);
    expect(detail?.localizedTitles).toEqual({
      "pt-BR": "A Tristeza",
      en: "The Sadness",
      ja: "ザ・サッドネス",
    });
    expect(db.queryLibrary({ q: "ザ・サッドネス" }).length).toBe(1);
    db.close();
  });

  test("orders regular seasons before Specials (season 0) and defaults nextEpisode to S1:E1", () => {
    const db = createDb(":memory:");
    const showId = db.upsertMedia({
      kind: "show",
      title: "Violet Evergarden",
      folderPath: "C:/Shows/Violet Evergarden (2018)",
      metadataComplete: true,
    });

    const specialsId = db.upsertSeason({
      showId,
      seasonNumber: 0,
      title: "Specials",
      folderPath: "C:/Shows/Violet Evergarden (2018)/Specials",
    });
    const season1Id = db.upsertSeason({
      showId,
      seasonNumber: 1,
      title: "Season 1",
      folderPath: "C:/Shows/Violet Evergarden (2018)/Season 01",
    });
    const season2Id = db.upsertSeason({
      showId,
      seasonNumber: 2,
      title: "Season 2",
      folderPath: "C:/Shows/Violet Evergarden (2018)/Season 02",
    });

    db.upsertEpisode({
      showId,
      seasonId: specialsId,
      seasonNumber: 0,
      episodeNumber: 1,
      title: "Special OVA",
      videoPath: "C:/Shows/Violet Evergarden (2018)/Specials/S00E01.mkv",
      metadataComplete: true,
    });
    const s1e1Id = db.upsertEpisode({
      showId,
      seasonId: season1Id,
      seasonNumber: 1,
      episodeNumber: 1,
      title: "I Love You and Auto Memory Dolls",
      videoPath: "C:/Shows/Violet Evergarden (2018)/Season 01/S01E01.mkv",
      metadataComplete: true,
    });
    db.upsertEpisode({
      showId,
      seasonId: season2Id,
      seasonNumber: 2,
      episodeNumber: 1,
      title: "Season 2 Opener",
      videoPath: "C:/Shows/Violet Evergarden (2018)/Season 02/S02E01.mkv",
      metadataComplete: true,
    });

    const detail = db.getMediaDetail("show", showId, 1);
    expect(detail?.seasons.map((s) => s.seasonNumber)).toEqual([1, 2, 0]);
    expect(detail?.nextEpisode?.seasonNumber).toBe(1);
    expect(detail?.nextEpisode?.episodeNumber).toBe(1);
    expect(detail?.nextEpisode?.episodeId).toBe(s1e1Id);
    db.close();
  });
});
