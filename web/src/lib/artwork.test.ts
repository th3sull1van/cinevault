import { describe, expect, test } from "bun:test";
import { selectCardArtwork } from "./artwork";

describe("Clean Art + UI Logo artwork selector", () => {
  test("prefers clean backdrop + localized logo when cleanArt is enabled", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: true }, true),
    ).toEqual({ imageSlot: "backdrop", overlay: "logo" });
  });

  test("falls back to display-title over clean backdrop when no logo exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: false }, true),
    ).toEqual({ imageSlot: "backdrop", overlay: "display-title" });
  });

  test("avoids double logo when only pre-baked landscape exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: true, hasLogo: true }, true),
    ).toEqual({ imageSlot: "landscape", overlay: "title" });
  });

  test("prefers pre-baked landscape when cleanArt is disabled", () => {
    expect(
      selectCardArtwork({ hasBackdrop: true, hasLandscape: true, hasLogo: true }, false),
    ).toEqual({ imageSlot: "landscape", overlay: "title" });
  });

  test("falls back cleanly when no landscape or backdrop artwork exists", () => {
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: false, hasLogo: false }, true),
    ).toEqual({ imageSlot: null, overlay: "display-title" });
    expect(
      selectCardArtwork({ hasBackdrop: false, hasLandscape: false, hasLogo: false }, false),
    ).toEqual({ imageSlot: null, overlay: "title" });
  });
});
