# CineVault Design System

A concise, enforceable visual and interaction specification for **CineVault**, designed for dark cinema environments across desktop browsers, Windows WebView2, iOS/Android PWAs, and Smart TVs.

> **Source of truth in code:** [`web/src/styles/tokens.css`](../web/src/styles/tokens.css) · [`web/src/styles/primitives.css`](../web/src/styles/primitives.css)  
> **Reusable UI primitives:** [`web/src/components/ui/`](../web/src/components/ui/) (`ModalSheet`, `SegmentedControl`, `CheckboxField`, `Badge`, `MediaSkeleton`)  
> **Enforced guards:** [`web/src/lib/cssScrollGuard.test.ts`](../web/src/lib/cssScrollGuard.test.ts)

---

## 1. Brand & Aesthetic Principles

- **Cinema Dark, Never Neon:** Deep neutral charcoal surfaces (`#141414`–`#242424`) keep artwork as the visual hero. Crimson (`#E50914`) is reserved for primary brand cues, active tabs, progress bars, and focused destructive/accent actions.
- **Clean Art + Localized UI Logos:** Vertical 2:3 posters and 16:9 backdrops stay textless when Clean Art mode is enabled; transparent localized title logos (BCP 47: `logo.pt-BR.png`, `logo.en.png`, `logo.ja.png`) float cleanly in the UI with subtle per-cover scrims and configurable vertical alignment (`top` / `center` / `bottom`).
- **Zero Card-in-Card Cages:** Group related settings or metadata with generous spacing, hairline dividers (`--border-subtle`), or one enclosing surface (`.settings-card`) — never stack bordered boxes inside bordered boxes.
- **Progressive Disclosure:** Primary browsing cards show only artwork, logo, and title/year. Detailed ratings (IMDb, TMDB, Rotten Tomatoes), age classification, codecs, and seasons live inside the Details Sheet; editing controls live inside the lazy `MediaEditModal` behind the pencil button.

---

## 2. Color Palette & Semantic Tokens

All styles must consume semantic CSS custom properties from `tokens.css` rather than raw hex literals.

### Surfaces & Borders
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-main` | `#141414` | Root page canvas & `theme-color` |
| `--bg-elevated` | `#181818` | Details sheet, modal panels, cards |
| `--bg-surface` | `#222222` | Secondary raised surfaces & placeholders |
| `--bg-input` | `#121212` | Text inputs, selects, LAN code box |
| `--bg-popover` | `#1f1f1f` | Dropdown menus, selects, popovers |
| `--bg-toast` | `#242424` | Floating toast notifications |
| `--bg-option` | `#1a1a1d` | Native `<option>` dropdown background |
| `--bg-glass` | `rgba(20, 20, 20, 0.88)` | Scrolled navbar / glass overlays |
| `--surface-hover` | `rgba(255, 255, 255, 0.08)` | Subtle resting pill/card fill & hover |
| `--surface-active` | `rgba(255, 255, 255, 0.14)` | Active hover / pressed secondary surface |
| `--border-subtle` | `rgba(255, 255, 255, 0.1)` | Default hairline dividers |
| `--border-strong` | `rgba(255, 255, 255, 0.22)` | Popovers, active frames, strong outlines |

### Text & Brand
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--text-primary` | `#f5f5f5` | Headings, active labels, body copy (contrast `> 16:1` on `--bg-main`) |
| `--text-secondary` | `#b8b8b8` | Supporting metadata, descriptions, inactive tabs (`> 8:1`) |
| `--text-muted` | `#808080` | Subtle counts, hints, tertiary captions (`≥ 4.6:1`) |
| `--accent` | `#e50914` | Brand wordmark, progress bars, active controls, `accent-color` |
| `--accent-hover` | `#f6121d` | Primary accent button hover |
| `--accent-soft` | `rgba(229, 9, 20, 0.22)` | Active segmented/pill tint |
| `--match` | `#46d369` | Watched/completed status highlight |
| `--warn` | `#f59e0b` | Audio Compat remux indicator |
| `--danger` | `#f87171` | Destructive actions & error feedback |
| `--focus-ring` | `#ffffff` | Keyboard `:focus-visible` outline |

