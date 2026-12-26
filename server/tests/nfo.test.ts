import { describe, expect, test } from "bun:test";
import {
  buildEpisodeNfo,
  buildMovieNfo,
  buildSeasonNfo,
  buildTvShowNfo,
  parseEpisodeNfo,
  parseMovieNfo,
  parseSeasonNfo,
  parseTvShowNfo,
} from "../src/nfo";

const ACTOR_BLOCKS = [
  `<actor><name>Cillian Murphy</name><role>Jim</role></actor>`,
  ...Array.from(
    { length: 15 },
    (_, i) => `<actor><name>Ator Exemplo ${i + 2}</name><role>Personagem ${i + 2}</role></actor>`,
  ),
].join("\n  ");

const MOVIE_NFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<movie>
  <title>Extermínio</title>
  <originaltitle>28 Days Later</originaltitle>
  <year>2002</year>
  <rating>7.244</rating>
  <criticrating>87</criticrating>
  <mpaa>BR-16</mpaa>
  <runtime>114</runtime>
  <tagline>Os dias estão contados.</tagline>
  <premiered>2002-10-31</premiered>
  <plot>Um vírus misterioso e incurável se espalha pelo Reino Unido em poucos dias.</plot>
  <trailer>plugin://plugin.video.youtube/play/?video_id=mWEhfF27O0c</trailer>
  <uniqueid type="tmdb" default="true">170</uniqueid>
  <uniqueid type="imdb">tt0289043</uniqueid>
  <uniqueid type="tvdb">871</uniqueid>
  <collectionnumber>1565</collectionnumber>
  <genre>Ficção científica</genre>
  <genre>Suspense</genre>
  <genre>Terror</genre>
  <director>Danny Boyle</director>
  <studio />
  <studio>DNA Films</studio>
  ${ACTOR_BLOCKS}
</movie>`;

const TVSHOW_NFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<tvshow>
  <title>Delicious in Dungeon: Calabouços e Delícias</title>
  <originaltitle>ダンジョン飯</originaltitle>
  <year>2024</year>
  <mpaa>BR-16</mpaa>
  <trailer>plugin://plugin.video.youtube/play/?video_id=YIMjJVzGkwY</trailer>
  <uniqueid type="tmdb" default="true">207784</uniqueid>
  <uniqueid type="imdb">tt21621494</uniqueid>
  <uniqueid type="tvdb">423257</uniqueid>
  <genre>Animação</genre>
  <genre>Aventura</genre>
  <tag>d&amp;d</tag>
  <actor><name>Kentaro Kumagai</name><role>Laios (voz)</role></actor>
</tvshow>`;

const SEASON_NFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<season>
  <title>Temporada 1</title>
  <plot>Aventureiros exploram Masmorras cozinhando monstros pelo caminho.</plot>
  <seasonnumber>1</seasonnumber>
</season>`;

const EPISODE_NFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<episodedetails>
  <title>Episódio 1: Caldeirada/Torta</title>
  <plot>Depois de perder tudo, o grupo não desiste e decide cozinhar na masmorra.</plot>
  <rating>7.1</rating>
  <runtime>27</runtime>
  <aired>2024-01-04</aired>
</episodedetails>`;

