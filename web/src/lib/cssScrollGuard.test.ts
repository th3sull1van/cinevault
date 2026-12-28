import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const STYLES_DIR = join(import.meta.dir, "..", "styles");

describe("CSS vertical scroll safety (iOS PWA & desktop)", () => {
  test("tokens.css does not lock root scroll with overflow-x: hidden or overscroll-behavior-y: none", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    expect(tokens).not.toMatch(/overflow-x\s*:\s*hidden/);
    expect(tokens).not.toMatch(/overscroll-behavior-y\s*:\s*none/);
    expect(tokens).toMatch(/overflow-x\s*:\s*clip/);
  });

  test(".view-stage does not keep a persistent transform via fill-mode both/forwards", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    const match = tokens.match(/\.view-stage\s*\{([^}]*)\}/);
    expect(match).not.toBeNull();
    expect(match![1]).not.toMatch(/\b(both|forwards)\b/);
  });

  test("layout.css avoids content-visibility: auto on .media-row and allows pan-x pan-y on carousel tracks", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    expect(layout).not.toMatch(/content-visibility\s*:\s*auto/);
    const trackMatch = layout.match(/\.media-row__track\s*\{([^}]*)\}/);
    expect(trackMatch).not.toBeNull();
    expect(trackMatch![1]).toContain("pan-x pan-y");
  });

  test("modals.css keeps .detail-hero dropdown visible and stacked above .detail-body", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const heroMatch = modals.match(/\.detail-hero\s*\{([^}]*)\}/);
    const bodyMatch = modals.match(/\.detail-body\s*\{([^}]*)\}/);
    expect(heroMatch).not.toBeNull();
    expect(bodyMatch).not.toBeNull();
    expect(heroMatch![1]).not.toMatch(/overflow\s*:\s*hidden/);
    expect(heroMatch![1]).toMatch(/overflow\s*:\s*visible/);
    const heroZ = Number(heroMatch![1]!.match(/z-index\s*:\s*(\d+)/)?.[1] ?? "0");
    const bodyZ = Number(bodyMatch![1]!.match(/z-index\s*:\s*(\d+)/)?.[1] ?? "0");
    expect(heroZ).toBeGreaterThan(bodyZ);
  });

  test("modals.css animates card morph on GPU without layout or backdrop-filter transitions", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const expanding = modals.match(/\.morph-sheet--expanding\s*\{([^}]*)\}/)?.[1] ?? "";
    const collapsing = modals.match(/\.morph-sheet--collapsing\s*\{([^}]*)\}/)?.[1] ?? "";
    const backdrop = modals.match(/\.morph-backdrop\s*\{([^}]*)\}/)?.[1] ?? "";

    for (const block of [expanding, collapsing]) {
      expect(block).not.toMatch(/\b(left|top|width|height|border-radius)\s+\d/);
      expect(block).toContain("transform");
    }
    expect(backdrop).not.toMatch(/backdrop-filter/);
  });

  test("cards and episode thumbs avoid infinite shimmer paint loops and permanent will-change", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const card = layout.match(/\.card-16x9\s*\{([^}]*)\}/)?.[1] ?? "";
    const media = layout.match(/\.card-16x9__media\s*\{([^}]*)\}/)?.[1] ?? "";
    const poster = layout.match(/\.poster-card\s*\{([^}]*)\}/)?.[1] ?? "";
    const thumb = modals.match(/\.episode-thumb\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(card).not.toMatch(/will-change\s*:\s*transform/);
    expect(media).not.toMatch(/animation\s*:\s*shimmer/);
    expect(poster).not.toMatch(/animation\s*:\s*shimmer/);
    expect(thumb).not.toMatch(/animation\s*:\s*shimmer/);
  });

  test("card logo slides upward on hover with GPU transform instead of fading out", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const desktopLayout = layout.split("@media (hover: none)")[0] ?? layout;
    const hideBlock = desktopLayout.match(/\.card-16x9:hover \.card-16x9__label,[^{]*\{([^}]*)\}/)?.[0] ?? "";
    expect(hideBlock).not.toContain(".card-16x9__logo");

    const logoHover =
      desktopLayout.match(/\.card-16x9:hover \.card-16x9__logo,\s*\.card-16x9:focus-visible \.card-16x9__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(logoHover).not.toMatch(/opacity\s*:\s*0/);
    expect(logoHover).toMatch(/transform\s*:\s*translate3d\(0,\s*-\d+px,\s*0\)/);
  });

  test("details hero poster frame keeps 2:3 ratio without adding permanent will-change or blur", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const posterBtn = modals.match(/\.detail-hero__poster-btn\s*\{([^}]*)\}/)?.[1] ?? "";
    const lightbox = modals.match(/\.poster-lightbox\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(posterBtn).toMatch(/aspect-ratio\s*:\s*2\s*\/\s*3/);
    expect(posterBtn).not.toMatch(/will-change/);
    expect(lightbox).not.toMatch(/backdrop-filter/);
  });

  test("keeps full viewport min-height on catalog tabs for iOS dock stability and natural logo sizing", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const catalog = layout.match(/\.catalog\s*\{([^}]*)\}/)?.[1] ?? "";
    const heroLogo = modals.match(/\.detail-hero__logo\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(tokens).toMatch(/min-height\s*:\s*100dvh/);
    expect(catalog).toMatch(/min-height\s*:\s*100dvh/);
    expect(heroLogo).toMatch(/width\s*:\s*auto/);
    expect(heroLogo).toMatch(/height\s*:\s*auto/);
  });

  test("locks vertical carousel poster card width so long titles cannot stretch siblings", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const posterCard = layout.match(/\.poster-card\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardPoster = layout.match(/\.card-poster\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(posterCard).toMatch(/min-width\s*:\s*0/);
    expect(cardPoster).toMatch(/min-width\s*:\s*0/);
    expect(cardPoster).toMatch(/width\s*:/);
  });

  test("floating vertical poster logo stays GPU-composited without permanent will-change", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const posterLogo = layout.match(/\.poster-card__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogoTop = layout.match(/\.poster-card__logo--top\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogoCenter = layout.match(/\.poster-card__logo--center\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterScrimTop = layout.match(/\.poster-card__scrim--top\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterScrimCenter = layout.match(/\.poster-card__scrim--center\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogoHover =
      layout.match(/\.poster-card:hover \.poster-card__logo,\s*\.poster-card:focus-visible \.poster-card__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogoTopHover =
      layout.match(/\.poster-card:hover \.poster-card__logo--top,\s*\.poster-card:focus-visible \.poster-card__logo--top\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogoCenterHover =
      layout.match(/\.poster-card:hover \.poster-card__logo--center,\s*\.poster-card:focus-visible \.poster-card__logo--center\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(posterLogo).not.toMatch(/will-change/);
    expect(posterLogoTop).not.toMatch(/will-change/);
    expect(posterLogoCenter).not.toMatch(/will-change/);
    expect(posterScrimTop).toMatch(/to bottom/);
    expect(posterScrimCenter).toMatch(/radial-gradient/);
    expect(posterLogoHover).toMatch(/transform\s*:\s*translate3d\(0,\s*-\d+px,\s*0\)/);
    expect(posterLogoTopHover).toMatch(/transform\s*:\s*translate3d\(0,\s*\d+px,\s*0\)/);
    expect(posterLogoCenterHover).toMatch(/transform\s*:\s*translate3d\(0,\s*-50%,\s*0\)/);
  });

  test("kenBurns keyframes animate transform only so hero artwork reaches full brightness immediately", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const kbMatch = layout.match(/@keyframes\s+kenBurns\s*\{([\s\S]*?)\n\}/);
    expect(kbMatch).not.toBeNull();
    expect(kbMatch![1]).not.toMatch(/opacity/);
    expect(kbMatch![1]).toMatch(/transform\s*:\s*scale/);
  });

  test("modals.css contains overscroll inside morph sheet and pins mobile sheets to bottom 0", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const details = readFileSync(join(componentsDir, "DetailsModal.tsx"), "utf8");
    const backdrop = modals.match(/\.morph-backdrop\s*\{([^}]*)\}/)?.[1] ?? "";
    const openSheet = modals.match(/\.morph-sheet--open\s*\{([^}]*)\}/)?.[1] ?? "";
    const mobileBlock = modals.split("@media (max-width: 720px)")[1] ?? "";
    const mobileSheet = mobileBlock.match(/\.morph-sheet\s*\{([^}]*)\}/)?.[1] ?? "";
    const mobilePanel = mobileBlock.match(/\.modal-panel\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(backdrop).toMatch(/overscroll-behavior\s*:\s*contain/);
    expect(openSheet).toMatch(/overscroll-behavior-y\s*:\s*contain/);
    expect(openSheet).toMatch(/contain\s*:\s*none/);
    expect(mobileSheet).toMatch(/bottom\s*:\s*0/);
    expect(mobileSheet).toMatch(/top\s*:\s*calc\(14px \+ var\(--sat\)\)/);
    expect(mobileSheet).toMatch(/border-bottom\s*:\s*none/);
    expect(mobilePanel).toMatch(/max-height\s*:\s*100%/);
    expect(mobilePanel).toMatch(/border-bottom\s*:\s*none/);
    expect(mobilePanel).not.toMatch(/100svh/);
    expect(details).toContain('translate3d(0, 100%, 0)');
  });

  test("keeps unified rectangular rating badges exclusively inside modals", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const mediaCard = readFileSync(join(componentsDir, "MediaCard.tsx"), "utf8");
    const hero = readFileSync(join(componentsDir, "HeroBillboard.tsx"), "utf8");

    const ratingPill = modals.match(/\.rating-pill\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(ratingPill).toMatch(/border-radius\s*:\s*4px/);
    expect(ratingPill).not.toMatch(/border-radius\s*:\s*99/);

    expect(layout).not.toMatch(/\.card-16x9__meta\b/);
    expect(layout).not.toMatch(/\.hero__imdb\b/);
    expect(layout).not.toMatch(/\.rating-chip--hero\b/);

    const posterTop = layout.match(/\.poster-card__top\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(posterTop).toMatch(/justify-content\s*:\s*flex-end/);

    expect(mediaCard).not.toContain("formatRatingBadge");
    expect(mediaCard).not.toContain("rating-chip");
    expect(hero).not.toContain("formatRatingBadge");
    expect(hero).not.toContain("rating-chip");
  });

  test("carousel tracks preserve leading inset under scroll-snap on desktop and mobile", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const desktopTrack = layout.match(/\.media-row__track\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(desktopTrack).toMatch(/scroll-padding-inline\s*:\s*var\(--gutter\)/);

    const mobileBlock = layout.split("@media (max-width: 760px)")[1] ?? "";
    const mobileTrack = mobileBlock.match(/\.media-row__track\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(mobileTrack).toMatch(/gap\s*:\s*12px/);
    expect(mobileTrack).toMatch(/padding\s*:[^;]*max\(12px,\s*var\(--sal\)\)/);
    expect(mobileTrack).toMatch(/scroll-padding-inline\s*:[^;]*max\(12px,\s*var\(--sal\)\)/);
  });

  test("mobile hero renders colored outlined mpaa-badge instead of plain text", () => {
    const componentsDir = join(import.meta.dir, "..", "components");
    const hero = readFileSync(join(componentsDir, "HeroBillboard.tsx"), "utf8");
    const badge = readFileSync(join(componentsDir, "ui", "Badge.tsx"), "utf8");
    expect(hero).not.toContain("badge?.label");
    expect(hero).toContain("MpaaBadgePill");
    expect(hero).toContain("small");
    expect(badge).toContain("mpaa-badge--sm");
  });

  test("details modal delegates editing controls to lazy MediaEditModal behind pencil button", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const details = readFileSync(join(componentsDir, "DetailsModal.tsx"), "utf8");
    expect(details).not.toContain("detail-titles");
    expect(details).not.toContain("logo-lang-row");
    expect(details).not.toContain("detail-side-actions");
    expect(details).toContain("modal-edit");
    expect(details).toContain("IconEdit");
    expect(details).toContain('lazy(() => import("./MediaEditModal"))');
    expect(modals).toMatch(/\.modal-edit\s*\{/);
  });

  test("details sheet uses bottom slide transition with chevron close and pull-to-dismiss", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const details = readFileSync(join(componentsDir, "DetailsModal.tsx"), "utf8");
    expect(details).toContain("IconChevronDown");
    expect(details).toContain("shouldDismissSheet");
    expect(details).toContain("touchmove");
    expect(modals).toMatch(/\.morph-sheet--dragging\s*\{/);
    expect(modals).toMatch(/\.morph-sheet--snapping\s*\{/);
    const openSheet = modals.match(/\.morph-sheet--open\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(openSheet).not.toMatch(/transform\s*:\s*none\s*!important/);
    expect(openSheet).toMatch(/overscroll-behavior-y\s*:\s*contain/);
  });

  test("profile gate uses a language dropdown and standalone iOS extends overlays past safe-area-inset-bottom", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const profileGate = readFileSync(join(componentsDir, "ProfileGate.tsx"), "utf8");
    expect(profileGate).toContain("profile-gate__lang-select");
    expect(profileGate).toMatch(/<select[\s\S]*SUPPORTED_LOCALES/);
    expect(profileGate).not.toMatch(/SUPPORTED_LOCALES\.map\([^)]*\)\s*=>\s*\(\s*<button/);

    const standaloneMatch = modals.match(
      /@media\s*\(max-width:\s*720px\)\s*and\s*\(display-mode:\s*standalone\)\s*\{([\s\S]*?)\n\}/,
    );
    expect(standaloneMatch).not.toBeNull();
    expect(standaloneMatch![1]).toContain(".morph-backdrop");
    expect(standaloneMatch![1]).toContain(".modal-backdrop");
    expect(standaloneMatch![1]).toContain(".morph-sheet");
    expect(standaloneMatch![1]).toMatch(/bottom\s*:\s*calc\(-1 \* var\(--sab\)\)/);
  });

  test("isolates iOS fixed dock backdrop-filter, moves overflow-x clip to .view-stage, and portals overlays to body", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");
    const navbar = readFileSync(join(componentsDir, "Navbar.tsx"), "utf8");
    const details = readFileSync(join(componentsDir, "DetailsModal.tsx"), "utf8");

    const bodyBlock = tokens.match(/^body\s*\{([^}]*)\}/m)?.[1] ?? "";
    const rootBlock = tokens.match(/^#root\s*\{([^}]*)\}/m)?.[1] ?? "";
    const viewStage = tokens.match(/\.view-stage\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(bodyBlock).not.toMatch(/overflow-x/);
    expect(rootBlock).not.toMatch(/overflow-x/);
    expect(viewStage).toMatch(/overflow-x\s*:\s*clip/);
    expect(tokens).toMatch(/@media\s*\(display-mode:\s*standalone\)[\s\S]*min-height\s*:\s*100vh/);

    const dockBlock = layout.match(/\.mobile-dock--ios-liquid\s*\{([^}]*)\}/)?.[1] ?? "";
    const tabBefore = layout.match(/\.mobile-tabbar--ios-liquid::before\s*\{([^}]*)\}/)?.[1] ?? "";
    const searchBefore = layout.match(/\.mobile-liquid-search::before\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(dockBlock).not.toMatch(/transform\s*:\s*translate3d/);
    expect(tabBefore).toMatch(/backdrop-filter/);
    expect(searchBefore).toMatch(/backdrop-filter/);

    expect(navbar).toContain("createPortal(");
    expect(navbar).toContain("document.body");
    expect(details).toContain("createPortal(");
    expect(details).toContain("document.body");
  });

  test("enforces design system tokens, accessible viewport meta, and season poster strip", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    const html = readFileSync(join(import.meta.dir, "..", "..", "index.html"), "utf8");
    const details = readFileSync(join(import.meta.dir, "..", "components", "DetailsModal.tsx"), "utf8");

    expect(tokens).toMatch(/color-scheme\s*:\s*dark/);
    expect(tokens).toMatch(/accent-color\s*:\s*var\(--accent\)/);

    expect(html).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(html).not.toMatch(/maximum-scale\s*=\s*1(\.0)?/i);
    expect(html).toMatch(/<meta\s+name="description"/i);

    expect(details).toContain("season-strip");
    expect(details).toContain("season-card");
    expect(details).toContain('imageUrl("season"');
  });

  test("keeps checkboxes inline and mobile modal form controls touch-friendly without iOS zoom", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const primitives = readFileSync(join(STYLES_DIR, "primitives.css"), "utf8");
    const checkField = primitives.match(/\.check-field\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(checkField).toMatch(/flex-wrap\s*:\s*nowrap/);
    expect(checkField).toMatch(/align-items\s*:\s*flex-start/);

    const mobileModals = modals.split("@media (max-width: 720px)")[1] ?? "";
    const mobilePrimitives = primitives.split("@media (max-width: 720px)")[1] ?? "";
    expect(mobileModals).toMatch(/min-height\s*:\s*44px/);
    expect(mobileModals).toMatch(/font-size\s*:\s*16px/);
    expect(mobilePrimitives).toMatch(/\.segmented-control\s*\{[\s\S]*width\s*:\s*100%/);
  });

  test("renders show localized logos on season poster cards without overlapping Specials badge", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const details = readFileSync(join(import.meta.dir, "..", "components", "DetailsModal.tsx"), "utf8");

    expect(details).toContain("season-card__logo");
    expect(details).toContain("season-card__badge--bottom");
    const seasonLogo = modals.match(/\.season-card__poster img\.season-card__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(seasonLogo).toMatch(/object-fit\s*:\s*contain/);
    expect(seasonLogo).not.toMatch(/will-change/);
    expect(modals).toMatch(/\.season-card__badge--bottom\s*\{/);
  });

  test("enforces Design System v2 tokens, ModalSheet standardization, ease-in-out timing, and standalone player fix", () => {
    const tokens = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8");
    const primitives = readFileSync(join(STYLES_DIR, "primitives.css"), "utf8");
    const player = readFileSync(join(STYLES_DIR, "player.css"), "utf8");
    const componentsDir = join(import.meta.dir, "..", "components");

    expect(tokens).toMatch(/--ease-in-out\s*:/);
    expect(tokens).toMatch(/--z-modal\s*:/);
    expect(tokens).toMatch(/--space-4\s*:/);
    expect(tokens).toMatch(/--shadow-sheet\s*:/);
    expect(tokens).not.toMatch(/animation-duration\s*:\s*0\.01ms\s*!important/);

    const modalBackdrop = primitives.match(/\.modal-backdrop\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(modalBackdrop).not.toMatch(/backdrop-filter/);

    expect(player).toContain(".player-root");
    expect(player).not.toContain(".player-overlay");

    for (const file of [
      "SettingsModal.tsx",
      "MediaEditModal.tsx",
      "TmdbIdentifyModal.tsx",
      "NativePlayerSheet.tsx",
      "ProfileGate.tsx",
    ]) {
      const src = readFileSync(join(componentsDir, file), "utf8");
      expect(src).toContain("ModalSheet");
    }
  });

  test("contains zero malformed var(--var(...) tokens and keeps smooth card/logo hover transitions", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    for (const file of ["tokens.css", "primitives.css", "layout.css", "modals.css", "player.css"]) {
      const css = readFileSync(join(STYLES_DIR, file), "utf8");
      expect(css).not.toContain("var(--var(");
      expect(css).not.toContain("--var(");
    }
    const posterMedia = layout.match(/\.poster-card__media\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogo = layout.match(/\.poster-card__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(posterMedia).toMatch(/transition\s*:[^;]*0\.34s\s+var\(--ease-in-out\)/);
    expect(posterLogo).toMatch(/transition\s*:[^;]*0\.34s\s+var\(--ease-in-out\)/);
  });

  test("layers card logos above the hover dark fade scrim on poster and 16:9 cards", () => {
    const layout = readFileSync(join(STYLES_DIR, "layout.css"), "utf8");
    const posterMediaAfter = layout.match(/\.poster-card__media::after\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterScrim = layout.match(/\.poster-card__scrim\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterLogo = layout.match(/\.poster-card__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    const posterOverlay = layout.match(/\.poster-card__overlay\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardScrim = layout.match(/\.card-16x9__scrim\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardLogo = layout.match(/\.card-16x9__logo\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardLabel = layout.match(/\.card-16x9__label\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardOverlay = layout.match(/\.card-16x9__overlay\s*\{([^}]*)\}/)?.[1] ?? "";
    const cardProgress = layout.match(/\.card-progress\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(posterMediaAfter).toMatch(/z-index\s*:\s*1\b/);
    expect(posterMediaAfter).toMatch(/linear-gradient/);
    expect(posterScrim).toMatch(/z-index\s*:\s*1\b/);
    expect(posterLogo).toMatch(/z-index\s*:\s*2\b/);
    expect(posterOverlay).toMatch(/z-index\s*:\s*3\b/);
    expect(posterOverlay).toMatch(/background\s*:\s*transparent/);

    expect(cardScrim).toMatch(/z-index\s*:\s*1\b/);
    expect(cardLogo).toMatch(/z-index\s*:\s*2\b/);
    expect(cardLabel).toMatch(/z-index\s*:\s*2\b/);
    expect(cardOverlay).toMatch(/z-index\s*:\s*3\b/);
    expect(cardProgress).toMatch(/z-index\s*:\s*4\b/);
  });

  test("MediaEditModal wires permanent media deletion behind inline confirmation and danger styles", () => {
    const primitives = readFileSync(join(STYLES_DIR, "primitives.css"), "utf8");
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const editModal = readFileSync(
      join(import.meta.dir, "..", "components", "MediaEditModal.tsx"),
      "utf8",
    );

    expect(editModal).toContain("api.deleteMedia(");
    expect(editModal).toContain("confirmingDelete");
    expect(editModal).toContain("settings-card--danger");
    expect(editModal).toContain("IconTrash");
    expect(primitives).toMatch(/\.btn--danger\s*\{/);
    expect(primitives).toMatch(/\.btn--danger-outline\s*\{/);
    expect(modals).toMatch(/\.settings-card--danger\s*\{/);
    expect(modals).toMatch(/\.danger-confirm\s*\{/);
  });

  test("LoginGate enforces password-only pre-configured auth without signup UI", () => {
    const modals = readFileSync(join(STYLES_DIR, "modals.css"), "utf8");
    const loginGate = readFileSync(
      join(import.meta.dir, "..", "components", "LoginGate.tsx"),
      "utf8",
    );
    const loginGateCode = loginGate.replace(/\/\*[\s\S]*?\*\//g, "");

    expect(loginGateCode).toContain('autoComplete="current-password"');
    expect(loginGateCode).toContain('role="alert"');
    expect(loginGateCode).not.toMatch(/signup|sign up|create account|register/i);
    expect(modals).toMatch(/\.login-gate\s*\{/);
    expect(modals).toMatch(/\.login-card\s*\{/);
    expect(modals).not.toContain("--var(");
  });
});
