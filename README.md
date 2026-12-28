<div align="center">

<img src="docs/assets/banner.svg" alt="CineVault — Lightweight Netflix-Style Personal Media Server" width="100%" />

<br />

<p>
  <strong>A blazing-fast, zero-re-encoding personal media server with a Netflix-grade UI for PC, mobile, and Smart TV.</strong>
</p>

<p align="center">
  <a href="https://github.com/th3sull1van/cinevault/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/th3sull1van/cinevault/ci.yml?branch=main&amp;style=for-the-badge&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="CI" /></a>
  <a href="https://github.com/th3sull1van/cinevault/releases/latest"><img src="https://img.shields.io/github/v/release/th3sull1van/cinevault?style=for-the-badge&amp;color=E50914&amp;logo=github&amp;logoColor=white&amp;label=Release" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Runtime-Bun%20%2B%20SQLite%20WAL-f59e0b?style=for-the-badge&amp;logo=bun&amp;logoColor=white" alt="Bun + SQLite WAL" />
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20Vite-0ea5e9?style=for-the-badge&amp;logo=react&amp;logoColor=white" alt="React + Vite" />
  <img src="https://img.shields.io/badge/Desktop-.NET%2010%20WebView2-512bd4?style=for-the-badge&amp;logo=dotnet&amp;logoColor=white" alt=".NET 10 WebView2" />
  <img src="https://img.shields.io/badge/i18n-30%20Languages-6366f1?style=for-the-badge" alt="i18n 30 Languages" />
  <img src="https://img.shields.io/badge/Tests-122%20Passing-10b981?style=for-the-badge" alt="122 Tests Passing" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3b82f6?style=for-the-badge" alt="License MIT" /></a>
</p>

<p>
  <a href="#-highlights">Highlights</a> •
  <a href="#-showcase">Showcase</a> •
  <a href="#-performance-snapshot">Performance</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-documentation">Docs</a>
</p>

<a href="https://github.com/th3sull1van/cinevault/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows_(v1.1.0_Portable)-902_KB-E50914?style=for-the-badge&amp;logo=windows11&amp;logoColor=white" alt="Download CineVault for Windows" /></a>

</div>

## ✨ Highlights

- **⚡ Zero-Re-encode Streaming:** Zero-copy Direct Play (`HTTP 206`), real-time audio-only remux (`-c:v copy -c:a aac`) for AC-3/DTS MKVs, and on-demand fMP4 HLS remux (`-c:v copy`) for iOS Safari.
- **🎯 One-Click Native Player:** Launch media on Windows (default/MPV/VLC), Android (`intent://` with subtitles), iOS/tvOS (`vlc://`, `infuse://`), downloadable `.m3u` playlists, or copy direct stream URLs.
- **💬 Netflix-Style HTML Subtitles:** Unified renderer for `.srt`, `.ass`/`.ssa`, and embedded MKV tracks with per-profile language, size, style, and sync offset (`-5s` to `+5s`).
- **📱 Adaptive Mobile PWA:** Platform-aware navigation — **iOS Liquid Glass** floating dock + circular search button vs. **Android Material 3 Expressive** bottom bar, safe-area ready.
- **🌍 Built-in 30-Language Lazy i18n:** Zero external dependencies — ships the 30 most spoken world languages (including RTL `ar`, `fa`, `ur`) with lazy-loaded bundles, multi-language titles, and BCP 47 localized cover logos (`logo.pt-BR.png`, `logo.en.png`, `logo.ja.png`).
- **🎨 Clean Art + Seasons & Specials Posters:** Textless 2:3 vertical posters with floating transparent logos (`top` / `center` / `bottom` alignment per cover), unified IMDb/TMDB/Rotten Tomatoes/MPAA badges, and scrollable **Seasons & Specials poster cards** inside the Details sheet (regular seasons always precede Specials).
- **🪟 Thin Windows Desktop Host:** Native `.NET 10 + Edge WebView2` app (`~167 KB` exe) with dark DWM frame, true fullscreen, and system tray keeping LAN streaming active when closed.
- **☁️ Cloud & NAS Friendly:** 100% local SQLite WAL catalog, async incremental scanner (max 6 concurrent folders, never reads video bytes), and deduplicated local WebP thumbnail cache.
- **🧪 Strict TDD & AI-Friendly:** 122/122 self-contained tests (embedded fixtures + temp `ffmpeg` media), formal [Design System](docs/DESIGN_SYSTEM.md), shared single-source TypeScript contracts, and clean docs built for humans and AI agents.