describe("NFO parser (fixture files)", () => {
  test("parses movie.nfo (28 Days Later) accurately and under 10ms", () => {
    const t0 = performance.now();
    const movie = parseMovieNfo(MOVIE_NFO_XML);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(10);
    expect(movie.title).toBe("Extermínio");
    expect(movie.originalTitle).toBe("28 Days Later");
    expect(movie.year).toBe(2002);
    expect(movie.tmdbId).toBe("170");
    expect(movie.imdbId).toBe("tt0289043");
    expect(movie.tvdbId).toBe("871");
    expect(movie.collectionId).toBe("1565");
    expect(movie.mpaa).toBe("BR-16");
    expect(movie.rating).toBeCloseTo(7.244, 2);
    expect(movie.criticRating).toBe(87);
    expect(movie.runtimeMin).toBe(114);
    expect(movie.tagline).toBe("Os dias estão contados.");
    expect(movie.premiered).toBe("2002-10-31");
    expect(movie.trailerYoutubeId).toBe("mWEhfF27O0c");
    expect(movie.genres).toEqual(["Ficção científica", "Suspense", "Terror"]);
    expect(movie.directors).toContain("Danny Boyle");
    expect(movie.studios).toContain("DNA Films");
    expect(movie.studios).not.toContain("");
    expect(movie.cast.length).toBeGreaterThan(0);
    expect(movie.cast.length).toBeLessThanOrEqual(15);
    expect(movie.cast[0]?.name).toBe("Cillian Murphy");
    expect(movie.cast[0]?.role).toBe("Jim");
    expect(movie.plot).toContain("vírus");
  });

  test("parses tvshow.nfo (Delicious in Dungeon) with UTF-8 PT-BR and Japanese", () => {
    const t0 = performance.now();
    const show = parseTvShowNfo(TVSHOW_NFO_XML);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(10);
    expect(show.title).toBe("Delicious in Dungeon: Calabouços e Delícias");
    expect(show.originalTitle).toBe("ダンジョン飯");
    expect(show.year).toBe(2024);
    expect(show.tmdbId).toBe("207784");
    expect(show.imdbId).toBe("tt21621494");
    expect(show.tvdbId).toBe("423257");
    expect(show.mpaa).toBe("BR-16");
    expect(show.trailerYoutubeId).toBe("YIMjJVzGkwY");
    expect(show.genres).toContain("Animação");
    expect(show.tags).toContain("d&d");
    expect(show.cast[0]?.name).toBe("Kentaro Kumagai");
  });

  test("parses season.nfo and episode.nfo with UTF-8 accents", () => {
    const season = parseSeasonNfo(SEASON_NFO_XML);
    expect(season.title).toBe("Temporada 1");
    expect(season.plot).toContain("Masmorras");

    const ep = parseEpisodeNfo(EPISODE_NFO_XML);
    expect(ep.title).toBe("Episódio 1: Caldeirada/Torta");
    expect(ep.plot).toContain("não");
    expect(ep.rating).toBeCloseTo(7.1, 1);
    expect(ep.runtimeMin).toBe(27);
    expect(ep.airDate).toBe("2024-01-04");
  });
});

describe("NFO parser edge cases", () => {
  test("decodes XML entities and CDATA safely", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<movie>
  <title>Tom &amp; Jerry: &quot;Caça&quot; ao &#39;Queijo&#39; &lt;Especial&gt;</title>
  <plot><![CDATA[Sinopse com <tags> & caracteres especiais!]]></plot>
  <trailer>https://www.youtube.com/watch?v=dQw4w9WgXcQ</trailer>
  <uniqueid type="tmdb" default="true">999</uniqueid>
  <uniqueid type="imdb">tt1234567</uniqueid>
</movie>`;
    const m = parseMovieNfo(xml);
    expect(m.title).toBe(`Tom & Jerry: "Caça" ao 'Queijo' <Especial>`);
    expect(m.plot).toBe("Sinopse com <tags> & caracteres especiais!");
    expect(m.trailerYoutubeId).toBe("dQw4w9WgXcQ");
    expect(m.tmdbId).toBe("999");
    expect(m.imdbId).toBe("tt1234567");
  });

  test("parses and round-trips <localizedtitles> without shadowing primary <title>", () => {
    const xml = buildMovieNfo({
      title: "A Tristeza",
      originalTitle: "哭悲",
      localizedTitles: {
        en: "The Sadness",
        "pt-BR": "A Tristeza",
        ja: "ザ・サッドネス",
      },
      year: 2021,
      tmdbId: "776797",
    });
    expect(xml).toContain("<localizedtitles>");
    expect(xml).toContain(`<title lang="en">The Sadness</title>`);

    const parsed = parseMovieNfo(xml);
    expect(parsed.title).toBe("A Tristeza");
    expect(parsed.originalTitle).toBe("哭悲");
    expect(parsed.localizedTitles).toEqual({
      en: "The Sadness",
      "pt-BR": "A Tristeza",
      ja: "ザ・サッドネス",
    });

    const flatXml = `<movie><title>O Gato e o Dragão</title><originaltitle>猫と竜</originaltitle><title_en>The Cat and the Dragon</title_en></movie>`;
    const flatParsed = parseMovieNfo(flatXml);
    expect(flatParsed.title).toBe("O Gato e o Dragão");
    expect(flatParsed.localizedTitles).toEqual({ en: "The Cat and the Dragon" });
  });

  test("parses optional IMDb ratings block when present", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<movie>
  <title>Inception</title>
  <ratings>
    <rating name="themoviedb" max="10"><value>8.4</value><votes>35000</votes></rating>
    <rating name="imdb" max="10" default="true"><value>8.8</value><votes>2600000</votes></rating>
  </ratings>
</movie>`;
    const m = parseMovieNfo(xml);
    expect(m.imdbRating).toBeCloseTo(8.8, 1);
    expect(m.imdbVotes).toBe(2600000);
  });

  test("handles malformed or empty XML without throwing", () => {
    expect(() => parseMovieNfo("")).not.toThrow();
    expect(() => parseMovieNfo("<movie><title>Quebrado")).not.toThrow();
    const broken = parseMovieNfo("<movie><title>Quebrado");
    expect(broken.title).toBeNull();
    expect(broken.genres).toEqual([]);
    expect(broken.cast).toEqual([]);
  });
});

