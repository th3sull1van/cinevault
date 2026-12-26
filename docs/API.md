# API Contract — CineVault (`:8096`)

All JSON responses use `Content-Type: application/json; charset=utf-8` and share types from `shared/types.ts`.

## System & Settings
| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Fast healthcheck (`{ ok: true, uptimeSec }`). |
| `GET` | `/api/system/info` | `SystemInfo`: LAN IPs/URLs, counts, FFmpeg availability, RSS MB, TMDB configured, `imageCacheVersion`. |
| `GET` | `/api/settings` | Returns `AppSettings`. |
| `PUT` | `/api/settings` | Updates `AppSettings` and reschedules the scanner interval when changed. |

## Profiles
| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/profiles` | Lists `Profile[]`. |
| `POST` | `/api/profiles` | Creates a new profile. |
| `PUT` | `/api/profiles/:id` | Updates name, avatar, `subtitlePrefs`, or `defaultPlayer`. |
| `DELETE` | `/api/profiles/:id` | Deletes a profile (returns `400` if it is the last remaining one). |

## Catalog & Discovery
| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/home?profileId=1` | Returns `HomeData`: `heroItems`, `continueWatching`, `watchlist`, `rows`, `genres`. |
| `GET` | `/api/library?kind=movie\|show&genre=&q=&sort=recent\|title\|rating\|year&profileId=` | Filtered and sorted `MediaItem[]`. |
| `GET` | `/api/media/:kind/:id?profileId=` | Returns `MediaDetail` (includes `subtitles`, `seasons`/`episodes` sorted with regular seasons `1..N` before Specials `0`, `nextEpisode` defaulting to `S1:E1`, `posterLogoPosition`, `localizedTitles`, `imdbRating`, `imdbVotes`, `criticRating`). |
| `PATCH` | `/api/media/:kind/:id/display` | Body `{ posterLogoPosition: "top" \| "center" \| "bottom" }`. Persists per-cover logo alignment across rescans. |
| `PATCH` | `/api/media/:kind/:id/titles` | Body `{ originalTitle?: string \| null, localizedTitles: Record<string, string> }`. Updates searchable per-language titles. |
| `POST` | `/api/media/:kind/:id/probe` | Runs lazy `ffprobe` (or returns cached result) and updates embedded subtitles. |

## Progress & Watchlist
| Method | Route | Description |
| :--- | :--- | :--- |
| `POST` | `/api/progress` | Saves `{ profileId, ownerKind, ownerId, positionSec, durationSec }`. Auto-completes at `>= 92%`. |
| `POST` | `/api/progress/mark-watched` | Marks/unmarks `{ profileId, ownerKind, ownerId, completed }`. |
| `DELETE` | `/api/progress?profileId=&ownerKind=&ownerId=` | Removes an entry from Continue Watching. |
| `POST` | `/api/watchlist/toggle` | Toggles `{ profileId, mediaId }` in My List. |

## Scanner & TMDB
| Method | Route | Description |
| :--- | :--- | :--- |
| `POST` | `/api/scan` | Starts an incremental background scan (`{ force?: boolean }`). Forced scans also clear image cache and bump `imageCacheVersion`. |
| `GET` | `/api/scan/status` | Returns `ScanStatus`. |
| `POST` | `/api/cache/clear` | Clears the local WebP image cache and bumps `imageCacheVersion` to bust client caches immediately. |
| `GET` | `/api/tmdb/search?kind=movie\|show&q=&year=` | Searches `TmdbSearchResult[]` on TMDB. |
| `POST` | `/api/tmdb/apply/:kind/:id` | Body `{ tmdbId }`. Downloads metadata/artwork and updates SQLite (+ local folder if enabled). |
| `POST` | `/api/tmdb/enrich-missing` | Starts background TMDB enrichment for incomplete items. |
| `POST` | `/api/tmdb/sync-translations` | Backfills localized titles across supported languages from TMDB. |
| `GET` | `/api/tmdb/status` | Returns `TmdbStatus`. |
| `POST` | `/api/imdb/sync` | Starts IMDb official dataset sync (`title.ratings.tsv.gz`, `{ force?: boolean }`). |
| `GET` | `/api/imdb/status` | Returns `ImdbSyncStatus` (`running`, `matched`, `totalWithImdbId`, `lastSyncAt`). |

## Streaming, Subtitles, Images & Native Player
| Method | Route | Description |
| :--- | :--- | :--- |
| `GET`/`HEAD` | `/api/stream/:kind/:id` | Zero-copy Direct Play with full `Range` support (`206 Partial Content`). `:kind` = `movie`\|`episode`. |
| `GET` | `/api/stream/:kind/:id/compat?start=0&audioIdx=0` | Real-time audio-only remux (`-c:v copy -c:a aac -ac 2 -b:a 192k`) into fragmented MP4. |
| `GET` | `/api/hls/:kind/:id/index.m3u8?audioIdx=0` | On-demand fMP4 HLS remux (`-c:v copy`) for `.mkv` on iOS/Safari (max 2 sessions, 2-min idle reaper). |
| `GET`/`HEAD` | `/api/hls/:kind/:id/:segment` | HLS segments (`init.mp4`, `seg_*.m4s`) with `Range` support. |
| `GET` | `/api/subtitles/:subId.vtt` | Subtitle converted to WebVTT (`.srt`, `.ass`/`.ssa`, `.vtt`, or embedded MKV). |
| `GET` | `/api/image/:kind/:id/:slot?w=600&lang=&v=` | Cached WebP image with `ETag` / `304 Not Modified` (`must-revalidate`, `kind`: `movie`\|`show`\|`season`\|`episode`; `slot`: `poster`\|`backdrop`\|`landscape`\|`logo`\|`thumb`). Optional BCP 47 `lang` (e.g. `pt-BR`, `en`, `ja`, `default`) resolves localized logos using RFC 4647 fallback (`logo.<locale>.(png\|webp\|svg)` in folder → local cache → base language → sibling → `logo.png`). Optional `v` matches `imageCacheVersion` for immediate client cache busting. SVG logos are served directly. |
| `POST` | `/api/play-native/:kind/:id` | Launches the media file in the host PC's native player (`nativePlayerCmd` or OS default). |
| `GET` | `/api/playlist/:kind/:id.m3u` | Downloads an `.m3u` playlist pointing to the LAN Direct Play stream URL. |
