/**
 * @module web/src/components/SettingsModal
 * Server settings, interface language, library folders, TMDB, native player, and LAN QR code.
 */

import qrcode from "qrcode-generator";
import { useEffect, useMemo, useState } from "react";
import { WORLD_LANGUAGES } from "../../../shared/languages";
import type {
  AppSettings,
  AuthStatus,
  DefaultPlayer,
  ImdbSyncStatus,
  Profile,
  ScanStatus,
  SystemInfo,
  TmdbStatus,
} from "../../../shared/types";
import { api } from "../api";
import { SUPPORTED_LOCALES, useI18n, type Locale } from "../i18n";
import { LOGO_LANG_OPTIONS } from "../lib/artwork";
import { IconLock, IconLogout, LogoImdb, LogoTmdb } from "./Icons";
import { CheckboxField, ModalSheet } from "./ui";

interface SettingsModalProps {
  profile: Profile;
  scanStatus: ScanStatus | null;
  tmdbStatus: TmdbStatus | null;
  cleanArt: boolean;
  onCleanArtChange: (enabled: boolean) => void;
  logoLangPref: string;
  onLogoLangPrefChange: (pref: string) => void;
  onClose: () => void;
  onProfileUpdated: (p: Profile) => void;
  onToast: (msg: string) => void;
  onLibraryChanged: () => void;
  authStatus?: AuthStatus | null;
  onLogout?: () => void;
}