`color-scheme: dark` and `accent-color: var(--accent)` are declared on `:root` so native scrollbars, form controls, and checkboxes match CineVault's dark crimson palette automatically.

### External Rating & Classification Badges
All badges inside the Details Sheet use a unified **rectangular outlined style** (`border-radius: var(--radius-xs)`, `1.5px` colored border, translucent tinted background):
- **IMDb:** Amber tint (`#F5C518` border / `#FDE047` text) with official IMDb wordmark & vote count.
- **TMDB:** Cyan tint (`#01B4E4` border / `#38BDF8` text) with official TMDB logo.
- **Rotten Tomatoes:** Fresh crimson-orange (`#FA320A`) for `>= 60%`, Rotten lime (`#84CC16`) for `< 60%`.
- **Brazilian MPAA (`formatMpaaBadge`):** `L` green (`#16B857`), `10` blue (`#0EA5E9`), `12` yellow (`#F4C20D`), `14` orange (`#F97316`), `16` red (`#EF4444`), `18` charcoal/white (`#A1A1AA`).

---

## 3. Typography

- **Display (`--font-display`):** `"Outfit", "Inter", system-ui, -apple-system, sans-serif` — used for brand wordmark, page headings, hero titles, and modal headers.
- **UI & Body (`--font-sans`):** `"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` — used for controls, captions, metadata, and episode lists.
- **3-Step Body Scale:**
  - `--text-sm`: `0.82rem` — secondary controls, badges, form labels, captions
  - `--text-body`: `0.92rem` — default navigation, body copy, inputs
  - `--text-lg`: `1.05rem` — emphasized labels and compact headings
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` is applied to counts (`.catalog__count`), facts (`.detail-facts`), rating badges (`.rating-pill`), episode numbers (`.episode-num`), season episode counts (`.season-card__meta`), and player timestamps (`.scrub-time`) so numbers align without layout jitter.

---

## 4. Spacing, Radii & Elevation

- **Responsive Horizontal Gutter:** `--gutter: clamp(18px, 4vw, 56px)` (mobile carousels align cleanly at `12px` unified gap, padding, and `scroll-padding-inline`).
- **Safe-Area Insets:** `--sat`, `--sab`, `--sal`, `--sar` bind to `env(safe-area-inset-*)` on all fixed headers, docks, sheets, and fullscreen players.
- **Radii Scale:**
  - `--radius-xs`: `4px` — rating badges, tech badges, code tags
  - `--radius-sm`: `6px` — cards, inputs, buttons, season thumbnails
  - `--radius-md`: `10px` — modal cards, QR box, popovers, hero poster
  - `--radius-lg`: `14px` — desktop sheets & hero card
  - `--radius-sheet`: `18px` — mobile bottom sheets
  - `--radius-pill`: `999px` — sort pill, genre chips, segmented capsules, toasts
- **Z-Index Layers:**
  - `25`: fixed `.navbar`
  - `40`: `.profile-gate`
  - `60`: `.morph-backdrop` / `DetailsModal`
  - `80`: nested modals (`MediaEditModal`, `TmdbIdentifyModal`)
  - `100`: `WebPlayer`
  - `120`: `.toast`
  - `130`: `NativePlayerSheet`

---

## 5. Motion & 60 FPS GPU Rules

- **Ease-in-Out Everywhere (Except Instant Drag/Reset):**
  - `--ease-in-out: cubic-bezier(0.42, 0, 0.2, 1)` — smooth acceleration in and deceleration out across all UI transitions and animations.
  - `--ease-spring: cubic-bezier(0.42, 0, 0.18, 1.08)` — gentle overshoot for modal/toast/popover entrances.
  - `--ease-exit: cubic-bezier(0.4, 0, 0.2, 1)` — brisk ease-in-out dismissal.
  - Durations: `--dur-fast: 160ms`, `--dur-base: 240ms`, `--dur-sheet: 320ms`, `--dur-exit: 220ms`.
  - Genuinely instant states only: `.morph-sheet--dragging`, `.scrub-bar--dragging .scrub-bar__thumb`, and `.morph-sheet--collapsed`.
- **GPU-Only Properties:** Animate `transform` and `opacity` only. Never transition `left`, `top`, `width`, `height`, `border-radius`, or `backdrop-filter`. `.modal-backdrop` avoids `backdrop-filter` blur for consistent 60 FPS on mobile/WebView2.
- **No Permanent `will-change`:** Apply `will-change: transform` only during active sheet transitions (`.morph-sheet--expanding`, `--dragging`, `--collapsing`) and reset to `auto` when settled (`.morph-sheet--open`).
- **iOS PWA Fixed Dock Isolation:** Keep `overflow-x: clip` strictly on `.view-stage` (never on `body`/`#root`), isolate `backdrop-filter` onto `::before` pseudo-elements, and portal the mobile dock, `ModalSheet`, and `DetailsModal` directly to `document.body`.
- **Targeted Accessibility Overrides:**
  - `@media (prefers-reduced-motion: reduce)` suppresses spatial/persistent animations (`viewEnter`, `kenBurns`, `heroReveal`, `modalSpring`, `skeletonPulse`, `pillBounce`, `pulse`, `slideUp`) while keeping smooth color, border, and opacity transitions intact.
  - `@media (forced-colors: active)` restores crisp `ButtonText` / `Highlight` outlines for high-contrast modes.

