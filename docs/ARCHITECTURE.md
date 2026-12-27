# Architecture — CineVault

## Layered Overview

1. **`shared/types.ts` (Contract):** Shared TypeScript types with zero runtime cost.
2. **`server/` (Bun + `bun:sqlite`, 0 runtime deps):**
   - `config.ts`: project directories (`data/`, `data/cache/images/`, `data/cache/logos/`, `data/cache/subs/`, `data/cache/hls/`, `web/dist/`), environment variable defaults (`CINEVAULT_*`), and private IPv4 LAN detection.
   - `db.ts`: SQLite in `WAL` mode (`synchronous=NORMAL`, `cache_size=-16000`, `temp_store=MEMORY`, `foreign_keys=ON`) with cached prepared statements. Orders regular show seasons (`season_number >= 1`) ahead of Specials (`season_number = 0`) so unwatched shows always default `nextEpisode` to `S1:E1`.
   - `nfo.ts`: zero-dependency XML NFO parser/builder compatible with Jellyfin and Kodi, including `<localizedtitles>` round-tripping.
   - `scanner.ts`: fully asynchronous incremental scanner using `node:fs/promises` + `readdir({ withFileTypes: true })`, bounded to **6 concurrent folders** (friendly to cloud/network mounts like Google Drive, NAS, SMB). Skips unchanged folders via `folder_mtime`.
   - `probe.ts`: lazy `ffprobe` inspection when opening details or starting playback; persists codec metadata in SQLite and registers embedded text subtitles.
   - `streaming.ts`:
     - **Direct Play:** `Bun.file().slice(start, end + 1)` with `HTTP 206 Partial Content` and `HEAD`.
     - **Compat (Audio-Only Remux):** `ffmpeg -c:v copy` (plus `-tag:v hvc1` for `hevc`) + `-c:a aac -ac 2 -b:a 192k` in fragmented MP4. Kills `ffmpeg` immediately on disconnect/abort.
     - **Native Player:** launches the configured executable (`mpv`, `vlc`) with subtitle flags or the OS default player.
   - `hls.ts`: on-demand fMP4 HLS remux manager (`-c:v copy`) for `.mkv` compatibility on iOS/iPadOS Safari. Caps concurrent sessions at **2** and reaps idle sessions after 2 minutes.
   - `subtitles.ts`: converts `.srt`, `.ass`/`.ssa`, and `.vtt` into WebVTT (strict UTF-8 with `windows-1252` fallback). Embedded MKV tracks are extracted once to `data/cache/subs/`.
   - `images.ts`: converts artwork to local WebP in `data/cache/images/` via `ffmpeg` with **max 3 concurrent workers** and **in-flight promise deduplication**. Preserves alpha transparency for logos, serves `.svg` logos directly, and resolves industry-standard BCP 47 localized logos (`logo.<locale>.(png|webp|svg)`, e.g. `logo.pt-BR.png`, `logo.en.png`, `logo.ja.png`) with RFC 4647 fallback across media folders and `data/cache/logos/`.
   - `tmdb.ts`: TMDB v3 REST client, fetches poster/backdrop/landscape/transparent logo plus multi-language logos (`en,pt,es,fr,de,it,ja,ko`) cached in `data/cache/logos/` (and saved as `logo.<lang>.png` in media folders when `writeLocalMetadata` is enabled), plus season/episode data (including `external_ids` for TV IMDb IDs).
   - `imdb.ts`: zero-dependency streaming sync for IMDb's official daily dataset (`https://datasets.imdbws.com/title.ratings.tsv.gz`), extracting `imdb_rating` and `imdb_votes` only for library `imdb_id` entries.
   - `index.ts`: `Bun.serve` on `0.0.0.0:8096`, exporting `createServer()` for isolated tests on ephemeral port `0`.