## 🖼 Showcase

<div align="center">
  <img src="docs/assets/showcase.svg" alt="CineVault Desktop and Mobile PWA Showcase" width="100%" />
</div>

> **Smooth by design:** bottom-slide details sheet with interactive 60 FPS pull-to-dismiss, Seasons & Specials poster cards, auto-centering horizontal carousels, transparent localized logos over clean art, and GPU-composited animations throughout desktop, mobile, and Smart TV.

## 📊 Performance Snapshot

| Metric | Result | Target Budget |
| :--- | :---: | :---: |
| Server runtime dependencies (`server/package.json`) | **`0` packages** | `0` |
| Idle Bun server memory (RSS, 120+ movies / 230+ eps) | **`~25 MB`** | `< 100 MB` |
| Frontend main JS bundle (`web/dist`, lazy modals + 30 locales) | **`106.64 KB` gzip** | `< 120 KB` |
| Frontend CSS bundle (`web/dist`) | **`12.96 KB` gzip** | Minimal |
| Windows portable release archive | **`901.6 KB`** | Framework-dependent |
| Full test suite (`bun run test`, 20 files) | **`122 / 122` in `1.3s`** | 100% portable |

## 🏗 Architecture

```mermaid
flowchart LR
    subgraph Devices["Local Network (LAN)"]
        WIN["Windows App\n(.NET 10 WebView2)"]
        WEB["Phone / Smart TV\n(Browser / PWA)"]
        NAT["Native Player\n(VLC / MPV / Infuse / MX)"]
    end

    subgraph Core["CineVault Server (Bun :8096)"]
        API["REST API + SPA"]
        STR["Streaming\nHTTP 206 | -c:v copy | HLS"]
        SUB["Subtitles\n.srt/.ass/MKV → VTT"]
        IMG["WebP Cache\n(max 3 workers)"]
        DB[("SQLite WAL")]
    end

    WIN & WEB --> API
    WIN & WEB --> STR
    NAT --> STR
    API --> DB
    API --> IMG
    API --> SUB
```

## 🚀 Quick Start