describe("NFO builders (round-trip)", () => {
  test("movie NFO round-trips cleanly", () => {
    const xml = buildMovieNfo({
      title: "Ação & Aventura",
      originalTitle: "Action & Adventure",
      year: 2025,
      tagline: "Um teste épico",
      plot: 'Sinopse com "aspas" e <detalhes>',
      rating: 8.4,
      criticRating: 91,
      mpaa: "BR-14",
      runtimeMin: 125,
      premiered: "2025-05-10",
      genres: ["Ação", "Aventura"],
      tags: ["hero", "space"],
      directors: ["Diretor Teste"],
      studios: ["Studio X"],
      cast: [{ name: "Ator Um", role: "Protagonista" }],
      tmdbId: "12345",
      imdbId: "tt9999999",
      tvdbId: null,
      collectionId: "77",
      trailerYoutubeId: "abc123DEF45",
      dateAdded: "2026-12-25 12:00:00",
    });

    const parsed = parseMovieNfo(xml);
    expect(parsed.title).toBe("Ação & Aventura");
    expect(parsed.plot).toBe('Sinopse com "aspas" e <detalhes>');
    expect(parsed.year).toBe(2025);
    expect(parsed.mpaa).toBe("BR-14");
    expect(parsed.rating).toBeCloseTo(8.4, 1);
    expect(parsed.criticRating).toBe(91);
    expect(parsed.genres).toEqual(["Ação", "Aventura"]);
    expect(parsed.cast[0]).toEqual({ name: "Ator Um", role: "Protagonista" });
    expect(parsed.tmdbId).toBe("12345");
    expect(parsed.trailerYoutubeId).toBe("abc123DEF45");
  });

  test("tvshow, season and episode NFO round-trip cleanly", () => {
    const showXml = buildTvShowNfo({
      title: "Série Teste",
      originalTitle: "Test Show",
      year: 2024,
      tagline: "Tag",
      plot: "Plot da série",
      rating: 8.9,
      mpaa: "BR-12",
      runtimeMin: 45,
      premiered: "2024-01-15",
      genres: ["Drama"],
      tags: ["mystery"],
      studios: ["HBO"],
      cast: [{ name: "Atriz", role: "Lead" }],
      tmdbId: "555",
      imdbId: "tt5555555",
      tvdbId: "888",
      trailerYoutubeId: "xyz987UVW12",
    });
    const show = parseTvShowNfo(showXml);
    expect(show.title).toBe("Série Teste");
    expect(show.tmdbId).toBe("555");
    expect(show.imdbId).toBe("tt5555555");

    const season = parseSeasonNfo(
      buildSeasonNfo({ seasonNumber: 2, title: "Temporada 2", plot: "Nova temporada", year: 2025 }),
    );
    expect(season.title).toBe("Temporada 2");
    expect(season.plot).toBe("Nova temporada");

    const ep = parseEpisodeNfo(
      buildEpisodeNfo({
        title: "O Início",
        seasonNumber: 2,
        episodeNumber: 1,
        plot: "Episódio de estreia",
        rating: 9.1,
        runtimeMin: 50,
        airDate: "2025-02-01",
      }),
    );
    expect(ep.title).toBe("O Início");
    expect(ep.rating).toBeCloseTo(9.1, 1);
    expect(ep.runtimeMin).toBe(50);
    expect(ep.airDate).toBe("2025-02-01");
  });
});
