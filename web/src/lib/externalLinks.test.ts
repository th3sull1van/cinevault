import { describe, expect, test } from "bun:test";
import { buildImdbUrl, buildTmdbUrl, formatVoteCount } from "./externalLinks";

describe("external IMDb & TMDB links helpers", () => {
  test("builds valid IMDb URLs and rejects invalid IDs", () => {
    expect(buildImdbUrl("tt1375666")).toBe("https://www.imdb.com/title/tt1375666/");
    expect(buildImdbUrl("  TT0289043 ")).toBe("https://www.imdb.com/title/tt0289043/");
    expect(buildImdbUrl("12345")).toBeNull();
    expect(buildImdbUrl("")).toBeNull();
    expect(buildImdbUrl(null)).toBeNull();
  });

  test("builds valid TMDB URLs for movies and TV shows", () => {
    expect(buildTmdbUrl("movie", "27205")).toBe("https://www.themoviedb.org/movie/27205");
    expect(buildTmdbUrl("show", "207784")).toBe("https://www.themoviedb.org/tv/207784");
    expect(buildTmdbUrl("movie", "tt1375666")).toBeNull();
    expect(buildTmdbUrl("show", null)).toBeNull();
  });

  test("formats vote counts compactly", () => {
    expect(formatVoteCount(2_612_345)).toBe("2.6M");
    expect(formatVoteCount(12_400_000)).toBe("12M");
    expect(formatVoteCount(163_332)).toBe("163K");
    expect(formatVoteCount(4_586)).toBe("4.6K");
    expect(formatVoteCount(850)).toBe("850");
    expect(formatVoteCount(0)).toBe("");
    expect(formatVoteCount(null)).toBe("");
  });
});
