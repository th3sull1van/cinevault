/**
 * @module web/src/App
 * Main CineVault shell: profiles, Home/Movies/TV Shows/My List/Search navigation,
 * lightweight scan/TMDB status polling, modals, and cinema player.
 */

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type {
  AuthStatus,
  ContinueWatchingItem,
  HomeData,
  MediaDetail,
  MediaItem,
  MediaKind,
  OwnerKind,
  PosterLogoPosition,
  Profile,
  ScanStatus,
  SubtitlePrefs,
  TmdbStatus,
} from "../../shared/types";
import { api, setImageCacheVersion, setUnauthorizedHandler } from "./api";
import { CatalogGrid } from "./components/CatalogGrid";
import { DetailsModal, type PlayRequest } from "./components/DetailsModal";
import { HeroBillboard } from "./components/HeroBillboard";
import { ContinueCard, MediaCard, type CardOpenMeta } from "./components/MediaCard";
import { MediaRow } from "./components/MediaRow";
import { Navbar, type NavTab } from "./components/Navbar";
import { NativePlayerSheet, type NativeSheetTarget } from "./components/NativePlayerSheet";
import { ProfileGate } from "./components/ProfileGate";
import { HomeSkeleton } from "./components/ui";
import { WebPlayer } from "./components/WebPlayer";

const LoginGate = lazy(() => import("./components/LoginGate"));
const SettingsModal = lazy(() => import("./components/SettingsModal"));
const TmdbIdentifyModal = lazy(() => import("./components/TmdbIdentifyModal"));
import { useI18n } from "./i18n";
import {
  readCleanArtPref,
  readLogoLangPref,
  resolveEffectiveLogoLang,
  saveCleanArtPref,
  saveLogoLangPref,
} from "./lib/artwork";
import { isLocalHostClient } from "./lib/nativeLinks";
import type { RectBox } from "./lib/motion";
import { resolveDisplayTitle } from "./lib/titles";

const ACTIVE_PROFILE_KEY = "cinevault.activeProfileId";