---

## 6. Key Component Patterns

- **Hero Billboard:** Full-bleed desktop backdrop (`fetchPriority="high"`) with left-aligned logo and CTAs; mobile portrait poster card with top/center/bottom logo alignment matching the cover's metadata.
- **Media Cards (2:3 Vertical):** Clean cover art + floating localized logo (slides smoothly upward on hover, never fades away) + uncluttered caption below (`splitMediaTitle` separates subtitles onto a second line). Desktop hover reveals quick Play, Watchlist, Details, and Native Player icons.
- **Continue Watching Cards (16:9):** Episode thumbnail (or backdrop) + compact logo + progress bar (`--accent`) + one-click Resume / Remove.
- **Details Sheet (Bottom-Slide):** Slides up smoothly from the bottom edge with a top grabber (mobile), chevron close button, and interactive 60 FPS pull-down-to-dismiss when scrolled to top. Docked flush to the viewport bottom on both desktop and mobile.
- **Seasons & Specials Poster Strip:** Horizontal scrollable strip of 2:3 season cover cards (`/api/image/season/:id/poster?w=360`) inside `DetailsModal`. Regular seasons (`1..N`) always precede Specials (`0`); Specials carry a compact badge and never hijack the default `nextEpisode` Play target.
- **Connected Segmented Controls:** Single-row bordered capsules (e.g., cover logo alignment `Top | Center | Bottom` in `MediaEditModal`) using `role="radiogroup"` and `role="radio"`.
- **Adaptive Mobile Navigation:**
  - **iOS:** Liquid Glass floating pill dock with sliding active highlight + detached circular search button.
  - **Android:** Material 3 Expressive bottom navigation bar with active tonal pill.
- **Catalog Filters:** Compact sort pill beside the heading + horizontally scrollable genre chips with a subtle right-edge fade mask signaling overflow.

---

## 7. Accessibility & Performance Guardrails

- **Zoom Enabled:** Viewport meta never restricts pinch-zoom (`user-scalable=no` and `maximum-scale=1.0` are forbidden).
- **Hit Targets:** Interactive icon controls meet `≥ 32px` desktop (`≥ 40px` mobile); collapsed search inputs are removed from layout/tab order.
- **Mobile Forms & Checkboxes (`<= 720px`):** Inputs and selects enforce `min-height: 44px` and `font-size: 16px` (prevents iOS Safari auto-zoom on focus). Checkboxes use `.check-field` (`flex-wrap: nowrap; align-items: flex-start`) so labels never drop below the box; segmented controls and modal action buttons expand cleanly to full width or balanced grids.
- **ARIA & Forms:** Every modal uses `role="dialog" aria-modal="true"`; every form control provides explicit `id`, `name`, and `<label htmlFor>` (or `aria-label`).
- **Image Loading & CLS:** Above-the-fold hero images set `fetchPriority="high"`; every `loading="lazy"` image sets explicit HTML `width` and `height` attributes matching its intrinsic aspect ratio.
- **Bundle Budget:** Secondary modals (`SettingsModal`, `TmdbIdentifyModal`, `MediaEditModal`) and 28 non-default locales are lazy-loaded to keep the main JS bundle strictly under **`120 KB` gzipped**.
