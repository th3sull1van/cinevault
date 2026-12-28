/**
 * @module web/src/components/ProfileGate
 * Netflix-style "Who's watching?" screen with passwordless profile creation, editing, and removal.
 */

import { useState } from "react";
import type { DefaultPlayer, Profile } from "../../../shared/types";
import { api } from "../api";
import { SUPPORTED_LOCALES, useI18n, type Locale } from "../i18n";
import { IconChevronDown, IconLogout, IconPlus, ProfileAvatarGlyph } from "./Icons";
import { ModalSheet, SegmentedControl } from "./ui";

const AVATAR_COLORS = ["#E50914", "#2563EB", "#16A34A", "#D97706", "#7C3AED", "#0891B2"];
const AVATAR_ICONS = ["smile", "star", "tv", "popcorn", "bolt"] as const;

interface ProfileGateProps {
  profiles: Profile[];
  onSelect: (profile: Profile) => void;
  onChanged: () => Promise<void>;
  onToast: (msg: string) => void;
  authEnabled?: boolean;
  onLogout?: () => void;
}

export function ProfileGate({
  profiles,
  onSelect,
  onChanged,
  onToast,
  authEnabled = false,
  onLogout,
}: ProfileGateProps) {
  const { locale, setLocale, t } = useI18n();
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const [name, setName] = useState("");
  const [avatarBg, setAvatarBg] = useState(AVATAR_COLORS[0]!);
  const [avatarIcon, setAvatarIcon] = useState<string>(AVATAR_ICONS[0]!);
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
            type="button"
            className="profile-tile"
            onClick={() => (managing ? openEditor(p) : onSelect(p))}
          >
            <div className="profile-avatar" style={{ background: p.avatarBg }}>
              <ProfileAvatarGlyph icon={p.avatarIcon} />
              {managing && (
                <div className="profile-avatar__edit">
                  <span className="profile-avatar__edit-tag">{t("common.edit")}</span>
                </div>
              )}
            </div>
            <span className="profile-tile__name">{p.name}</span>
          </button>
        ))}

        {profiles.length < 6 && (
          <button type="button" className="profile-tile" onClick={() => openEditor("new")}>
            <div className="profile-avatar profile-avatar--add">
              <IconPlus size={44} />
            </div>
            <span className="profile-tile__name">{t("profiles.addProfile")}</span>
          </button>
        )}
      </div>

      <div className="row-inline" style={{ justifyContent: "center" }}>
        <button type="button" className="profile-gate__manage" onClick={() => setManaging((m) => !m)}>
          {managing ? t("common.done") : t("profiles.manage")}
        </button>
        {authEnabled && onLogout && (
          <button
            type="button"
            className="profile-gate__manage"
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
            onClick={onLogout}
          >
            <IconLogout size={15} />
            <span>{t("auth.signOut")}</span>
          </button>
        )}
      </div>

      {editing && (
        <ModalSheet
          title={editing === "new" ? t("profiles.newProfile") : t("profiles.editProfile")}
          closeLabel={t("common.close")}
          onClose={() => setEditing(null)}
        >
          {(requestClose) => {
            const saveProfile = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!name.trim()) return;
              setSaving(true);
              try {
                if (editing === "new") {
                  await api.createProfile({
                    name: name.trim(),
                    avatarBg,
                    avatarIcon,
                    defaultPlayer,
                  });
                  onToast(t("profiles.created"));
                } else {
                  await api.updateProfile(editing.id, {
                    name: name.trim(),
                    avatarBg,
                    avatarIcon,
                    defaultPlayer,
                  });
                  onToast(t("profiles.updated"));
                }
                await onChanged();
                requestClose();
              } catch (err) {
                onToast(err instanceof Error ? err.message : t("profiles.errorSave"));
              } finally {
                setSaving(false);
              }
            };

            const deleteProfile = async () => {
              if (editing === "new") return;
              try {
                await api.deleteProfile(editing.id);
                await onChanged();
                requestClose();
                onToast(t("profiles.deleted"));
              } catch (err) {
                onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
              }
            };

            return (
              <form className="profile-editor" onSubmit={saveProfile}>
                <div className="profile-editor__head">
                  <div
                    className="profile-avatar profile-avatar--preview"
                    style={{ background: avatarBg }}
                  >
                    <ProfileAvatarGlyph icon={avatarIcon} />
                  </div>
                  <div className="field profile-editor__name">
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
                        className={`profile-swatch ${avatarBg === c ? "profile-swatch--active" : ""}`}
                        onClick={() => setAvatarBg(c)}
                        style={{ background: c }}
                        aria-label={c}
                      />
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label>{t("profiles.icon")}</label>
                  <SegmentedControl
                    label={t("profiles.icon")}
                    value={avatarIcon}
                    compact
                    options={AVATAR_ICONS.map((ic) => ({ value: ic, label: ic }))}
                    onChange={setAvatarIcon}
                  />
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

                <div className="profile-editor__footer">
                  <div>
                    {editing !== "new" && profiles.length > 1 && (
                      <button type="button" className="btn btn--ghost" onClick={deleteProfile}>
                        {t("profiles.deleteProfile")}
                      </button>
                    )}
                  </div>
                  <div className="modal-footer-actions">
                    <button type="button" className="btn btn--ghost" onClick={requestClose}>
                      {t("common.cancel")}
                    </button>
                    <button type="submit" className="btn btn--accent" disabled={saving}>
                      {saving ? t("common.saving") : t("common.save")}
                    </button>
                  </div>
                </div>
              </form>
            );
          }}
        </ModalSheet>
      )}
    </div>
  );
}
