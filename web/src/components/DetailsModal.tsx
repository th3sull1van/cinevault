/**
 * @module web/src/components/DetailsModal
 * Details sheet with **physical shared-element morph expansion and collapse**
 * starting from the exact position, size, and artwork of the clicked card and
 * shrinking back into its original carousel/grid slot when closed.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { WORLD_LANGUAGES } from "../../../shared/languages";
import type { CodecInfo, Episode, MediaDetail, MediaItem, MediaKind, OwnerKind, PosterLogoPosition, SubtitleTrack } from "../../../shared/types";
import { api, imageUrl } from "../api";
import { useI18n } from "../i18n";
import { buildImdbUrl, buildRottenTomatoesUrl, buildTmdbUrl, formatVoteCount } from "../lib/externalLinks";
import { formatDurationMin, formatMpaaBadge, progressPercent } from "../lib/format";
import { computeCardMorphStyle, computeExpandedModalBox, type ExpandedModalBox, type RectBox } from "../lib/motion";
import { buildNativeLinks } from "../lib/nativeLinks";
import { useBodyScrollLock } from "../lib/scrollLock";
import { collectDistinctTitleBadges, resolveDisplayTitle } from "../lib/titles";
import { IconCheck, IconClose, IconExternal, IconEye, IconPlay, IconPlus, IconSearch, LogoImdb, LogoRottenTomatoes, LogoTmdb } from "./Icons";

export interface PlayRequest {
  mediaId: number;
  mediaKind: MediaKind;
  ownerKind: OwnerKind;
  ownerId: number;
  title: string;
  subtitle?: string;
  startSec: number;
  subtitles: SubtitleTrack[];
  codecInfo: CodecInfo | null;
  nextEpisode?: {
    episode: Episode;
    showTitle: string;
    allEpisodes: Episode[];
  } | null;
}

interface DetailsModalProps {
  kind: MediaKind;
  id: number;
  profileId: number;
  initialItem?: MediaItem | null;
  originRect?: RectBox | null;
  cardKey?: string | null;
  cardSlot?: "landscape" | "backdrop" | "poster";
  logoLang?: string;
  onClose: () => void;
  onPlayWeb: (req: PlayRequest) => void;
  onPlayNativeHost: (ownerKind: OwnerKind, ownerId: number, title: string, defaultSubId?: number | null) => void;
  onToggleWatchlist: (mediaId: number) => Promise<void>;
  onOpenTmdb: (detail: MediaDetail) => void;
  onPosterLogoPositionChanged?: (kind: MediaKind, id: number, pos: PosterLogoPosition) => void;
  onMediaTitlesChanged?: (
    kind: MediaKind,
    id: number,
    payload: { originalTitle: string | null; localizedTitles: Record<string, string> },
  ) => void;
  onToast: (msg: string) => void;
  refreshToken: number;
}

type MorphPhase = "collapsed" | "expanding" | "open" | "collapsing";

function readSafeAreaTop(): number {
  try {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;top:0;height:env(safe-area-inset-top,0px);visibility:hidden;";
    document.body.appendChild(probe);
    const val = probe.getBoundingClientRect().height || 0;
    probe.remove();
    return val;
  } catch {
    return 0;
  }
}

function getTargetBox(): ExpandedModalBox {
  const isMobile = window.innerWidth <= 720;
  return computeExpandedModalBox({
    viewportW: window.innerWidth,
    viewportH: window.innerHeight,
    isMobile,
    safeTop: isMobile ? readSafeAreaTop() : 0,
  });
}

function buildInitialDetail(item: MediaItem): MediaDetail {
  return {
    ...item,
    subtitles: [],
    seasons: [],
    nextEpisode: null,
  };
}

export function DetailsModal({
  kind,
  id,
  profileId,
  initialItem,
  originRect,
  cardKey,
  cardSlot,
  logoLang,
  onClose,
  onPlayWeb,
  onPlayNativeHost,
  onToggleWatchlist,
  onOpenTmdb,
  onPosterLogoPositionChanged,
  onMediaTitlesChanged,
  onToast,
  refreshToken,
}: DetailsModalProps) {
  const { locale, t } = useI18n();
  useBodyScrollLock();
  const sheetRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const phaseRef = useRef<MorphPhase>(originRect ? "collapsed" : "expanding");
  const pendingDetailRef = useRef<MediaDetail | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const [targetBox, setTargetBox] = useState<ExpandedModalBox>(() => getTargetBox());
  const [phase, setPhase] = useState<MorphPhase>(originRect ? "collapsed" : "expanding");
  const [collapseOrigin, setCollapseOrigin] = useState<RectBox | null>(null);
  const [hiResLoaded, setHiResLoaded] = useState(false);

  const [detail, setDetail] = useState<MediaDetail | null>(() =>
    initialItem ? buildInitialDetail(initialItem) : null,
  );
  const [seasonIdx, setSeasonIdx] = useState(0);
  const [showTrailer, setShowTrailer] = useState(false);
  const [nativeMenuOpen, setNativeMenuOpen] = useState(false);
  const [posterLightbox, setPosterLightbox] = useState(false);
  const [previewLogoLang, setPreviewLogoLang] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [editingTitles, setEditingTitles] = useState(false);
  const [origTitleDraft, setOrigTitleDraft] = useState("");
  const [titlesDraft, setTitlesDraft] = useState<Record<string, string>>({});
  const [newTitleLang, setNewTitleLang] = useState("en");
  const [newTitleVal, setNewTitleVal] = useState("");
  const [savingTitles, setSavingTitles] = useState(false);
  const [probedCodec, setProbedCodec] = useState<CodecInfo | null>(initialItem?.codecInfo ?? null);

  useEffect(() => {
    setPreviewLogoLang(null);
    setEditingTitles(false);
  }, [kind, id]);

  const activeLogoLang = previewLogoLang ?? logoLang ?? locale;

  useEffect(() => {
    setLogoError(false);
  }, [kind, id, activeLogoLang]);
  const [probedSubs, setProbedSubs] = useState<SubtitleTrack[] | null>(null);

  const applyDetail = useCallback((d: MediaDetail) => {
    setDetail(d);
    setProbedCodec(d.codecInfo);
    if (d.kind === "movie" && d.subtitles) setProbedSubs(d.subtitles);
    if (d.kind === "movie" && !d.codecInfo) {
      api
        .probeMedia("movie", d.id)
        .then((res) => {
          setProbedCodec(res.codec);
          setProbedSubs(res.subtitles);
        })
        .catch(() => {});
    }
    if (d.kind === "show" && d.nextEpisode) {
      const idx = d.seasons.findIndex((s) => s.seasonNumber === d.nextEpisode!.seasonNumber);
      if (idx >= 0) setSeasonIdx(idx);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api.getMediaDetail(kind, id, profileId);
      if (closingRef.current) return;
      if (phaseRef.current === "open") {
        applyDetail(d);
      } else {
        // Defer React re-render and probe until the GPU morph settles
        pendingDetailRef.current = d;
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("details.errorLoad"));
    }
  }, [kind, id, profileId, onToast, t, applyDetail]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  // Start GPU-composited expansion on the next frame without mutating layout properties
  useLayoutEffect(() => {
    phaseRef.current = originRect ? "collapsed" : "expanding";
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (closingRef.current) return;
        phaseRef.current = "expanding";
        setPhase("expanding");
      });
    });
    openTimerRef.current = window.setTimeout(() => {
      if (closingRef.current) return;
      phaseRef.current = "open";
      setPhase("open");
      if (pendingDetailRef.current) {
        const nextDetail = pendingDetailRef.current;
        pendingDetailRef.current = null;
        applyDetail(nextDetail);
      }
    }, 350);

    return () => {
      cancelAnimationFrame(raf);
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, [originRect, applyDetail]);

  // Recompute expanded box on viewport resize / device rotation
  useEffect(() => {
    const onResize = () => {
      if (closingRef.current) return;
      setTargetBox(getTargetBox());
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    phaseRef.current = "collapsing";
    if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
    setShowTrailer(false);
    setNativeMenuOpen(false);
    setPosterLightbox(false);

    if (sheetRef.current) {
      sheetRef.current.scrollTop = 0;
    }

    // Re-measure the original card slot in the DOM once to snap back accurately
    let returnRect: RectBox | null = originRect ?? null;
    if (cardKey) {
      const cardEl = document.querySelector(`[data-card-key="${cardKey}"]`);
      if (cardEl) {
        const r = cardEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          returnRect = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      }
    }

    setCollapseOrigin(returnRect);
    setPhase("collapsing");
    closeTimerRef.current = window.setTimeout(onClose, 290);
  }, [cardKey, originRect, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (posterLightbox) {
          setPosterLightbox(false);
          return;
        }
        requestClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose, posterLightbox]);

  const badge = detail ? formatMpaaBadge(detail.mpaa) : null;
  const displayTitle = detail ? resolveDisplayTitle(detail, locale) : "";
  const titleBadges = detail ? collectDistinctTitleBadges(detail) : [];
  const imdbUrl = detail ? buildImdbUrl(detail.imdbId) : null;
  const tmdbUrl = detail ? buildTmdbUrl(detail.kind, detail.tmdbId) : null;
  const rtUrl = detail ? buildRottenTomatoesUrl(detail.originalTitle || detail.title) : null;
  const rtPct = detail?.criticRating ? Math.round(detail.criticRating) : null;
  const allEpisodes = detail?.seasons.flatMap((s) => s.episodes) ?? [];
  const activeSeason = detail?.seasons[seasonIdx] ?? detail?.seasons[0] ?? null;

  const movieSubs = probedSubs ?? detail?.subtitles ?? [];
  const movieDefaultSub = movieSubs.find((s) => s.isDefault) ?? movieSubs[0] ?? null;

  const targetOwnerKind: OwnerKind = detail?.kind === "movie" ? "movie" : "episode";
  const targetOwnerId = detail
    ? detail.kind === "movie"
      ? detail.id
      : (detail.nextEpisode?.episodeId ?? allEpisodes[0]?.id ?? 0)
    : 0;
  const targetDefaultSubId =
    detail?.kind === "movie"
      ? movieDefaultSub?.id
      : allEpisodes.find((e) => e.id === targetOwnerId)?.subtitles?.find((s) => s.isDefault)?.id;

  const nativeLinks =
    detail && targetOwnerId > 0
      ? buildNativeLinks({
          origin: window.location.origin,
          ownerKind: targetOwnerKind,
          ownerId: targetOwnerId,
          title: detail.title,
          defaultSubId: targetDefaultSubId,
        })
      : null;

  const playEpisode = (ep: Episode) => {
    if (!detail) return;
    const idx = allEpisodes.findIndex((e) => e.id === ep.id);
    const next = idx >= 0 && idx + 1 < allEpisodes.length ? allEpisodes[idx + 1]! : null;
    const startSec = ep.progress && !ep.progress.completed ? ep.progress.positionSec : 0;
    onPlayWeb({
      mediaId: detail.id,
      mediaKind: "show",
      ownerKind: "episode",
      ownerId: ep.id,
      title: displayTitle,
      subtitle: `${t("common.seasonShort", { s: ep.seasonNumber, e: ep.episodeNumber })} — ${ep.title}`,
      startSec,
      subtitles: ep.subtitles ?? [],
      codecInfo: ep.codecInfo,
      nextEpisode: next ? { episode: next, showTitle: detail.title, allEpisodes } : null,
    });
  };

  const playMovieOrNext = () => {
    if (!detail) return;
    if (detail.kind === "movie") {
      const startSec = detail.progress && !detail.progress.completed ? detail.progress.positionSec : 0;
      onPlayWeb({
        mediaId: detail.id,
        mediaKind: "movie",
        ownerKind: "movie",
        ownerId: detail.id,
        title: displayTitle,
        subtitle: detail.year ? String(detail.year) : undefined,
        startSec,
        subtitles: movieSubs,
        codecInfo: probedCodec ?? detail.codecInfo,
      });
    } else if (allEpisodes.length > 0) {
      const epId = detail.nextEpisode?.episodeId ?? allEpisodes[0]!.id;
      const epIdx = allEpisodes.findIndex((e) => e.id === epId);
      playEpisode(allEpisodes[epIdx >= 0 ? epIdx : 0]!);
    }
  };

  const toggleWatched = async () => {
    if (!detail || !targetOwnerId) return;
    const currentlyDone =
      detail.kind === "movie"
        ? Boolean(detail.progress?.completed)
        : Boolean(allEpisodes.find((e) => e.id === targetOwnerId)?.progress?.completed);
    await api.markWatched(profileId, targetOwnerKind, targetOwnerId, !currentlyDone);
    onToast(!currentlyDone ? t("details.markedWatched") : t("details.unmarkedWatched"));
    await load();
  };

  const copyStreamUrl = async () => {
    if (!nativeLinks) return;
    try {
      await navigator.clipboard.writeText(nativeLinks.streamUrl);
      onToast(t("native.urlCopied"));
    } catch {
      onToast(nativeLinks.streamUrl);
    }
    setNativeMenuOpen(false);
  };

  const setCoverLogoPosition = async (pos: PosterLogoPosition) => {
    if (!detail || detail.posterLogoPosition === pos) return;
    const prevPos = detail.posterLogoPosition;
    setDetail((prev) => (prev ? { ...prev, posterLogoPosition: pos } : prev));
    try {
      await api.updatePosterLogoPosition(detail.kind, detail.id, pos);
      onPosterLogoPositionChanged?.(detail.kind, detail.id, pos);
      onToast(pos === "top" ? t("details.coverLogoUpdatedTop") : t("details.coverLogoUpdatedBottom"));
    } catch (err) {
      setDetail((prev) => (prev ? { ...prev, posterLogoPosition: prevPos } : prev));
      onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
    }
  };

  const openTitlesEditor = () => {
    if (!detail) return;
    setOrigTitleDraft(detail.originalTitle ?? "");
    setTitlesDraft({ ...(detail.localizedTitles ?? {}) });
    setNewTitleLang(locale === "en" ? "pt-BR" : "en");
    setNewTitleVal("");
    setEditingTitles(true);
  };

  const saveTitlesEditor = async () => {
    if (!detail) return;
    const merged: Record<string, string> = {};
    for (const [k, v] of Object.entries(titlesDraft)) {
      const clean = v.trim();
      if (clean) merged[k] = clean;
    }
    if (newTitleVal.trim()) {
      merged[newTitleLang] = newTitleVal.trim();
    }
    const cleanOrig = origTitleDraft.trim() || null;
    setSavingTitles(true);
    try {
      const res = await api.updateMediaTitles(detail.kind, detail.id, {
        originalTitle: cleanOrig,
        localizedTitles: merged,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              originalTitle: res.originalTitle,
              localizedTitles: res.localizedTitles,
            }
          : prev,
      );
      onMediaTitlesChanged?.(detail.kind, detail.id, {
        originalTitle: res.originalTitle,
        localizedTitles: res.localizedTitles,
      });
      setEditingTitles(false);
      setNewTitleVal("");
      onToast(t("details.titlesSaved"));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
    } finally {
      setSavingTitles(false);
    }
  };

  const activeCodec = probedCodec ?? detail?.codecInfo ?? null;
  const movieCompleted = detail?.kind === "movie" && Boolean(detail.progress?.completed);

  // Keep cached card image visible during morph; fade in high-res backdrop once open
  const isContentVisible = phase === "expanding" || phase === "open";
  const previewSlot: "poster" | "backdrop" | "landscape" | null = detail
    ? detail.hasBackdrop
      ? "backdrop"
      : detail.hasLandscape
        ? "landscape"
        : cardSlot === "backdrop" && detail.hasBackdrop
          ? "backdrop"
          : detail.hasPoster
            ? "poster"
            : null
    : null;
  const previewWidth = previewSlot === "poster" ? 360 : 480;
  const previewArtUrl = detail && previewSlot ? imageUrl(detail.kind, detail.id, previewSlot, previewWidth) : null;
  const hiResArtUrl =
    phase === "open" && detail
      ? detail.hasBackdrop
        ? imageUrl(detail.kind, detail.id, "backdrop", 1280)
        : detail.hasLandscape
          ? imageUrl(detail.kind, detail.id, "landscape", 1280)
          : null
      : null;

  const isMobileBox = window.innerWidth <= 720;
  const collapsedMorph = originRect ? computeCardMorphStyle(originRect, targetBox) : null;
  const reverseMorph = collapseOrigin ? computeCardMorphStyle(collapseOrigin, targetBox) : null;

  let sheetTransform: string | undefined;
  let sheetOpacity = 1;

  if (phase === "collapsed") {
    if (collapsedMorph) {
      sheetTransform = collapsedMorph.transform;
    } else {
      sheetTransform = "translate3d(0, 32px, 0) scale(0.96)";
      sheetOpacity = 0;
    }
  } else if (phase === "expanding") {
    sheetTransform = "translate3d(0, 0, 0) scale(1)";
  } else if (phase === "collapsing") {
    if (reverseMorph) {
      sheetTransform = reverseMorph.transform;
    } else {
      sheetTransform = "translate3d(0, 28px, 0) scale(0.96)";
      sheetOpacity = 0;
    }
  }

  return (
    <div
      className={`morph-backdrop ${isContentVisible ? "morph-backdrop--visible" : ""}`}
      onClick={requestClose}
    >
      <div
        ref={sheetRef}
        className={`morph-sheet morph-sheet--${phase}`}
        style={{
          left: `${targetBox.left}px`,
          top: `${targetBox.top}px`,
          width: `${targetBox.width}px`,
          height: `${targetBox.height}px`,
          borderRadius: isMobileBox
            ? `${targetBox.borderRadius}px ${targetBox.borderRadius}px 0 0`
            : `${targetBox.borderRadius}px`,
          transform: sheetTransform,
          opacity: sheetOpacity,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className={`modal-close morph-fade ${isContentVisible ? "morph-fade--in" : ""}`}
          onClick={requestClose}
          aria-label={t("common.close")}
        >
          <IconClose />
        </button>

        <div
          className="detail-hero"
          style={{ height: `${targetBox.heroHeight}px`, maxHeight: "none" }}
        >
          {showTrailer && detail?.trailerYoutubeId ? (
            <iframe
              className="detail-hero__iframe"
              src={`https://www.youtube.com/embed/${detail.trailerYoutubeId}?autoplay=1&rel=0`}
              allow="autoplay; encrypted-media; fullscreen"
              allowFullScreen
              title={`Trailer ${detail.title}`}
            />
          ) : (
            <>
              {previewArtUrl && (
                <img
                  className="detail-hero__img"
                  src={previewArtUrl}
                  alt={detail?.title ?? ""}
                  decoding="async"
                />
              )}
              {hiResArtUrl && hiResArtUrl !== previewArtUrl && (
                <img
                  className={`detail-hero__img detail-hero__img--hi ${hiResLoaded ? "detail-hero__img--hi-ready" : ""}`}
                  src={hiResArtUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  onLoad={() => setHiResLoaded(true)}
                />
              )}
              <div className={`detail-hero__vignette morph-fade ${isContentVisible ? "morph-fade--in" : ""}`} />
              {detail && (
                <div
                  className={`detail-hero__content morph-fade ${detail.hasPoster ? "detail-hero__content--with-poster" : ""} ${isContentVisible ? "morph-fade--in" : ""}`}
                >
                  {detail.hasPoster && (
                    <button
                      type="button"
                      className="detail-hero__poster-btn"
                      onClick={() => setPosterLightbox(true)}
                      title={t("details.viewPoster")}
                      aria-label={t("details.viewPoster")}
                    >
                      <img
                        className="detail-hero__poster"
                        src={imageUrl(detail.kind, detail.id, "poster", 500)}
                        alt={detail.title}
                        decoding="async"
                      />
                    </button>
                  )}
                  <div className="detail-hero__main">
                  {detail.hasLogo && !logoError ? (
                    <img
                      className="detail-hero__logo"
                      src={imageUrl(detail.kind, detail.id, "logo", 600, activeLogoLang)}
                      alt={detail.title}
                      onError={() => setLogoError(true)}
                    />
                  ) : (
                    <h2 className="detail-hero__title">{displayTitle}</h2>
                  )}
                  <div className="detail-actions detail-actions--desktop">
                    <div className="detail-actions__primary">
                      <button className="btn btn--play btn--detail-main" onClick={playMovieOrNext}>
                        <IconPlay />
                        {detail.kind === "show" && detail.nextEpisode
                          ? t("details.playEp", { s: detail.nextEpisode.seasonNumber, e: detail.nextEpisode.episodeNumber })
                          : detail.progress && !detail.progress.completed && detail.progress.positionSec > 5
                            ? t("common.resume")
                            : t("common.watch")}
                      </button>

                      {nativeLinks && (
                        <div className="dropdown">
                          <button
                            className="btn btn--secondary btn--detail-sec"
                            onClick={() => setNativeMenuOpen((o) => !o)}
                          >
                            <IconExternal size={15} /> {t("common.nativePlayer")}
                          </button>
                          {nativeMenuOpen && (
                            <div className="dropdown-menu">
                              <button
                                className="dropdown-item"
                                onClick={() => {
                                  setNativeMenuOpen(false);
                                  onPlayNativeHost(targetOwnerKind, targetOwnerId, detail.title, targetDefaultSubId);
                                }}
                              >
                                <span>{t("native.openOnPc")}</span>
                                <small>Windows / MPV / VLC</small>
                              </button>
                              <a className="dropdown-item" href={nativeLinks.androidIntentUrl} onClick={() => setNativeMenuOpen(false)}>
                                <span>{t("native.openAndroid")}</span>
                                <small>VLC / MX / Nova</small>
                              </a>
                              <a className="dropdown-item" href={nativeLinks.vlcUrl} onClick={() => setNativeMenuOpen(false)}>
                                <span>{t("native.openVlc")}</span>
                                <small>vlc://</small>
                              </a>
                              <a className="dropdown-item" href={nativeLinks.infuseUrl} onClick={() => setNativeMenuOpen(false)}>
                                <span>{t("native.openInfuse")}</span>
                                <small>infuse://</small>
                              </a>
                              <a className="dropdown-item" href={nativeLinks.m3uUrl} onClick={() => setNativeMenuOpen(false)}>
                                <span>{t("native.downloadM3u")}</span>
                                <small>LAN</small>
                              </a>
                              <button className="dropdown-item" onClick={copyStreamUrl}>
                                <span>{t("native.copyUrl")}</span>
                                <small>HTTP 206</small>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {detail.trailerYoutubeId && (
                        <button className="btn btn--ghost btn--detail-sec" onClick={() => setShowTrailer(true)}>
                          {t("details.trailer")}
                        </button>
                      )}
                    </div>

                    <div className="detail-actions__toggles">
                      <button
                        className={`icon-btn detail-circle-btn ${detail.inWatchlist ? "icon-btn--active" : ""}`}
                        title={detail.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
                        aria-label={detail.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
                        onClick={async () => {
                          await onToggleWatchlist(detail.id);
                          await load();
                        }}
                      >
                        {detail.inWatchlist ? <IconCheck size={18} /> : <IconPlus size={18} />}
                      </button>

                      {targetOwnerId > 0 && (
                        <button
                          className={`icon-btn detail-circle-btn ${movieCompleted ? "icon-btn--watched" : ""}`}
                          onClick={toggleWatched}
                          title={movieCompleted ? t("details.watched") : t("details.markWatched")}
                          aria-label={movieCompleted ? t("details.watched") : t("details.markWatched")}
                        >
                          <IconEye size={18} />
                        </button>
                      )}
                    </div>
                  </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className={`detail-body morph-body ${isContentVisible ? "morph-body--in" : ""}`}>
          {detail && (
            <>
              <div className={`detail-mobile-header ${showTrailer ? "detail-mobile-header--trailer" : ""}`}>
                {detail.hasPoster && (
                  <button
                    type="button"
                    className="detail-hero__poster-btn detail-mobile-header__poster"
                    onClick={() => setPosterLightbox(true)}
                    title={t("details.viewPoster")}
                    aria-label={t("details.viewPoster")}
                  >
                    <img
                      className="detail-hero__poster"
                      src={imageUrl(detail.kind, detail.id, "poster", 500)}
                      alt={detail.title}
                      decoding="async"
                    />
                  </button>
                )}
                <div className="detail-mobile-header__info">
                  {detail.hasLogo && !logoError ? (
                    <img
                      className="detail-mobile-header__logo"
                      src={imageUrl(detail.kind, detail.id, "logo", 600, activeLogoLang)}
                      alt={detail.title}
                      onError={() => setLogoError(true)}
                    />
                  ) : (
                    <h2 className="detail-mobile-header__title">{displayTitle}</h2>
                  )}
                  <div className="detail-facts">
                    {detail.year && <span>{detail.year}</span>}
                    {badge && (
                      <span className="mpaa-badge" style={{ background: badge.bg, borderColor: badge.border, color: badge.fg }}>
                        {badge.label}
                      </span>
                    )}
                    {detail.runtimeMin ? <span>{formatDurationMin(detail.runtimeMin)}</span> : null}
                    {detail.kind === "show" && detail.seasons.length > 0 && (
                      <span>{t("common.season", { n: detail.seasons.length })}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="detail-actions--mobile">
                <button className="btn btn--play" onClick={playMovieOrNext}>
                  <IconPlay />
                  {detail.kind === "show" && detail.nextEpisode
                    ? t("details.playEp", { s: detail.nextEpisode.seasonNumber, e: detail.nextEpisode.episodeNumber })
                    : detail.progress && !detail.progress.completed && detail.progress.positionSec > 5
                      ? t("common.resume")
                      : t("common.watch")}
                </button>
                <div className="detail-mobile-secondary">
                  {nativeLinks && (
                    <button
                      className="btn btn--secondary btn--sm"
                      style={{ flex: 1 }}
                      onClick={() => onPlayNativeHost(targetOwnerKind, targetOwnerId, detail.title, targetDefaultSubId)}
                    >
                      <IconExternal size={14} /> {t("common.nativePlayer")}
                    </button>
                  )}
                  {detail.trailerYoutubeId && (
                    <button className="btn btn--ghost btn--sm" onClick={() => setShowTrailer(true)}>
                      {t("details.trailer")}
                    </button>
                  )}
                  <button
                    className={`icon-btn detail-mobile-icon-btn ${detail.inWatchlist ? "icon-btn--active" : ""}`}
                    title={detail.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
                    aria-label={detail.inWatchlist ? t("common.removeFromList") : t("common.addToList")}
                    onClick={async () => {
                      await onToggleWatchlist(detail.id);
                      await load();
                    }}
                  >
                    {detail.inWatchlist ? <IconCheck size={17} /> : <IconPlus size={17} />}
                  </button>
                  {targetOwnerId > 0 && (
                    <button
                      className={`icon-btn detail-mobile-icon-btn ${movieCompleted ? "icon-btn--watched" : ""}`}
                      onClick={toggleWatched}
                      title={movieCompleted ? t("details.watched") : t("details.markWatched")}
                      aria-label={movieCompleted ? t("details.watched") : t("details.markWatched")}
                    >
                      <IconEye size={17} />
                    </button>
                  )}
                </div>
              </div>

              <div className="detail-grid">
                <div>
                  <div className="detail-meta">
                    <div className="detail-ratings">
                    {(detail.imdbRating || imdbUrl) &&
                      (imdbUrl ? (
                        <a
                          className="rating-pill rating-pill--imdb"
                          href={imdbUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t("details.openImdb")}
                        >
                          <LogoImdb height={16} />
                          {detail.imdbRating ? <strong>{detail.imdbRating.toFixed(1)}</strong> : null}
                          {detail.imdbVotes ? (
                            <small className="rating-pill__votes">
                              ({formatVoteCount(detail.imdbVotes)})
                            </small>
                          ) : null}
                        </a>
                      ) : (
                        <span className="rating-pill rating-pill--imdb">
                          <LogoImdb height={16} />
                          <strong>{detail.imdbRating!.toFixed(1)}</strong>
                          {detail.imdbVotes ? (
                            <small className="rating-pill__votes">
                              ({formatVoteCount(detail.imdbVotes)})
                            </small>
                          ) : null}
                        </span>
                      ))}
                    {(detail.rating || tmdbUrl) &&
                      (tmdbUrl ? (
                        <a
                          className="rating-pill rating-pill--tmdb"
                          href={tmdbUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t("details.openTmdb")}
                        >
                          <LogoTmdb height={10} />
                          {detail.rating ? <strong>{detail.rating.toFixed(1)}</strong> : null}
                        </a>
                      ) : (
                        <span className="rating-pill rating-pill--tmdb">
                          <LogoTmdb height={10} />
                          <strong>{detail.rating!.toFixed(1)}</strong>
                        </span>
                      ))}
                    {rtPct !== null &&
                      (rtUrl ? (
                        <a
                          className={`rating-pill ${rtPct >= 60 ? "rating-pill--rt-fresh" : "rating-pill--rt-rotten"}`}
                          href={rtUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t("details.openRottenTomatoes")}
                        >
                          <LogoRottenTomatoes fresh={rtPct >= 60} height={15} />
                          <strong>{rtPct}%</strong>
                        </a>
                      ) : (
                        <span
                          className={`rating-pill ${rtPct >= 60 ? "rating-pill--rt-fresh" : "rating-pill--rt-rotten"}`}
                        >
                          <LogoRottenTomatoes fresh={rtPct >= 60} height={15} />
                          <strong>{rtPct}%</strong>
                        </span>
                      ))}
                    </div>
                    <div className="detail-facts detail-facts--desktop">
                    {detail.year && <span>{detail.year}</span>}
                    {badge && (
                      <span className="mpaa-badge" style={{ background: badge.bg, borderColor: badge.border, color: badge.fg }}>
                        {badge.label}
                      </span>
                    )}
                    {detail.runtimeMin ? <span>{formatDurationMin(detail.runtimeMin)}</span> : null}
                    {detail.kind === "show" && detail.seasons.length > 0 && (
                      <span>{t("common.season", { n: detail.seasons.length })}</span>
                    )}
                    </div>
                  </div>

                  {detail.tagline && (
                    <p style={{ fontStyle: "italic", color: "var(--text-secondary)", margin: "0 0 8px" }}>
                      “{detail.tagline}”
                    </p>
                  )}

                  <p className="detail-plot">
                    {detail.plot || t("details.missingMetaBadge")}
                  </p>

                  {activeCodec && (
                    <div className="tech-badges">
                      {activeCodec.video && (
                        <>
                          <span className="tech-badge">{activeCodec.video.resolutionLabel}</span>
                          <span className="tech-badge">
                            {activeCodec.video.codec.toUpperCase()}
                            {activeCodec.video.bitDepth ? ` ${activeCodec.video.bitDepth}-bit` : ""}
                          </span>
                        </>
                      )}
                      {activeCodec.audioTracks[0] && (
                        <span className={`tech-badge ${activeCodec.needsAudioCompat ? "tech-badge--warn" : ""}`}>
                          {activeCodec.audioTracks[0].codec.toUpperCase()}{" "}
                          {activeCodec.audioTracks[0].channels === 6 ? "5.1" : `${activeCodec.audioTracks[0].channels}.0`}
                          {activeCodec.needsAudioCompat ? ` • ${t("details.audioCompat")}` : ` • ${t("details.directPlay")}`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <aside className="detail-side">
                  {titleBadges.length > 0 && (
                    <div className="detail-titles">
                      <span>{t("details.titlesByLang")}:</span>
                      <div className="detail-titles__list">
                        {titleBadges.map((tb) => (
                          <div key={tb.code} className="detail-titles__item">
                            <code className="detail-titles__code">{tb.code === "original" ? "ORIG" : tb.code}</code>
                            <span className="detail-titles__val">{tb.value}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {editingTitles && (
                    <div className="titles-editor">
                      <div className="titles-editor__row">
                        <code className="detail-titles__code">ORIG</code>
                        <input
                          value={origTitleDraft}
                          onChange={(e) => setOrigTitleDraft(e.target.value)}
                          placeholder={t("details.originalTitle")}
                        />
                      </div>
                      {Object.entries(titlesDraft).map(([code, val]) => (
                        <div key={code} className="titles-editor__row">
                          <code className="detail-titles__code">{code}</code>
                          <input
                            value={val}
                            onChange={(e) =>
                              setTitlesDraft((prev) => ({ ...prev, [code]: e.target.value }))
                            }
                            placeholder={t("details.titlePlaceholder")}
                          />
                          <button
                            type="button"
                            className="titles-editor__del"
                            aria-label={t("common.delete")}
                            onClick={() =>
                              setTitlesDraft((prev) => {
                                const next = { ...prev };
                                delete next[code];
                                return next;
                              })
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <div className="titles-editor__add">
                        <select
                          value={newTitleLang}
                          onChange={(e) => setNewTitleLang(e.target.value)}
                          aria-label={t("details.addLangTitle")}
                        >
                          {WORLD_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.code} — {l.label}
                            </option>
                          ))}
                        </select>
                        <input
                          value={newTitleVal}
                          onChange={(e) => setNewTitleVal(e.target.value)}
                          placeholder={t("details.titlePlaceholder")}
                        />
                      </div>
                      <div className="titles-editor__actions">
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setEditingTitles(false)}
                        >
                          {t("common.cancel")}
                        </button>
                        <button
                          type="button"
                          className="btn btn--accent btn--sm"
                          disabled={savingTitles}
                          onClick={() => void saveTitlesEditor()}
                        >
                          {savingTitles ? t("common.saving") : t("common.save")}
                        </button>
                      </div>
                    </div>
                  )}
                  {detail.cast.length > 0 && (
                    <p><span>{t("details.cast")}:</span> {detail.cast.slice(0, 6).map((c) => c.name).join(", ")}</p>
                  )}
                  {detail.directors.length > 0 && (
                    <p><span>{t("details.director")}:</span> {detail.directors.join(", ")}</p>
                  )}
                  {detail.genres.length > 0 && (
                    <p><span>{t("details.genres")}:</span> {detail.genres.join(", ")}</p>
                  )}
                  {detail.studios.length > 0 && (
                    <p><span>{t("details.studio")}:</span> {detail.studios.slice(0, 3).join(", ")}</p>
                  )}
                  {detail.hasLogo && (
                    <div className="logo-lang-row">
                      <span>{t("details.coverLogoPos")}:</span>
                      <div className="logo-lang-pills">
                        <button
                          type="button"
                          className={`logo-lang-pill ${detail.posterLogoPosition === "top" ? "logo-lang-pill--active" : ""}`}
                          onClick={() => void setCoverLogoPosition("top")}
                        >
                          {t("details.logoPosTop")}
                        </button>
                        <button
                          type="button"
                          className={`logo-lang-pill ${detail.posterLogoPosition !== "top" ? "logo-lang-pill--active" : ""}`}
                          onClick={() => void setCoverLogoPosition("bottom")}
                        >
                          {t("details.logoPosBottom")}
                        </button>
                      </div>
                    </div>
                  )}
                  {(detail.availableLogoLangs?.length ?? 0) > 1 && (
                    <div className="logo-lang-row">
                      <span>{t("details.logoLangs")}:</span>
                      <div className="logo-lang-pills">
                        {detail.availableLogoLangs!.map((code) => {
                          const isSelected =
                            previewLogoLang === code ||
                            (!previewLogoLang &&
                              activeLogoLang.toLowerCase().startsWith(code.split("-")[0]!.toLowerCase()));
                          return (
                            <button
                              key={code}
                              type="button"
                              className={`logo-lang-pill ${isSelected ? "logo-lang-pill--active" : ""}`}
                              onClick={() => setPreviewLogoLang(code)}
                            >
                              {code.toUpperCase()}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="detail-side-actions">
                    <button
                      type="button"
                      className="detail-meta-action"
                      onClick={() => (editingTitles ? setEditingTitles(false) : openTitlesEditor())}
                    >
                      <span>{t("details.editTitles")}</span>
                    </button>
                    <button
                      type="button"
                      className="detail-meta-action"
                      onClick={() => onOpenTmdb(detail)}
                      title={t("details.identifyTmdbTitle")}
                    >
                      <IconSearch size={13} />
                      <span>{t("details.identifyMeta")}</span>
                    </button>
                  </div>
                </aside>
              </div>

              {phase === "open" && detail.kind === "show" && activeSeason && (
                <section className="episodes-section">
                  <div className="episodes-header">
                    <h3>{t("details.seasonsAndEpisodes")}</h3>
                    {detail.seasons.length > 1 && (
                      <select
                        className="select-ctrl"
                        value={seasonIdx}
                        onChange={(e) => setSeasonIdx(Number(e.target.value))}
                      >
                        {detail.seasons.map((s, idx) => (
                          <option key={s.id} value={idx}>
                            {s.title} ({s.episodes.length} eps)
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    {activeSeason.episodes.map((ep) => {
                      const pct = ep.progress
                        ? ep.progress.completed
                          ? 100
                          : progressPercent(ep.progress.positionSec, ep.progress.durationSec)
                        : 0;
                      const epSubId = ep.subtitles?.find((s) => s.isDefault)?.id ?? ep.subtitles?.[0]?.id ?? null;

                      return (
                        <div key={ep.id} className="episode-row">
                          <div className="episode-num">{ep.episodeNumber}</div>
                          <div className="episode-thumb" onClick={() => playEpisode(ep)}>
                            <img
                              src={
                                ep.hasThumb
                                  ? imageUrl("episode", ep.id, "thumb", 320)
                                  : imageUrl("show", detail.id, detail.hasLandscape ? "landscape" : "backdrop", 320)
                              }
                              alt={ep.title}
                              loading="lazy"
                            />
                            {pct > 0 && (
                              <div className="card-progress">
                                <div className="card-progress__bar" style={{ width: `${pct}%` }} />
                              </div>
                            )}
                          </div>
                          <div className="episode-info">
                            <h4>
                              {ep.title}{" "}
                              {ep.runtimeMin ? (
                                <small style={{ color: "var(--text-muted)", fontWeight: 500 }}>
                                  • {ep.runtimeMin} min
                                </small>
                              ) : null}
                            </h4>
                            <p>{ep.plot || ""}</p>
                          </div>
                          <div className="episode-actions">
                            <button
                              className="mini-btn mini-btn--play"
                              title={t("common.watch")}
                              onClick={() => playEpisode(ep)}
                            >
                              <IconPlay size={14} />
                            </button>
                            <button
                              className="mini-btn"
                              title={t("native.title")}
                              onClick={() => onPlayNativeHost("episode", ep.id, `${detail.title} - ${ep.title}`, epSubId)}
                            >
                              <IconExternal size={14} />
                            </button>
                            <button
                              className="mini-btn"
                              title={ep.progress?.completed ? t("details.unmarkedWatched") : t("details.markWatched")}
                              style={ep.progress?.completed ? { borderColor: "var(--match)", color: "var(--match)" } : undefined}
                              onClick={async () => {
                                await api.markWatched(profileId, "episode", ep.id, !ep.progress?.completed);
                                await load();
                              }}
                            >
                              <IconCheck size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {posterLightbox && detail?.hasPoster && (
        <div
          className="poster-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={detail.title}
          onClick={(e) => {
            e.stopPropagation();
            setPosterLightbox(false);
          }}
        >
          <button
            type="button"
            className="modal-close"
            style={{ position: "fixed", top: "calc(18px + var(--sat))", right: "calc(18px + var(--sar))" }}
            onClick={(e) => {
              e.stopPropagation();
              setPosterLightbox(false);
            }}
            aria-label={t("common.close")}
          >
            <IconClose />
          </button>
          <img
            className="poster-lightbox__img"
            src={imageUrl(detail.kind, detail.id, "poster", 1000)}
            alt={detail.title}
            decoding="async"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
