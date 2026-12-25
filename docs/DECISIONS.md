# Architecture Decision Records (ADRs) — CineVault

## ADR-001: Bun + `bun:sqlite` with zero runtime backend dependencies
- **Context:** CineVault needs instant startup, low RAM usage, efficient `HTTP 206` streaming, and SQLite without C++ native build toolchains.
- **Decision:** Use Bun TypeScript with `Bun.serve`, `bun:sqlite` (WAL), `Bun.file().slice()`, `Bun.spawn`, and a custom XML NFO parser. Zero entries in `server/package.json` `dependencies`.

## ADR-002: Thin Windows desktop host in .NET 10 + WebView2 (instead of Electron)
- **Context:** Electron bundles a separate Chromium runtime (~150+ MB), whereas modern Windows 10/11 systems ship with Edge WebView2 and support lightweight framework-dependent .NET 10 executables.
- **Decision:** Provide an optional WinForms host (`net10.0-windows`, published `--no-self-contained`) with WebView2, dark DWM title bar, true fullscreen, and a system tray icon keeping the Bun LAN server alive.

## ADR-003: Hybrid zero-re-encoding playback (`-c:v copy` + fMP4 HLS)
- **Context:** Many MKV files use AC-3/DTS audio (unsupported by Chromium) and iOS Safari does not support Matroska containers, yet re-encoding HEVC/AV1 video wastes CPU and degrades quality.
- **Decision:** Default to Direct Play `HTTP 206`; use FFmpeg **`-c:v copy`** (`-tag:v hvc1` for HEVC) with AAC stereo audio for `/compat` and on-demand fMP4 `/hls` (iOS Safari); offer one-click Native Player launch everywhere.

## ADR-004: Custom HTML Netflix-style subtitle overlay
- **Context:** Native browser `::cue` styling varies widely across desktop, Android, iOS, and Smart TVs and lacks fine-grained sync adjustment.
- **Decision:** Convert `.srt`, `.ass`/`.ssa`, and embedded MKV tracks to unified WebVTT and render them via a lightweight HTML overlay (`web/src/components/NetflixSubtitles.tsx`) using O(log n) binary search with per-profile language, size, style, and sync offset (`-5s` to `+5s`).

## ADR-005: Local WebP cache + SQLite indexing for cloud/network libraries
- **Context:** Original artwork (`backdrop.jpg`, `landscape.jpg`) often exceeds 1 MB each, and cloud/network mounts (Google Drive, NAS, SMB) add significant I/O latency.
- **Decision:** Keep the entire catalog in local SQLite WAL, bound the async scanner to 6 concurrent folders without reading video bytes, and lazily generate local WebP thumbnails (`data/cache/images/`) via at most 3 deduplicated `ffmpeg` workers.

## ADR-006: Zero-dependency built-in i18n (`en` + `pt-BR`)
- **Context:** All source code and docs should be in English for open-source collaboration, while the app UI needs native multi-language support without adding heavy i18n libraries.
- **Decision:** Implement a tiny typed React context in `web/src/i18n/` (`en` default + `pt-BR`), with compile-time key parity (`Record<TranslationKey, string>`) and automated placeholder parity tests in `i18n.test.ts`.

## ADR-007: `shared/types.ts` and concise docs for AI collaboration
- **Context:** Humans and AI agents should grasp API contracts, architecture, TDD rules, and performance budgets without scanning the whole repo.
- **Decision:** Centralize shared types in `shared/types.ts`, keep `AGENTS.md` concise at the root, and maintain living docs under `docs/`.