export function App() {
  const { locale, t } = useI18n();
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfile, setActiveProfile] = useState<Profile | null>(null);
  const [booted, setBooted] = useState(false);

  const [tab, setTab] = useState<NavTab>("home");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGenre, setSelectedGenre] = useState("");
  const [sort, setSort] = useState<"recent" | "title" | "rating" | "year">("recent");

  const [homeData, setHomeData] = useState<HomeData | null>(null);
  const [catalogItems, setCatalogItems] = useState<MediaItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const catalogReqIdRef = useRef(0);

  const [detailTarget, setDetailTarget] = useState<{
    kind: MediaKind;
    id: number;
    initialItem?: MediaItem | null;
    originRect?: RectBox | null;
    cardKey?: string | null;
    cardSlot?: "landscape" | "backdrop" | "poster";
  } | null>(null);
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [tmdbTarget, setTmdbTarget] = useState<MediaDetail | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cleanArt, setCleanArt] = useState<boolean>(() => readCleanArtPref());
  const [logoLangPref, setLogoLangPref] = useState<string>(() => readLogoLangPref());
  const [, setArtVersion] = useState<number>(0);
  const effectiveLogoLang = resolveEffectiveLogoLang(logoLangPref, locale);
  const [playRequest, setPlayRequest] = useState<PlayRequest | null>(null);
  const [nativeSheet, setNativeSheet] = useState<NativeSheetTarget | null>(null);

  const [scanStatus, setScanStatus] = useState<ScanStatus | null>(null);
  const [tmdbStatus, setTmdbStatus] = useState<TmdbStatus | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const loadProfiles = useCallback(async () => {
    const list = await api.listProfiles();
    setProfiles(list);
    setActiveProfile((curr) => {
      if (curr) {
        const updated = list.find((p) => p.id === curr.id);
        if (updated) return updated;
      }
      return null;
    });
    return list;
  }, []);

  const loadAppData = useCallback(async () => {
    void api
      .systemInfo()
      .then((sys) => {
        setImageCacheVersion(sys.imageCacheVersion);
        setArtVersion(sys.imageCacheVersion);
      })
      .catch(() => {});
    const list = await loadProfiles();
    const savedId = Number(localStorage.getItem(ACTIVE_PROFILE_KEY) || "0");
    if (savedId) {
      const found = list.find((p) => p.id === savedId);
      if (found) setActiveProfile(found);
    }
  }, [loadProfiles]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthStatus((prev) =>
        prev?.enabled ? { ...prev, authenticated: false, username: null } : prev,
      );
      setActiveProfile(null);
      setDetailTarget(null);
      setSettingsOpen(false);
      setPlayRequest(null);
      setNativeSheet(null);
      setTmdbTarget(null);
      showToast(t("auth.sessionExpired"));
    });
    return () => setUnauthorizedHandler(null);
  }, [showToast, t]);

  useEffect(() => {
    let cancelled = false;
    api
      .authStatus()
      .then(async (status) => {
        if (cancelled) return;
        setAuthStatus(status);
        if (!status.enabled || status.authenticated) {
          await loadAppData();
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthStatus({ enabled: false, configured: false, authenticated: true, username: null });
        }
      })
      .finally(() => {
        if (!cancelled) setBooted(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loadAppData]);

  const handleAuthenticated = useCallback(
    (username: string) => {
      setAuthStatus({ enabled: true, configured: true, authenticated: true, username });
      void loadAppData();
    },
    [loadAppData],
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // clear client state regardless
    }
    setActiveProfile(null);
    setHomeData(null);
    setCatalogItems([]);
    setDetailTarget(null);
    setTmdbTarget(null);
    setSettingsOpen(false);
    setPlayRequest(null);
    setNativeSheet(null);
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, username: null } : prev,
    );
    showToast(t("auth.signedOut"));
  }, [showToast, t]);

  const loadHome = useCallback(async () => {
    if (!activeProfile) return;
    const data = await api.getHome(activeProfile.id);
    setHomeData(data);
  }, [activeProfile]);

  const loadCatalog = useCallback(async () => {
    if (!activeProfile) return;
    if (tab === "home" && !searchQuery.trim()) return;
    const reqId = ++catalogReqIdRef.current;
    setCatalogLoading(true);
    try {
      const list = await api.queryLibrary({
        profileId: activeProfile.id,
        kind: searchQuery.trim() ? undefined : tab === "movies" ? "movie" : tab === "shows" ? "show" : undefined,
        watchlist: !searchQuery.trim() && tab === "watchlist",
        genre: selectedGenre || undefined,
        q: searchQuery.trim() || undefined,
        sort,
      });
      if (catalogReqIdRef.current !== reqId) return;
      setCatalogItems(list);
    } catch (err) {
      if (catalogReqIdRef.current !== reqId) return;
      showToast(err instanceof Error ? err.message : t("common.errorGeneric"));
    } finally {
      if (catalogReqIdRef.current === reqId) setCatalogLoading(false);
    }
  }, [activeProfile, tab, searchQuery, selectedGenre, sort, showToast, t]);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadCatalog();
    }, searchQuery ? 180 : 0);
    return () => window.clearTimeout(id);
  }, [loadCatalog, searchQuery]);

  // Lightweight scan/TMDB status polling (2s when active, 10s when idle)
  useEffect(() => {
    if (!authStatus || (authStatus.enabled && !authStatus.authenticated)) return;
    let timer: number;
    let cancelled = false;
    let wasScanning = false;

    const tick = async () => {
      try {
        const [sc, tm] = await Promise.all([api.scanStatus(), api.tmdbStatus()]);
        if (cancelled) return;
        setScanStatus(sc);
        setTmdbStatus(tm);
        if (wasScanning && !sc.running) {
          void api
            .systemInfo()
            .then((sys) => {
              setImageCacheVersion(sys.imageCacheVersion);
              setArtVersion(sys.imageCacheVersion);
            })
            .catch(() => {});
          void loadHome();
          void loadCatalog();
        }
        wasScanning = sc.running || tm.running;
        timer = window.setTimeout(tick, sc.running || tm.running ? 2000 : 10000);
      } catch {
        timer = window.setTimeout(tick, 10000);
      }
    };
    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authStatus?.enabled, authStatus?.authenticated, loadHome, loadCatalog]);

  const selectProfile = (p: Profile) => {
    localStorage.setItem(ACTIVE_PROFILE_KEY, String(p.id));
    setActiveProfile(p);
  };

  const handleCleanArtChange = useCallback((next: boolean) => {
    setCleanArt(next);
    saveCleanArtPref(next);
  }, []);

  const handleLogoLangPrefChange = useCallback((next: string) => {
    setLogoLangPref(next);
    saveLogoLangPref(next);
  }, []);

  const handlePosterLogoPositionChanged = useCallback(
    (kind: MediaKind, id: number, pos: PosterLogoPosition) => {
      const patchItem = (item: MediaItem) =>
        item.kind === kind && item.id === id ? { ...item, posterLogoPosition: pos } : item;
      setHomeData((prev) =>
        prev
          ? {
              ...prev,
              heroItems: prev.heroItems.map(patchItem),
              watchlist: prev.watchlist.map(patchItem),
              rows: prev.rows.map((r) => ({ ...r, items: r.items.map(patchItem) })),
            }
          : prev,
      );
      setCatalogItems((prev) => prev.map(patchItem));
      setDetailTarget((prev) =>
        prev && prev.kind === kind && prev.id === id && prev.initialItem
          ? { ...prev, initialItem: { ...prev.initialItem, posterLogoPosition: pos } }
          : prev,
      );
    },
    [],
  );

  const handleMediaTitlesChanged = useCallback(
    (
      kind: MediaKind,
      id: number,
      payload: { originalTitle: string | null; localizedTitles: Record<string, string> },
    ) => {
      const patchItem = (item: MediaItem) =>
        item.kind === kind && item.id === id
          ? {
              ...item,
              originalTitle: payload.originalTitle,
              localizedTitles: payload.localizedTitles,
            }
          : item;
      setHomeData((prev) =>
        prev
          ? {
              ...prev,
              heroItems: prev.heroItems.map(patchItem),
              watchlist: prev.watchlist.map(patchItem),
              continueWatching: prev.continueWatching.map((c) =>
                c.kind === kind && c.mediaId === id
                  ? { ...c, localizedTitles: payload.localizedTitles }
                  : c,
              ),
              rows: prev.rows.map((r) => ({ ...r, items: r.items.map(patchItem) })),
            }
          : prev,
      );
      setCatalogItems((prev) => prev.map(patchItem));
      setDetailTarget((prev) =>
        prev && prev.kind === kind && prev.id === id && prev.initialItem
          ? {
              ...prev,
              initialItem: {
                ...prev.initialItem,
                originalTitle: payload.originalTitle,
                localizedTitles: payload.localizedTitles,
              },
            }
          : prev,
      );
    },
    [],
  );

  const handleMediaDeleted = useCallback(
    (kind: MediaKind, id: number) => {
      const keepItem = (item: MediaItem) => !(item.kind === kind && item.id === id);
      setHomeData((prev) =>
        prev
          ? {
              ...prev,
              heroItems: prev.heroItems.filter(keepItem),
              watchlist: prev.watchlist.filter(keepItem),
              continueWatching: prev.continueWatching.filter(
                (c) => !(c.kind === kind && c.mediaId === id),
              ),
              rows: prev.rows
                .map((r) => ({ ...r, items: r.items.filter(keepItem) }))
                .filter((r) => r.items.length > 0),
            }
          : prev,
      );
      setCatalogItems((prev) => prev.filter(keepItem));
      setTmdbTarget((prev) => (prev && prev.kind === kind && prev.id === id ? null : prev));
      void loadHome();
      void loadCatalog();
    },
    [loadHome, loadCatalog],
  );

  const handleToggleWatchlist = useCallback(
    async (itemOrId: MediaItem | number) => {
      if (!activeProfile) return;
      const mediaId = typeof itemOrId === "number" ? itemOrId : itemOrId.id;
      const res = await api.toggleWatchlist(activeProfile.id, mediaId);
      showToast(res.inWatchlist ? t("details.addedToList") : t("details.removedFromList"));
      void loadHome();
      void loadCatalog();
    },
    [activeProfile, loadHome, loadCatalog, showToast],
  );

  const handleOpenMediaDetails = useCallback((item: MediaItem, meta?: CardOpenMeta) => {
    setDetailTarget({
      kind: item.kind,
      id: item.id,
      initialItem: meta?.initialItem ?? item,
      originRect: meta?.originRect,
      cardKey: meta?.cardKey,
      cardSlot: meta?.cardSlot,
    });
  }, []);

  const handleOpenContinueDetails = useCallback(
    (kind: MediaKind, id: number, meta?: CardOpenMeta) => {
      setDetailTarget({
        kind,
        id,
        originRect: meta?.originRect,
        cardKey: meta?.cardKey,
        cardSlot: meta?.cardSlot,
      });
    },
    [],
  );

  const handleRemoveContinue = useCallback(
    async (e: ContinueWatchingItem) => {
      if (!activeProfile) return;
      await api.removeProgress(activeProfile.id, e.ownerKind, e.ownerId);
      void loadHome();
    },
    [activeProfile, loadHome],
  );

  const handlePlayNativeHost = useCallback(
    async (ownerKind: OwnerKind, ownerId: number, title: string, defaultSubId?: number | null) => {
      if (!isLocalHostClient()) {
        setNativeSheet({ ownerKind, ownerId, title, defaultSubId });
        return;
      }
      try {
        await api.playNativeHost(ownerKind, ownerId);
        showToast(t("native.launching"));
      } catch (err) {
        showToast(err instanceof Error ? err.message : t("details.nativeLaunchError"));
      }
    },
    [showToast],
  );

  const handlePlayItem = useCallback(
    async (item: MediaItem, mode: "default" | "native" = "default") => {
      if (!activeProfile) return;
      const useNative = mode === "native" || (mode === "default" && activeProfile.defaultPlayer === "native");
      const detail = await api.getMediaDetail(item.kind, item.id, activeProfile.id);
      const displayTitle = resolveDisplayTitle(detail, locale);

      if (detail.kind === "movie") {
        const defaultSubId = detail.subtitles.find((s) => s.isDefault)?.id ?? detail.subtitles[0]?.id ?? null;
        if (useNative) {
          void handlePlayNativeHost("movie", detail.id, displayTitle, defaultSubId);
          return;
        }
        setPlayRequest({
          mediaId: detail.id,
          mediaKind: "movie",
          ownerKind: "movie",
          ownerId: detail.id,
          title: displayTitle,
          subtitle: detail.year ? String(detail.year) : undefined,
          startSec: detail.progress && !detail.progress.completed ? detail.progress.positionSec : 0,
          subtitles: detail.subtitles,
          codecInfo: detail.codecInfo,
        });
      } else {
        const allEps = detail.seasons.flatMap((s) => s.episodes);
        if (allEps.length === 0) {
          showToast(t("catalog.emptyDefault"));
          return;
        }
        const epId = detail.nextEpisode?.episodeId ?? allEps[0]!.id;
        const idx = allEps.findIndex((e) => e.id === epId);
        const ep = allEps[idx >= 0 ? idx : 0]!;
        if (useNative) {
          void handlePlayNativeHost("episode", ep.id, `${displayTitle} - ${ep.title}`);
          return;
        }
        const next = idx >= 0 && idx + 1 < allEps.length ? allEps[idx + 1]! : null;
        setPlayRequest({
          mediaId: detail.id,
          mediaKind: "show",
          ownerKind: "episode",
          ownerId: ep.id,
          title: displayTitle,
          subtitle: `${t("common.seasonShort", { s: ep.seasonNumber, e: ep.episodeNumber })} — ${ep.title}`,
          startSec: ep.progress && !ep.progress.completed ? ep.progress.positionSec : 0,
          subtitles: ep.subtitles ?? [],
          codecInfo: ep.codecInfo,
          nextEpisode: next ? { episode: next, showTitle: displayTitle, allEpisodes: allEps } : null,
        });
      }
    },
    [activeProfile, handlePlayNativeHost, showToast, locale, t],
  );

  const handleResumeContinue = useCallback(
    async (entry: ContinueWatchingItem) => {
      if (!activeProfile) return;
      if (activeProfile.defaultPlayer === "native") {
        void handlePlayNativeHost(entry.ownerKind, entry.ownerId, entry.title);
        return;
      }
      const detail = await api.getMediaDetail(entry.kind, entry.mediaId, activeProfile.id);
      const displayTitle = resolveDisplayTitle(detail, locale);
      if (entry.ownerKind === "movie") {
        setPlayRequest({
          mediaId: detail.id,
          mediaKind: "movie",
          ownerKind: "movie",
          ownerId: detail.id,
          title: displayTitle,
          startSec: entry.positionSec,
          subtitles: detail.subtitles,
          codecInfo: detail.codecInfo,
        });
      } else {
        const allEps = detail.seasons.flatMap((s) => s.episodes);
        const idx = allEps.findIndex((e) => e.id === entry.ownerId);
        const ep = allEps[idx >= 0 ? idx : 0];
        if (!ep) return;
        const next = idx >= 0 && idx + 1 < allEps.length ? allEps[idx + 1]! : null;
        setPlayRequest({
          mediaId: detail.id,
          mediaKind: "show",
          ownerKind: "episode",
          ownerId: ep.id,
          title: displayTitle,
          subtitle: `${t("common.seasonShort", { s: ep.seasonNumber, e: ep.episodeNumber })} — ${ep.title}`,
          startSec: entry.positionSec,
          subtitles: ep.subtitles ?? [],
          codecInfo: ep.codecInfo,
          nextEpisode: next ? { episode: next, showTitle: displayTitle, allEpisodes: allEps } : null,
        });
      }
    },
    [activeProfile, handlePlayNativeHost, locale, t],
  );

  const handleSubtitlePrefsChange = useCallback(
    (prefs: SubtitlePrefs) => {
      if (!activeProfile) return;
      setActiveProfile({ ...activeProfile, subtitlePrefs: prefs });
      void api.updateProfile(activeProfile.id, { subtitlePrefs: prefs });
    },
    [activeProfile],
  );

  if (!booted) return null;

  if (authStatus?.enabled && !authStatus.authenticated) {
    return (
      <>
        <Suspense fallback={null}>
          <LoginGate configured={authStatus.configured} onAuthenticated={handleAuthenticated} />
        </Suspense>
        {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  if (!activeProfile) {
    return (
      <>
        <ProfileGate
          profiles={profiles}
          onSelect={selectProfile}
          onChanged={async () => {
            await loadProfiles();
          }}
          onToast={showToast}
          authEnabled={Boolean(authStatus?.enabled)}
          onLogout={() => void handleLogout()}
        />
        {nativeSheet && (
          <NativePlayerSheet
            target={nativeSheet}
            authEnabled={Boolean(authStatus?.enabled)}
            onClose={() => setNativeSheet(null)}
            onToast={showToast}
          />
        )}

      {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  const isSearching = searchQuery.trim().length > 0;

  return (
    <>
      <Navbar
        tab={tab}
        searchQuery={searchQuery}
        profile={activeProfile}
        scanStatus={scanStatus}
        tmdbStatus={tmdbStatus}
        onTabChange={(nextTab) => {
          setTab(nextTab);
          setSelectedGenre("");
          if (nextTab !== "home") {
            setCatalogItems([]);
            setCatalogLoading(true);
          }
          window.scrollTo(0, 0);
        }}
        onSearchChange={setSearchQuery}
        onOpenSettings={() => setSettingsOpen(true)}
        onSwitchProfile={() => {
          localStorage.removeItem(ACTIVE_PROFILE_KEY);
          setActiveProfile(null);
        }}
        authEnabled={Boolean(authStatus?.enabled)}
        onLogout={() => void handleLogout()}
      />

      <div className="view-stage" key={isSearching ? "search" : tab}>
        {tab === "home" && !isSearching && !homeData ? (
          <HomeSkeleton label={t("common.loading")} />
        ) : tab === "home" && !isSearching && homeData ? (
          <main>
          <HeroBillboard
            items={homeData.heroItems}
            logoLang={effectiveLogoLang}
            onPlay={handlePlayItem}
            onOpenDetails={(item, originRect) =>
              setDetailTarget({ kind: item.kind, id: item.id, initialItem: item, originRect })
            }
            onToggleWatchlist={handleToggleWatchlist}
          />

          <div className="rows-container">
            {homeData.continueWatching.length > 0 && (
              <MediaRow title={t("row.continueWatching")}>
                {homeData.continueWatching.map((entry) => (
                  <ContinueCard
                    key={`${entry.ownerKind}-${entry.ownerId}`}
                    entry={entry}
                    cardKey={`cw-${entry.ownerKind}-${entry.ownerId}`}
                    cleanArt={cleanArt}
                    logoLang={effectiveLogoLang}
                    onResume={handleResumeContinue}
                    onOpenDetails={handleOpenContinueDetails}
                    onRemove={handleRemoveContinue}
                  />
                ))}
              </MediaRow>
            )}

            {homeData.watchlist.length > 0 && (
              <MediaRow title={t("row.watchlist")}>
                {homeData.watchlist.map((item) => (
                  <MediaCard
                    key={`wl-${item.id}`}
                    item={item}
                    cardKey={`wl-${item.kind}-${item.id}`}
                    cleanArt={cleanArt}
                    logoLang={effectiveLogoLang}
                    onPlay={handlePlayItem}
                    onOpenDetails={handleOpenMediaDetails}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                ))}
              </MediaRow>
            )}

            {homeData.rows.map((row) => {
              const localizedTitle =
                row.id === "recent"
                  ? t("row.recent")
                  : row.id === "top-rated"
                    ? t("row.topRated")
                    : row.id === "movies"
                      ? t("row.movies")
                      : row.id === "shows"
                        ? t("row.shows")
                        : row.title;
              return (
              <MediaRow key={row.id} title={localizedTitle}>
                {row.items.map((item) => (
                  <MediaCard
                    key={`${row.id}-${item.id}`}
                    item={item}
                    cardKey={`${row.id}-${item.kind}-${item.id}`}
                    cleanArt={cleanArt}
                    logoLang={effectiveLogoLang}
                    onPlay={handlePlayItem}
                    onOpenDetails={handleOpenMediaDetails}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                ))}
              </MediaRow>
              );
            })}

            {homeData.rows.length === 0 && (
              <div className="empty-state">
                <h2>{t("home.emptyTitle")}</h2>
                <p>{t("home.emptyDesc")}</p>
                <button
                  className="btn btn--accent"
                  style={{ marginTop: 12 }}
                  onClick={() => setSettingsOpen(true)}
                >
                  {t("home.openSettings")}
                </button>
              </div>
            )}
          </div>
        </main>
      ) : (
        <CatalogGrid
          title={
            isSearching
              ? t("catalog.searchTitle", { query: searchQuery.trim() })
              : tab === "movies"
                ? t("catalog.moviesTitle")
                : tab === "shows"
                  ? t("catalog.showsTitle")
                  : t("catalog.listTitle")
          }
          items={catalogItems}
          genres={homeData?.genres ?? []}
          selectedGenre={selectedGenre}
          sort={sort}
          loading={catalogLoading}
          showFilters={!isSearching}
          hiddenCardKey={null}
          cleanArt={cleanArt}
          logoLang={effectiveLogoLang}
          onGenreChange={setSelectedGenre}
          onSortChange={setSort}
          onPlay={handlePlayItem}
          onToggleWatchlist={handleToggleWatchlist}
          onOpenDetails={handleOpenMediaDetails}
        />
      )}
      </div>

      {detailTarget && (
        <DetailsModal
          kind={detailTarget.kind}
          id={detailTarget.id}
          initialItem={detailTarget.initialItem}
          originRect={detailTarget.originRect}
          cardKey={detailTarget.cardKey}
          cardSlot={detailTarget.cardSlot}
          logoLang={effectiveLogoLang}
          profileId={activeProfile.id}
          refreshToken={detailRefresh}
          onClose={() => setDetailTarget(null)}
          onPlayWeb={(req) => {
            setPlayRequest(req);
          }}
          onPlayNativeHost={handlePlayNativeHost}
          onToggleWatchlist={handleToggleWatchlist}
          onOpenTmdb={(d) => setTmdbTarget(d)}
          onPosterLogoPositionChanged={handlePosterLogoPositionChanged}
          onMediaTitlesChanged={handleMediaTitlesChanged}
          onMediaDeleted={handleMediaDeleted}
          onToast={showToast}
        />
      )}

      {tmdbTarget && (
        <Suspense fallback={null}>
          <TmdbIdentifyModal
            media={tmdbTarget}
            onClose={() => setTmdbTarget(null)}
            onApplied={() => {
              setDetailRefresh((n) => n + 1);
              void loadHome();
              void loadCatalog();
            }}
            onToast={showToast}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            profile={activeProfile}
            scanStatus={scanStatus}
            tmdbStatus={tmdbStatus}
            cleanArt={cleanArt}
            onCleanArtChange={handleCleanArtChange}
            logoLangPref={logoLangPref}
            onLogoLangPrefChange={handleLogoLangPrefChange}
            onClose={() => setSettingsOpen(false)}
            onProfileUpdated={(p) => setActiveProfile(p)}
            onToast={showToast}
            onLibraryChanged={() => {
              void loadHome();
              void loadCatalog();
            }}
            authStatus={authStatus}
            onLogout={() => void handleLogout()}
          />
        </Suspense>
      )}

      {playRequest && (
        <WebPlayer
          request={playRequest}
          profile={activeProfile}
          onClose={() => {
            setPlayRequest(null);
            setDetailRefresh((n) => n + 1);
            void loadHome();
          }}
          onPlayNext={(nextReq) => setPlayRequest(nextReq)}
          onPlayNativeHost={handlePlayNativeHost}
          onSubtitlePrefsChange={handleSubtitlePrefsChange}
        />
      )}

      {nativeSheet && (
        <NativePlayerSheet
          target={nativeSheet}
          authEnabled={Boolean(authStatus?.enabled)}
          onClose={() => setNativeSheet(null)}
          onToast={showToast}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
