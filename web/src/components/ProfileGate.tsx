/**
 * @module web/src/components/ProfileGate
 * Netflix-style "Who's watching?" screen with passwordless profile creation, editing, and removal.
 */

import { useState } from "react";
import type { DefaultPlayer, Profile } from "../../../shared/types";
import { api } from "../api";
import { SUPPORTED_LOCALES, useI18n, type Locale } from "../i18n";
import { IconChevronDown, IconClose, IconPlus, ProfileAvatarGlyph } from "./Icons";

const AVATAR_COLORS = ["#E50914", "#2563EB", "#16A34A", "#D97706", "#7C3AED", "#0891B2"];
const AVATAR_ICONS = ["smile", "star", "tv", "popcorn", "bolt"];

interface ProfileGateProps {
  profiles: Profile[];
  onSelect: (profile: Profile) => void;
  onChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function ProfileGate({ profiles, onSelect, onChanged, onToast }: ProfileGateProps) {
  const { locale, setLocale, t } = useI18n();
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const [name, setName] = useState("");
  const [avatarBg, setAvatarBg] = useState(AVATAR_COLORS[0]!);
  const [avatarIcon, setAvatarIcon] = useState(AVATAR_ICONS[0]!);
  const [defaultPlayer, setDefaultPlayer] = useState<DefaultPlayer>("web");
  const [saving, setSaving] = useState(false);

  const openEditor = (p: Profile | "new") => {
    if (p === "new") {
      setName("");
      setAvatarBg(AVATAR_COLORS[profiles.length % AVATAR_COLORS.length]!);
      setAvatarIcon(AVATAR_ICONS[profiles.length % AVATAR_ICONS.length]!);
      setDefaultPlayer("web");
    } else {
      setName(p.name);
      setAvatarBg(p.avatarBg);
      setAvatarIcon(p.avatarIcon);
      setDefaultPlayer(p.defaultPlayer);
    }
    setEditing(p);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editing === "new") {
        await api.createProfile({ name: name.trim(), avatarBg, avatarIcon, defaultPlayer });
        onToast(t("profiles.created"));
      } else if (editing) {
        await api.updateProfile(editing.id, { name: name.trim(), avatarBg, avatarIcon, defaultPlayer });
        onToast(t("profiles.updated"));
      }
      await onChanged();
      setEditing(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("profiles.errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const deleteProfile = async () => {
    if (!editing || editing === "new") return;
    try {
      await api.deleteProfile(editing.id);
      await onChanged();
      setEditing(null);
      onToast(t("profiles.deleted"));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
    }
  };

  return (
    <div className="profile-gate">
      <div className="profile-gate__lang">
        <select
          id="profile-gate-lang"
          name="locale"
          className="profile-gate__lang-select"
          aria-label={t("common.interfaceLanguage")}
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
        >
          {SUPPORTED_LOCALES.map((loc) => (
            <option key={loc.code} value={loc.code}>
              {loc.label}
            </option>
          ))}
        </select>
        <IconChevronDown size={14} />
      </div>

      <div className="profile-gate__logo">CINEVAULT</div>
      <h1 className="profile-gate__title">
        {managing ? t("profiles.manage") : t("profiles.whoIsWatching")}
      </h1>

      <div className="profile-grid">
        {profiles.map((p) => (
          <button
            key={p.id}
            className="profile-tile"
            onClick={() => (managing ? openEditor(p) : onSelect(p))}
          >
            <div className="profile-avatar" style={{ background: p.avatarBg }}>
              <ProfileAvatarGlyph icon={p.avatarIcon} />
              {managing && (
                <div className="profile-avatar__edit">
                  <span style={{ fontSize: "0.85rem", fontWeight: 700, border: "1px solid #fff", padding: "4px 10px", borderRadius: 4 }}>
                    {t("common.edit")}
                  </span>
                </div>
              )}
            </div>
            <span className="profile-tile__name">{p.name}</span>
          </button>
        ))}

        {profiles.length < 6 && (
          <button className="profile-tile" onClick={() => openEditor("new")}>
            <div className="profile-avatar profile-avatar--add">
              <IconPlus size={44} />
            </div>
            <span className="profile-tile__name">{t("profiles.addProfile")}</span>
          </button>
        )}
      </div>

      <button className="profile-gate__manage" onClick={() => setManaging((m) => !m)}>
        {managing ? t("common.done") : t("profiles.manage")}
      </button>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div
            className="modal-panel modal-panel--narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-editor-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setEditing(null)} aria-label={t("common.close")}>
              <IconClose />
            </button>
            <div className="modal-header">
              <h2 id="profile-editor-title">{editing === "new" ? t("profiles.newProfile") : t("profiles.editProfile")}</h2>
            </div>
            <form className="modal-body" onSubmit={saveProfile}>
              <div className="row-inline" style={{ alignItems: "center", gap: 20 }}>
                <div
                  className="profile-avatar"
                  style={{ background: avatarBg, width: 88, height: 88, flexShrink: 0 }}
                >
                  <ProfileAvatarGlyph icon={avatarIcon} />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="profile-name">{t("profiles.nameLabel")}</label>
                  <input
                    id="profile-name"
                    name="profileName"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("profiles.namePlaceholder")}
                    maxLength={24}
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div className="field">
                <label>{t("profiles.avatarColor")}</label>
                <div className="chip-row">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setAvatarBg(c)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 6,
                        background: c,
                        border: avatarBg === c ? "3px solid #fff" : "1px solid transparent",
                      }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>

              <div className="field">
                <label>{t("profiles.icon")}</label>
                <div className="chip-row">
                  {AVATAR_ICONS.map((ic) => (
                    <button
                      type="button"
                      key={ic}
                      className={`chip ${avatarIcon === ic ? "chip--active" : ""}`}
                      onClick={() => setAvatarIcon(ic)}
                    >
                      {ic}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="profile-default-player">{t("profiles.defaultPlayer")}</label>
                <select
                  id="profile-default-player"
                  name="defaultPlayer"
                  value={defaultPlayer}
                  onChange={(e) => setDefaultPlayer(e.target.value as DefaultPlayer)}
                >
                  <option value="web">{t("profiles.playerWeb")}</option>
                  <option value="native">{t("profiles.playerNative")}</option>
                </select>
              </div>

              <div className="row-inline" style={{ justifyContent: "space-between", marginTop: 8 }}>
                <div>
                  {editing !== "new" && profiles.length > 1 && (
                    <button type="button" className="btn btn--ghost" onClick={deleteProfile}>
                      {t("profiles.deleteProfile")}
                    </button>
                  )}
                </div>
                <div className="row-inline">
                  <button type="button" className="btn btn--ghost" onClick={() => setEditing(null)}>
                    {t("common.cancel")}
                  </button>
                  <button type="submit" className="btn btn--accent" disabled={saving}>
                    {saving ? t("common.saving") : t("common.save")}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