3. **`web/` (React + TypeScript + Vite):**
   - Lightweight SPA compiled to `web/dist/` and served directly by Bun.
   - Zero-dependency lazy i18n (`web/src/i18n/`) covering the **30 most spoken world languages** (`en` default, `pt-BR` built in, 28 lazy-loaded chunks under `locales/`, RTL support for `ar`/`fa`/`ur`).
   - Formal tokenized visual language documented in [docs/DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) (`tokens.css` + `primitives.css` + `web/src/components/ui/` reusable primitives: `ModalSheet`, `SegmentedControl`, `CheckboxField`, `Badge`, `MediaSkeleton`; unified `--ease-in-out` motion curve, targeted `prefers-reduced-motion`, WCAG AA focus/contrast, `forced-colors` support).
   - Pure utilities (`vtt.ts`, `nativeLinks.ts`, `format.ts`, `carousel.ts`, `motion.ts`, `titles.ts`, `artwork.ts`, `externalLinks.ts`, `scrollLock.ts`) isolated in `web/src/lib/` and TDD-tested via `bun test`.
   - Adaptive mobile navigation: **iOS Liquid Glass** floating dock + circular search button vs. **Android Material 3 Expressive** bottom bar, portaled to `document.body` with isolated `::before` `backdrop-filter` and safe-area insets.
   - Bottom-slide `DetailsModal` sheet with chevron close, interactive 60 FPS pull-down-to-dismiss, **Seasons & Specials poster strip** (`/api/image/season/:id/poster?w=360`), and lazy-loaded secondary modals (`MediaEditModal`, `SettingsModal`, `TmdbIdentifyModal`).
   - Custom HTML Netflix-style subtitle overlay (`NetflixSubtitles.tsx`) using O(log n) binary search.
4. **`desktop/` (.NET 10 + WebView2 + System Tray):**
   - `Program.cs`: single instance enforced via `Mutex` + `NamedPipe`.
   - `ServerLauncher.cs`: checks `/api/health`, spawns Bun hidden (no console window), and stops only the process it launched.
   - `MainForm.cs`: dark DWM title bar, borderless true fullscreen (`ContainsFullScreenElementChanged`), and system tray `NotifyIcon` keeping the LAN server running when the window is closed.

## SQLite Schema

- `settings (key PK, value)`
- `profiles (id PK, name, avatar_bg, avatar_icon, subtitle_prefs_json, default_player, created_at)`
- `media_items (id PK, kind, title, original_title, localized_titles_json, year, tagline, plot, rating, critic_rating, mpaa, runtime_min, premiered, genres_json, tags_json, cast_json, directors_json, studios_json, tmdb_id, imdb_id, imdb_rating, imdb_votes, tvdb_id, collection_id, trailer_youtube_id, folder_path UNIQUE, video_path, poster_path, backdrop_path, landscape_path, logo_path, localized_logos_json, poster_logo_position, file_size, codec_info_json, date_added, metadata_complete, folder_mtime, updated_at)`
- `seasons (id PK, show_id FK, season_number, title, plot, poster_path, folder_path, UNIQUE(show_id, season_number))`
- `episodes (id PK, show_id FK, season_id FK, season_number, episode_number, title, plot, rating, runtime_min, air_date, video_path UNIQUE, thumb_path, file_size, codec_info_json, date_added, metadata_complete)`
- `subtitles (id PK, owner_kind, owner_id, source, stream_index, file_path, language, label, format, is_default)`
- `watch_progress (profile_id FK, owner_kind, owner_id, show_id, position_sec, duration_sec, completed, updated_at, PK(profile_id, owner_kind, owner_id))`
- `watchlist (profile_id FK, media_id FK, added_at, PK(profile_id, media_id))`

Indexes: `idx_media_kind`, `idx_episodes_show`, `idx_subtitles_owner`, `idx_progress_profile_updated`.

## Cloud & Network Mount Performance Strategy

1. **100% local SQLite browsing** — Home, Movies, TV Shows, and Search never touch media mounts.
2. **Metadata-only incremental scanning** — reads folder names and `.nfo` files only, never video bytes, skipping unchanged folders via `folder_mtime`.
3. **Lazy `ffprobe`** — executes only when opening details or playback, caching results in SQLite.
4. **Local WebP thumbnail cache** (`data/cache/images/`) served with `Cache-Control: public, max-age=31536000, immutable`.
