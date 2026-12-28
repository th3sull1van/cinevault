/**
 * @module web/src/components/Navbar
 * Netflix-style top bar (desktop) + native-feeling bottom tab bar (mobile iOS Liquid Glass / Android Material 3 Expressive),
 * respecting `env(safe-area-inset-top/bottom)` for Dynamic Island and home indicator bars.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Profile, ScanStatus, TmdbStatus } from "../../../shared/types";
import { useI18n, type TranslationKey } from "../i18n";
import { detectPlatform, getMobileNavStyle } from "../lib/nativeLinks";
import { getActiveTabIndex } from "../lib/motion";
import { IconSearch, IconSettings, IconLogout, ProfileAvatarGlyph } from "./Icons";

export type NavTab = "home" | "movies" | "shows" | "watchlist";

interface NavbarProps {
  tab: NavTab;
  searchQuery: string;
  profile: Profile;
  scanStatus: ScanStatus | null;
  tmdbStatus: TmdbStatus | null;
  onTabChange: (tab: NavTab) => void;
  onSearchChange: (q: string) => void;
  onOpenSettings: () => void;
  onSwitchProfile: () => void;
  authEnabled?: boolean;
  onLogout?: () => void;
}

const TabIcon = ({ id }: { id: NavTab }) => {
  switch (id) {
    case "movies":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M7 4v16M17 4v16M2 12h20" />
        </svg>
      );
    case "shows":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="7" width="20" height="13" rx="2" />
          <path d="m8 3 4 4 4-4" />
        </svg>
      );
    case "watchlist":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
      );
    default:
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 10.5 9-7.5 9 7.5" />
          <path d="M5 10v10h14V10" />
        </svg>
      );
  }
};

const TAB_KEYS: Array<{ id: NavTab; labelKey: TranslationKey }> = [
  { id: "home", labelKey: "nav.home" },
  { id: "movies", labelKey: "nav.movies" },
  { id: "shows", labelKey: "nav.shows" },
  { id: "watchlist", labelKey: "nav.myList" },
];

export function Navbar({
  tab,
  searchQuery,
  profile,
  scanStatus,
  tmdbStatus,
  onTabChange,
  onSearchChange,
  onOpenSettings,
  onSwitchProfile,
  authEnabled = false,
  onLogout,
}: NavbarProps) {
  const { t } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(Boolean(searchQuery));
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileStyle = useMemo(() => getMobileNavStyle(detectPlatform()), []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const toggleSearch = () => {
    if (!searchOpen) {
      setSearchOpen(true);
      setTimeout(() => inputRef.current?.focus(), 60);
    } else if (!searchQuery) {
      setSearchOpen(false);
    }
  };

  const bgBusyText = scanStatus?.running
    ? t("nav.scanningTitle", { processed: scanStatus.processed, total: scanStatus.total })
    : tmdbStatus?.running
      ? `TMDB ${tmdbStatus.processed}/${tmdbStatus.total}`
      : null;

  const isSearching = searchOpen || Boolean(searchQuery);
  const isIosLiquid = mobileStyle === "ios-liquid";
  const activeTabIdx = getActiveTabIndex(tab, Boolean(searchQuery));

  const openMobileSearch = () => {
    setSearchOpen(true);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  return (
    <>
      <header
        className={`navbar ${scrolled ? "navbar--scrolled" : ""} ${isSearching ? "navbar--searching" : ""} ${isIosLiquid ? "navbar--ios-liquid" : ""}`}
      >
        <div className="navbar__left">
          <button className="brand" onClick={() => onTabChange("home")}>
            CINEVAULT
          </button>
          <nav className="nav-links" aria-label={t("nav.primaryNav")}>
            {TAB_KEYS.map((item) => (
              <button
                key={item.id}
                className={`nav-link ${tab === item.id && !searchQuery ? "nav-link--active" : ""}`}
                onClick={() => {
                  onSearchChange("");
                  setSearchOpen(false);
                  onTabChange(item.id);
                }}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </nav>
        </div>

        <div className="navbar__right">
          {bgBusyText && (
            <button className="scan-pill" onClick={onOpenSettings} title={t("nav.settings")}>
              <span className="scan-pill__dot" />
              {bgBusyText}
            </button>
          )}

          <div className={`search-box ${isSearching ? "search-box--open" : ""}`}>
            <button className="search-box__btn" onClick={toggleSearch} aria-label={t("nav.search")}>
              <IconSearch size={17} />
            </button>
            <input
              ref={inputRef}
              id="global-search"
              name="q"
              className="search-box__input"
              placeholder={t("nav.searchPlaceholder")}
              aria-label={t("nav.searchPlaceholder")}
              tabIndex={isSearching ? 0 : -1}
              aria-hidden={!isSearching}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onBlur={() => {
                if (!searchQuery) setSearchOpen(false);
              }}
            />
          </div>
          {isSearching && (
            <button
              className="search-cancel"
              onClick={() => {
                onSearchChange("");
                setSearchOpen(false);
              }}
            >
              {t("common.cancel")}
            </button>
          )}

          <button className="icon-btn" onClick={onOpenSettings} title={t("nav.settings")} aria-label={t("nav.settings")}>
            <IconSettings size={17} />
          </button>

          {authEnabled && onLogout && (
            <button
              className="icon-btn"
              onClick={onLogout}
              title={t("auth.signOut")}
              aria-label={t("auth.signOut")}
            >
              <IconLogout size={17} />
            </button>
          )}

          <button
            className="nav-avatar"
            style={{ background: profile.avatarBg }}
            onClick={onSwitchProfile}
            title={`${t("nav.switchProfile")} (${profile.name})`}
            aria-label={`${t("nav.switchProfile")} (${profile.name})`}
          >
            <ProfileAvatarGlyph icon={profile.avatarIcon} size="68%" />
          </button>
        </div>
      </header>

      {typeof document !== "undefined" &&
        createPortal(
          isIosLiquid ? (
            <div className="mobile-dock--ios-liquid" aria-label={t("nav.primaryNav")}>
              <nav className="mobile-tabbar mobile-tabbar--ios-liquid">
                <span
                  className="mobile-tabbar__slider"
                  style={{
                    transform: `translateX(${Math.max(0, activeTabIdx) * 100}%)`,
                    opacity: activeTabIdx >= 0 ? 1 : 0,
                  }}
                  aria-hidden="true"
                />
                {TAB_KEYS.map((item) => {
                  const active = tab === item.id && !searchQuery;
                  return (
                    <button
                      key={item.id}
                      className={`mobile-tab ${active ? "mobile-tab--active" : ""}`}
                      onClick={() => {
                        onSearchChange("");
                        setSearchOpen(false);
                        onTabChange(item.id);
                      }}
                    >
                      <span className="mobile-tab__pill">
                        <TabIcon id={item.id} />
                      </span>
                      <span>{item.id === "watchlist" ? t("nav.listShort") : t(item.labelKey)}</span>
                    </button>
                  );
                })}
              </nav>
              <button
                className={`mobile-liquid-search ${isSearching ? "mobile-liquid-search--active" : ""}`}
                onClick={openMobileSearch}
                aria-label={t("nav.openSearch")}
                title={t("nav.search")}
              >
                <IconSearch size={20} />
              </button>
            </div>
          ) : (
            <nav className="mobile-tabbar mobile-tabbar--android-expressive" aria-label={t("nav.primaryNav")}>
              {TAB_KEYS.map((item) => {
                const active = tab === item.id && !searchQuery;
                return (
                  <button
                    key={item.id}
                    className={`mobile-tab ${active ? "mobile-tab--active" : ""}`}
                    onClick={() => {
                      onSearchChange("");
                      setSearchOpen(false);
                      onTabChange(item.id);
                    }}
                  >
                    <span className="mobile-tab__pill">
                      <TabIcon id={item.id} />
                    </span>
                    <span>{item.id === "watchlist" ? t("nav.listShort") : t(item.labelKey)}</span>
                  </button>
                );
              })}
            </nav>
          ),
          document.body,
        )}
    </>
  );
}
