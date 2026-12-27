# AGENTS.md — AI Agent Guide for CineVault

This repository follows **strict TDD**, **minimal resource usage**, **English-only codebase/docs**, **built-in 30-language app i18n**, a **formal Design System (`docs/DESIGN_SYSTEM.md`)**, and **living documentation** kept in sync with the code.

## Project Map

```text
cinevault/
├── shared/
│   ├── types.ts                # Single TypeScript contract server <-> web (0 runtime bytes)
│   └── languages.ts            # 30 most spoken world languages (BCP 47 / TMDB codes / RTL flags)
├── server/                     # Bun backend (TypeScript) — ZERO runtime dependencies
│   ├── src/
│   │   ├── config.ts           # Paths, env-var defaults, and IPv4 LAN detection
│   │   ├── db.ts               # SQLite WAL + cached prepared statements (Specials-last ordering)
│   │   ├── nfo.ts              # Zero-dep XML NFO parser/writer (Jellyfin/Kodi + <localizedtitles>)
│   │   ├── scanner.ts          # Async incremental scanner (bounded concurrency for cloud/NAS)
│   │   ├── probe.ts            # Lazy ffprobe wrapper + SQLite cache
│   │   ├── streaming.ts        # HTTP 206 Direct Play + audio-only remux (-c:v copy)
│   │   ├── hls.ts              # On-demand fMP4 HLS remux (-c:v copy) for iOS Safari
│   │   ├── subtitles.ts        # .srt/.ass -> WebVTT converter + MKV extraction
│   │   ├── images.ts           # Local WebP cache via ffmpeg + BCP 47 localized logo resolution
│   │   ├── tmdb.ts             # TMDB v3 client + multi-language logos/titles + local NFO writer
│   │   ├── imdb.ts             # Official IMDb daily ratings dataset sync (title.ratings.tsv.gz)
│   │   └── index.ts            # Bun.serve (exports testable createServer())
│   └── tests/                  # Self-contained Bun Test suites (*.test.ts)
├── web/                        # React + TypeScript + Vite frontend (served by server/)
│   ├── public/                 # manifest.webmanifest and PWA icons
│   └── src/
│       ├── i18n/               # Zero-dep 30-language lazy i18n (en.ts, pt-BR.ts, locales/*.ts)
│       ├── lib/                # Pure TDD-tested utilities (*.test.ts + cssScrollGuard.test.ts)
│       ├── styles/             # Design System v2 CSS (tokens, primitives, layout, modals, player)
│       ├── components/
│       │   ├── ui/             # Reusable zero-dep primitives (ModalSheet, SegmentedControl, Badge...)
│       │   └── *.tsx           # Feature components (lazy Settings/MediaEdit/TmdbIdentify modals)
│       ├── api.ts              # Typed REST client using shared/types.ts
│       ├── App.tsx             # Main shell and navigation state
│       └── main.tsx            # Entry point wrapped in <I18nProvider>
├── desktop/                    # Native Windows host (.NET 10 + WebView2 + System Tray)
│   ├── CineVault.csproj
│   ├── Program.cs              # Single instance (Mutex + NamedPipe)
│   ├── ServerLauncher.cs       # Background Bun process lifecycle and healthcheck
│   └── MainForm.cs             # Dark DWM frame, true fullscreen, and NotifyIcon tray
├── scripts/                    # start-server.bat, allow-firewall.bat, create-shortcut.ps1
├── .github/workflows/ci.yml    # GitHub Actions (Ubuntu tests + Windows desktop build)
└── docs/                       # Architecture, API, testing budgets, and ADRs
```

## Essential Commands

On Windows PowerShell 5.1, make sure Bun and dotnet are on `PATH`:
```powershell
$env:PATH = "$env:USERPROFILE\.bun\bin;C:\Program Files\dotnet;$env:PATH"
```

| Action | Command |
| :--- | :--- |
| Run all tests (TDD) | `bun run test` |
| Server tests only | `bun run test:server` |
| Web tests only | `bun run test:web` |
| Typecheck server | `bun run typecheck:server` |
| Typecheck web | `bun run typecheck:web` |
| Build web (`web/dist/`) | `bun run build:web` |
| Build Windows desktop app | `bun run build:desktop` |
| Start server (dev watch) | `bun run dev:server` |
| Start server (prod) | `bun run start:server` |

## Rules & Invariants

1. **Strict TDD (Red → Green → Refactor):** Write or update `*.test.ts` first, confirm failure, implement the minimal fast solution, and keep tests green.
2. **English codebase & 30-language i18n:** Write all files, code, comments, logs, error messages, and docs in English. Put all user-facing UI strings in `web/src/i18n/en.ts`, `web/src/i18n/pt-BR.ts`, and all 28 `web/src/i18n/locales/*.ts` (key and placeholder parity across all 30 locales is enforced by `web/src/i18n/i18n.test.ts`).
3. **Zero runtime dependencies in `server/`:** Use Bun native APIs (`Bun.serve`, `bun:sqlite`, `Bun.file`, `Bun.spawn`, `fetch`, `TextDecoder`) plus `ffmpeg`/`ffprobe`.
4. **Never re-encode video:** `/api/stream/:kind/:id/compat` and `/api/hls/:kind/:id/*` MUST keep `-c:v copy` (adding `-tag:v hvc1` for HEVC in fragmented MP4) and terminate `ffmpeg` cleanly on abort/idle.
5. **Protect cloud/network mounts (Google Drive, NAS, SMB):** Never list media folders during UI navigation; never read video bytes inside the scanner; always serve thumbnails from the local WebP cache (`data/cache/images/`).
6. **Jellyfin/Kodi compatibility:** Preserve standard names when writing metadata (`movie.nfo`, `tvshow.nfo`, `season.nfo`, `<ep>.nfo`, `folder.jpg`, `backdrop.jpg`, `landscape.jpg`, `logo.png`, `seasonXX-poster.jpg`, `<ep>-thumb.jpg`).
7. **Single contract in `shared/types.ts`:** Do not duplicate API interfaces between `server/` and `web/`.
8. **Performance budgets:** See `docs/TESTING_AND_PERFORMANCE.md` (JS bundle `< 120 KB` gzipped, NFO parse `< 10 ms`, WebP hit `< 10 ms`, SQLite search `< 20 ms`).
9. **PowerShell 5.1:** Never use `&&` or `||`; use `;` and check `$LASTEXITCODE`.
10. **Portable tests:** Tests must never depend on personal drives or external media libraries — use embedded fixtures or temporary `ffmpeg`-generated files in `tmpdir()`.

## Further Reading
- Design System (tokens, typography, motion, a11y) → [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)
- Architecture & SQLite schema → [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- REST / streaming / HLS / subtitle contract → [docs/API.md](docs/API.md)
- TDD workflow & performance budgets → [docs/TESTING_AND_PERFORMANCE.md](docs/TESTING_AND_PERFORMANCE.md)
- Architecture Decision Records (ADRs) → [docs/DECISIONS.md](docs/DECISIONS.md)