export function SettingsModal({
  profile,
  scanStatus,
  tmdbStatus,
  cleanArt,
  onCleanArtChange,
  logoLangPref,
  onLogoLangPrefChange,
  onClose,
  onProfileUpdated,
  onToast,
  onLibraryChanged,
  authStatus,
  onLogout,
}: SettingsModalProps) {
  const { locale, setLocale, t } = useI18n();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [imdbStatus, setImdbStatus] = useState<ImdbSyncStatus | null>(null);
  const [defaultPlayer, setDefaultPlayer] = useState<DefaultPlayer>(profile.defaultPlayer);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([api.getSettings(), api.systemInfo(), api.imdbStatus()])
      .then(([s, sys, imdb]) => {
        setSettings(s);
        setInfo(sys);
        setImdbStatus(imdb);
      })
      .catch((err) => onToast(err instanceof Error ? err.message : t("settings.errorLoad")));
  }, [onToast, t]);

  useEffect(() => {
    if (!imdbStatus?.running) return;
    let cancelled = false;
    const id = window.setTimeout(async () => {
      try {
        const next = await api.imdbStatus();
        if (cancelled) return;
        setImdbStatus(next);
        if (!next.running) onLibraryChanged();
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [imdbStatus?.running, onLibraryChanged]);

  const primaryLanUrl = info?.lanUrls[0] ?? window.location.origin;

  const qrSvg = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(primaryLanUrl);
      qr.make();
      return qr.createSvgTag({ scalable: true, margin: 0 });
    } catch {
      return "";
    }
  }, [primaryLanUrl]);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await api.updateSettings(settings);
      setSettings(updated);
      if (defaultPlayer !== profile.defaultPlayer) {
        const upProfile = await api.updateProfile(profile.id, { defaultPlayer });
        onProfileUpdated(upProfile);
      }
      onToast(t("settings.saved"));
      onLibraryChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("settings.errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const scanPct =
    scanStatus && scanStatus.total > 0
      ? Math.round((scanStatus.processed / scanStatus.total) * 100)
      : 0;
  const tmdbPct =
    tmdbStatus && tmdbStatus.total > 0
      ? Math.round((tmdbStatus.processed / tmdbStatus.total) * 100)
      : 0;

  return (
    <ModalSheet title={t("settings.title")} closeLabel={t("common.close")} onClose={onClose}>
      {(requestClose) => (
        <>
          <section className="settings-card">
            <h3>{t("settings.appearanceTitle")}</h3>
            <div className="field">
              <label htmlFor="settings-locale">{t("common.interfaceLanguage")}</label>
              <select
                id="settings-locale"
                name="locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value as Locale)}
              >
                {SUPPORTED_LOCALES.map((loc) => (
                  <option key={loc.code} value={loc.code}>
                    {loc.label}
                  </option>
                ))}
              </select>
              <small className="settings-hint">{t("settings.langHint")}</small>
            </div>
            <div className="field">
              <label htmlFor="settings-logo-lang">{t("settings.logoLangLabel")}</label>
              <select
                id="settings-logo-lang"
                name="logoLangPref"
                value={logoLangPref}
                onChange={(e) => onLogoLangPrefChange(e.target.value)}
              >
                {LOGO_LANG_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.code === "auto"
                      ? t("settings.logoLangAuto")
                      : opt.code === "default"
                        ? t("settings.logoLangDefault")
                        : opt.label}
                  </option>
                ))}
              </select>
              <small className="settings-hint">{t("settings.logoLangHint")}</small>
            </div>
            <CheckboxField
              id="settings-clean-art"
              name="cleanArt"
              checked={cleanArt}
              label={t("settings.cleanArtLabel")}
              hint={t("settings.cleanArtHint")}
              onChange={onCleanArtChange}
            />
          </section>

          <section className="settings-card">
            <h3>{t("settings.lanTitle")}</h3>
            <div className="lan-grid">
              <div className="lan-info">
                <p className="settings-desc">{t("settings.lanDesc")}</p>
                <code className="lan-url-code">{primaryLanUrl}</code>
                <div className="row-inline lan-actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(primaryLanUrl).catch(() => {});
                      onToast(t("settings.addressCopied"));
                    }}
                  >
                    {t("settings.copyAddress")}
                  </button>
                  {info && (
                    <span className="lan-stats">
                      {t("settings.stats", {
                        ram: info.rssMemoryMb,
                        movies: info.moviesCount,
                        shows: info.showsCount,
                        episodes: info.episodesCount,
                      })}
                    </span>
                  )}
                </div>
              </div>
              {qrSvg && <div className="qr-box" dangerouslySetInnerHTML={{ __html: qrSvg }} />}
            </div>
          </section>

          {settings && (
            <>
              <section className="settings-card">
                <h3>{t("settings.playbackTitle", { name: profile.name })}</h3>
                <div className="field">
                  <label htmlFor="settings-default-player">{t("settings.defaultActionLabel")}</label>
                  <select
                    id="settings-default-player"
                    name="defaultPlayer"
                    value={defaultPlayer}
                    onChange={(e) => setDefaultPlayer(e.target.value as DefaultPlayer)}
                  >
                    <option value="web">{t("settings.defaultWeb")}</option>
                    <option value="native">{t("settings.defaultNative")}</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="settings-native-cmd">{t("settings.nativeCmdLabel")}</label>
                  <input
                    id="settings-native-cmd"
                    name="nativePlayerCmd"
                    value={settings.nativePlayerCmd}
                    onChange={(e) => setSettings({ ...settings, nativePlayerCmd: e.target.value })}
                    placeholder={t("settings.nativeCmdPlaceholder")}
                  />
                </div>
              </section>

              <section className="settings-card">
                <h3>{t("settings.libraryTitle")}</h3>
                <div className="field">
                  <label htmlFor="settings-movies-path">{t("settings.moviesPathLabel")}</label>
                  <input
                    id="settings-movies-path"
                    name="moviesPath"
                    value={settings.moviesPath}
                    onChange={(e) => setSettings({ ...settings, moviesPath: e.target.value })}
                    placeholder={t("settings.moviesPathPlaceholder")}
                  />
                </div>
                <div className="field">
                  <label htmlFor="settings-shows-path">{t("settings.showsPathLabel")}</label>
                  <input
                    id="settings-shows-path"
                    name="showsPath"
                    value={settings.showsPath}
                    onChange={(e) => setSettings({ ...settings, showsPath: e.target.value })}
                    placeholder={t("settings.showsPathPlaceholder")}
                  />
                </div>
                <div className="field">
                  <label htmlFor="settings-scan-interval">{t("settings.scanIntervalLabel")}</label>
                  <select
                    id="settings-scan-interval"
                    name="scanIntervalMin"
                    value={settings.scanIntervalMin}
                    onChange={(e) =>
                      setSettings({ ...settings, scanIntervalMin: Number(e.target.value) })
                    }
                  >
                    <option value={0}>{t("settings.intervalOff")}</option>
                    <option value={15}>{t("settings.interval15")}</option>
                    <option value={30}>{t("settings.interval30")}</option>
                    <option value={60}>{t("settings.interval60")}</option>
                  </select>
                </div>
                <div className="modal-actions-grid">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={scanStatus?.running}
                    onClick={async () => {
                      await api.startScan(false);
                      onToast(t("settings.scanStarted"));
                    }}
                  >
                    {scanStatus?.running ? t("settings.scanning") : t("settings.updateLibrary")}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={scanStatus?.running}
                    onClick={async () => {
                      await api.startScan(true);
                      onToast(t("settings.fullScanStarted"));
                    }}
                  >
                    {t("settings.fullRescan")}
                  </button>
                </div>
                {scanStatus?.running && (
                  <div>
                    <div className="progress-track">
                      <div style={{ width: `${scanPct}%` }} />
                    </div>
                    <small className="settings-hint">
                      {scanStatus.processed}/{scanStatus.total} • {scanStatus.currentItem}
                    </small>
                  </div>
                )}
              </section>

              <section className="settings-card">
                <h3 className="brand-heading">
                  <LogoTmdb height={12} /> <span>{t("settings.tmdbTitle")}</span>
                </h3>
                <div className="field">
                  <label htmlFor="settings-tmdb-key">{t("settings.tmdbKeyLabel")}</label>
                  <input
                    id="settings-tmdb-key"
                    name="tmdbApiKey"
                    type="password"
                    value={settings.tmdbApiKey}
                    onChange={(e) => setSettings({ ...settings, tmdbApiKey: e.target.value })}
                    placeholder={t("settings.tmdbKeyPlaceholder")}
                  />
                </div>
                <div className="field">
                  <label htmlFor="settings-tmdb-lang">{t("settings.tmdbLangLabel")}</label>
                  <select
                    id="settings-tmdb-lang"
                    name="tmdbLanguage"
                    value={settings.tmdbLanguage}
                    onChange={(e) => setSettings({ ...settings, tmdbLanguage: e.target.value })}
                  >
                    {WORLD_LANGUAGES.map((l) => (
                      <option key={l.tmdbCode} value={l.tmdbCode}>
                        {l.label} ({l.tmdbCode})
                      </option>
                    ))}
                  </select>
                </div>
                <CheckboxField
                  id="settings-write-local"
                  name="writeLocalMetadata"
                  checked={settings.writeLocalMetadata}
                  label={t("settings.writeLocalLabel")}
                  onChange={(checked) => setSettings({ ...settings, writeLocalMetadata: checked })}
                />
                <div className="modal-actions-stack">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={tmdbStatus?.running || !settings.tmdbApiKey.trim()}
                    onClick={async () => {
                      await api.tmdbEnrichMissing();
                      onToast(t("settings.enrichStarted"));
                    }}
                  >
                    {tmdbStatus?.running
                      ? t("settings.enriching")
                      : `${t("settings.enrichBtn")} (${info?.missingMetadataCount ?? 0})`}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={tmdbStatus?.running || !settings.tmdbApiKey.trim()}
                    onClick={async () => {
                      await api.tmdbSyncTranslations();
                      onToast(t("settings.syncTranslationsStarted"));
                    }}
                  >
                    {t("settings.syncTranslationsBtn")}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm brand-heading"
                    disabled={imdbStatus?.running}
                    onClick={async () => {
                      const next = await api.imdbSync(true);
                      setImdbStatus({ ...next, running: true });
                      onToast(t("settings.imdbSynced"));
                    }}
                  >
                    <LogoImdb height={14} />
                    <span>
                      {imdbStatus?.running ? t("settings.imdbSyncing") : t("settings.imdbSyncBtn")}
                    </span>
                  </button>
                </div>
                {imdbStatus && (
                  <small className="settings-hint">
                    {t("settings.imdbStatus", {
                      matched: imdbStatus.matched,
                      total: imdbStatus.totalWithImdbId,
                    })}{" "}
                    — {t("settings.imdbHint")}
                  </small>
                )}
                {tmdbStatus?.running && (
                  <div>
                    <div className="progress-track">
                      <div style={{ width: `${tmdbPct}%` }} />
                    </div>
                    <small className="settings-hint">
                      {tmdbStatus.processed}/{tmdbStatus.total} • {tmdbStatus.currentItem}
                    </small>
                  </div>
                )}
                <small className="settings-hint--xs">{t("settings.tmdbAttribution")}</small>
              </section>

              <section className="settings-card">
                <h3 className="brand-heading">
                  <IconLock size={16} />
                  <span>{t("auth.securityTitle")}</span>
                </h3>
                <div className="auth-status-row">
                  <span
                    className={`auth-status-pill ${authStatus?.enabled ? "auth-status-pill--protected" : ""}`}
                  >
                    {authStatus?.enabled
                      ? t("auth.statusProtected", { user: authStatus.username ?? "owner" })
                      : t("auth.statusOpen")}
                  </span>
                  {authStatus?.enabled && onLogout && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        requestClose();
                        onLogout();
                      }}
                    >
                      <IconLogout size={15} />
                      <span>{t("auth.signOut")}</span>
                    </button>
                  )}
                </div>
                <small className="settings-hint">{t("auth.envHint")}</small>
              </section>

              <div className="modal-footer-actions">
                <button type="button" className="btn btn--ghost" onClick={requestClose}>
                  {t("common.close")}
                </button>
                <button type="button" className="btn btn--accent" disabled={saving} onClick={save}>
                  {saving ? t("common.saving") : t("settings.saveChanges")}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </ModalSheet>
  );
}

export default SettingsModal;
