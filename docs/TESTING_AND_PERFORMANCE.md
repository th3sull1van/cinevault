# TDD & Performance Budgets — CineVault

## Mandatory TDD Workflow

1. **RED:** Write or update the `*.test.ts` file describing expected behavior **and** performance bounds where applicable. Run `bun test <file>` to confirm failure.
2. **GREEN:** Implement the minimal, clean code needed to pass.
3. **REFACTOR:** Simplify, reduce allocations, and update documentation while keeping `bun run test` and typechecks green.

## Performance Budgets

| Metric | Target | How to Verify |
| :--- | :--- | :--- |
| Server runtime dependencies | `0` packages | `server/package.json` (`"dependencies": {}`) |
| NFO XML parse | `< 10 ms` | `server/tests/nfo.test.ts` |
| `.ass` (~45 KB) → WebVTT conversion | `< 20 ms` | `server/tests/subtitles.test.ts` |
| SQLite search (150 items) | `< 20 ms` | `server/tests/db.test.ts` |
| Direct Play `HTTP 206` (64 KB range) | `< 500 ms` (local temp media) | `server/tests/streaming.test.ts` |
| WebP cache hit on disk | `< 10 ms` | `server/tests/images_tmdb.test.ts` |
| Scanner folder concurrency | Max `6` folders | `server/src/scanner.ts` |
| WebP conversion concurrency | Max `3` `ffmpeg` workers + dedup | `server/src/images.ts` |
| HLS active sessions | Max `2` concurrent sessions | `server/src/hls.ts` |
| Frontend main JS bundle (`web/dist`) | `< 120 KB` gzipped (`106.57 KB` measured) | Output of `bun run build:web` |
| Frontend CSS bundle (`web/dist`) | Minimal (`12.43 KB` gzipped measured) | Output of `bun run build:web` |
| Bun server idle RSS memory | `< 100 MB` | `/api/system/info` (`rssMemoryMb`) |
| Desktop `.NET 10` executable | Framework-dependent (~1–3 MB) | `dir dist\windows\CineVault.exe` |

## Test Suites (100% Portable & Self-Contained)

No external media library is required. Video and image tests synthesize tiny temporary fixtures with `ffmpeg` in `tmpdir()` and clean them up in `afterAll`.

- `server/tests/nfo.test.ts` — Jellyfin/Kodi NFO parsing/building, UTF-8 (PT-BR + Japanese), self-closing tags, entities, and CDATA
- `server/tests/subtitles.test.ts` — `.srt`, synthetic >40 KB `.ass`, Windows-1252 fallback, language detection, and perf budgets
- `server/tests/db.test.ts` — SQLite WAL, profiles, catalog, progress ≥ 92%, watchlist, and search performance
- `server/tests/scanner.test.ts` — async incremental scanner, filename fallbacks, `folder_mtime` skip, and stale cleanup
- `server/tests/streaming.test.ts` — `ffprobe`, `HTTP 206`, `HEAD`, `-c:v copy` fMP4 remux, and clean abort handling
- `server/tests/hls.test.ts` — fMP4 HLS `-c:v copy` session reuse, playlist/init/segment HTTP 206 delivery
- `server/tests/images_tmdb.test.ts` — WebP cache + alpha + concurrent dedup and mocked TMDB client
- `server/tests/imdb.test.ts` — official IMDb daily dataset streaming parser & sync persistence
- `server/tests/api.test.ts` — end-to-end HTTP integration on ephemeral port (`0`), including `/display`, `/titles`, IMDb sync, and localized logos
- `web/src/i18n/i18n.test.ts` — 30-locale detection, RTL flags, interpolation, and full key & placeholder parity across all 30 locales
- `web/src/lib/*.test.ts` — WebVTT parser + binary search, native links/stream mode, formatting & season summaries, titles, artwork, external links, carousel centering, scroll lock, motion/pull-to-dismiss math, and `cssScrollGuard.test.ts` (scroll safety, iOS dock isolation, design system tokens, viewport zoom, season poster strip)