### Prerequisites
- [Bun](https://bun.sh/) `1.1+`
- `ffmpeg` and `ffprobe` on your `PATH` (for WebP thumbnails, compat/HLS remux, and embedded subtitles)
- *(Optional)* [.NET 10 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0) (or SDK to compile from source) for the native Windows tray host

### Option 1 — Windows Portable Release *(Recommended)*
1. Download **`CineVault-v1.1.0-win-x64.zip`** from the [Releases page](https://github.com/th3sull1van/cinevault/releases/latest).
2. Extract it anywhere and launch **`CineVault.exe`** — it starts the Bun server automatically in the background.
3. Open **Settings** to pick your Movies & TV Shows folders (plus optional TMDB API key) and scan the **QR Code** to open CineVault on your phone, tablet, or Smart TV.

### Option 2 — Build & Run from Source
```powershell
git clone https://github.com/th3sull1van/cinevault.git
cd cinevault

bun install --cwd server
bun install --cwd web
bun run build:all

# Start headless server (or open dist\windows\CineVault.exe)
bun run start:server
```

<details>
  <summary><strong>⚙️ Optional Environment Variables (<code>.env.example</code>)</strong></summary>
  <br />

  Copy `.env.example` to `.env` if you want initial defaults (all settings can also be edited live in the web UI):
  ```env
  CINEVAULT_MOVIES_PATH=
  CINEVAULT_SHOWS_PATH=
  CINEVAULT_TMDB_API_KEY=
  CINEVAULT_TMDB_LANGUAGE=en-US
  CINEVAULT_NATIVE_PLAYER=
  CINEVAULT_PORT=8096

  # Single-owner login (disabled by default for local LAN use)
  CINEVAULT_AUTH_ENABLED=false
  CINEVAULT_AUTH_USER=
  CINEVAULT_AUTH_PASSWORD_HASH=
  CINEVAULT_TRUST_PROXY=false
  ```
</details>

<details>
  <summary><strong>🔐 Optional Login &amp; Cloud Hosting Security</strong></summary>
  <br />

  CineVault ships with **optional single-owner authentication** (Argon2id password verification, constant-time checks, per-IP brute-force rate limiting, signed `HttpOnly` session cookies, and 12-hour scoped HMAC playback tokens for VLC/Infuse/M3U) with **no public account signup**.

  - **Local LAN / desktop (default):** set `CINEVAULT_AUTH_ENABLED=false` (or leave all `CINEVAULT_AUTH_*` variables empty) to skip login completely.
  - **Public / cloud server (e.g., Oracle Cloud Always Free + Caddy HTTPS + `rclone`):** see the full guide & 1-command installer in [docs/DEPLOY_ORACLE_CLOUD.md](docs/DEPLOY_ORACLE_CLOUD.md), or configure manually:
    1. Generate a secure Argon2id hash:
       ```powershell
       bun run auth:hash -- "your-strong-password"
       ```
    2. Add to `.env` (never commit `.env`):
       ```env
       CINEVAULT_AUTH_ENABLED=true
       CINEVAULT_AUTH_USER=your-username
       CINEVAULT_AUTH_PASSWORD_HASH='...' # or b64:... for Docker Compose / systemd
       CINEVAULT_TRUST_PROXY=true
       ```
</details>

<details>
  <summary><strong>🔥 Local Network (LAN) &amp; Windows Firewall Helpers</strong></summary>
  <br />

  - **Allow port `8096` on Windows Firewall:** right-click `scripts\allow-firewall.bat` and choose **Run as administrator**.
  - **Headless server shortcut:** run `scripts\start-server.bat`.
  - **Desktop / Start Menu shortcut:** run `powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1`.
</details>

<details>
  <summary><strong>🧪 Running Tests &amp; Verification</strong></summary>
  <br />

  All 122 tests are **100% self-contained** — no personal media library required:
  ```powershell
  bun run test
  bun run typecheck:server
  bun run typecheck:web
  bun run build:web
  ```
</details>

## 📚 Documentation

| Document | Purpose |
| :--- | :--- |
| [AGENTS.md](AGENTS.md) | Project map, commands, and engineering invariants for AI agents |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Semantic design tokens, typography, motion, components, and a11y rules |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Layered architecture, SQLite schema, and cloud/NAS optimizations |
| [docs/DEPLOY_ORACLE_CLOUD.md](docs/DEPLOY_ORACLE_CLOUD.md) | 24/7 free cloud hosting guide (Oracle Cloud + `rclone` + Caddy HTTPS + login) |
| [docs/API.md](docs/API.md) | Complete REST, streaming, HLS, and subtitle endpoint contract |
| [docs/TESTING_AND_PERFORMANCE.md](docs/TESTING_AND_PERFORMANCE.md) | TDD workflow, test suites, and performance budgets |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture Decision Records (ADRs) |

<br />

<div align="center">

<img src="web/public/icon.svg" alt="CineVault Icon" width="36" height="36" />

<br />

Released under the [MIT License](LICENSE) • Built by [@th3sull1van](https://github.com/th3sull1van)

</div>
