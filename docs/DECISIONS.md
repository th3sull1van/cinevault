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

## ADR-008: Clean Art + BCP 47 Localized UI Logos & Per-Cover Alignment
- **Context:** Baked-in title art breaks multi-language browsing and feels inconsistent across locales, while some vertical posters place negative space at the top, center, or bottom.
- **Decision:** Prefer textless posters/backdrops overlaid with transparent BCP 47 localized logos (`logo.<locale>.(png|webp|svg)`) resolved via RFC 4647 fallback. Persist per-cover `poster_logo_position` (`"top" | "center" | "bottom"`) in SQLite and preserve it across rescans.

## ADR-009: Bottom-Slide Pull-to-Dismiss Sheets & iOS PWA Dock Isolation
- **Context:** Shared-element geometry morphs triggered layout work on low-end GPUs, and iOS standalone PWAs dropped `position: fixed` docks or clipped sheets when `overflow-x: clip` lived on `body`/`#root` or `backdrop-filter` sat inside transformed containers.
- **Decision:** Replace card-morph expansion with a GPU-only bottom-slide sheet (`transform: translate3d`) featuring a chevron close button and interactive pull-down-to-dismiss. Move `overflow-x: clip` strictly onto `.view-stage`, isolate `backdrop-filter` onto `::before` pseudo-elements, and portal the mobile dock and `DetailsModal` to `document.body` (guarded by `cssScrollGuard.test.ts`).

## ADR-010: Formal Design System, Lazy Modals & Regular-Before-Specials Season Ordering
- **Context:** Hardcoded surface hexes, missing form labels/dimensions, and Specials (`season_number = 0`) sorting ahead of Season 1 hurt visual polish, accessibility, and new-show playback (`Assistir T0:E1`).
- **Decision:** Formalize semantic tokens and WCAG/GPU rules in `docs/DESIGN_SYSTEM.md` + `tokens.css` (`color-scheme: dark`, `accent-color: var(--accent)`, `tabular-nums`, connected segmented controls). Lazy-load secondary modals (`MediaEditModal`, `SettingsModal`, `TmdbIdentifyModal`) to keep main JS under `120 KB` gzipped. Render clickable 2:3 Seasons & Specials poster cards in `DetailsModal` and sort regular seasons (`1..N`) before Specials (`0`) in SQLite so `nextEpisode` always starts at `S1:E1`.

## ADR-011: Zero-Dependency UI Primitives (`ModalSheet`), Ease-in-Out Motion & Pointer Scrubbing
- **Context:** Five modals duplicated backdrop, scroll-lock, `Escape`, and close markup with inconsistent exit animations and no focus restoration; full-screen `backdrop-filter` on `.modal-backdrop` cost mobile/WebView2 GPU frames; animations mixed varied curves; and `WebPlayer`'s scrub bar lacked drag support.
- **Decision:** Extract lightweight primitives under `web/src/components/ui/` (`ModalSheet` via `createPortal` rather than native `<dialog>` because Safari/iOS PWA still lacks `closedby` and `::backdrop` `overscroll-behavior`, plus `SegmentedControl`, `CheckboxField`, `Badge`, and opacity-only `MediaSkeleton`), backed by `web/src/styles/primitives.css`. Standardize all non-instant transitions and animations on `--ease-in-out` (`cubic-bezier(0.42, 0, 0.2, 1)`), use targeted `prefers-reduced-motion` suppression instead of global `0.01ms`, remove `.modal-backdrop` blur, add Hero pause controls (WCAG 2.2.2) + contextual `MediaRow` scroll arrows, and upgrade `WebPlayer` scrubbing to `Pointer Events`.
