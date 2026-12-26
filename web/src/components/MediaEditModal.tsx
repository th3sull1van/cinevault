/**
 * @module web/src/components/MediaEditModal
 * Lazy-loaded modal for per-title customization and metadata editing
 * (cover logo position, logo language preview, localized titles, and TMDB identification).
 */

import { useState } from "react";
import { WORLD_LANGUAGES } from "../../../shared/languages";
import type { MediaDetail, PosterLogoPosition } from "../../../shared/types";
import { api } from "../api";
import { useI18n } from "../i18n";
import { useBodyScrollLock } from "../lib/scrollLock";
import { IconClose, IconEdit, IconSearch, LogoTmdb } from "./Icons";

interface MediaEditModalProps {
  detail: MediaDetail;
  displayTitle: string;
  activeLogoLang: string;
  previewLogoLang: string | null;
  onPreviewLogoLangChange: (lang: string) => void;
  onPosterLogoPositionChange: (pos: PosterLogoPosition) => Promise<void>;
  onTitlesSaved: (payload: {
    originalTitle: string | null;
    localizedTitles: Record<string, string>;
  }) => void;
  onOpenTmdb: () => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export default function MediaEditModal({
  detail,
  displayTitle,
  activeLogoLang,
  previewLogoLang,
  onPreviewLogoLangChange,
  onPosterLogoPositionChange,
  onTitlesSaved,
  onOpenTmdb,
  onToast,
  onClose,
}: MediaEditModalProps) {
  const { locale, t } = useI18n();
  useBodyScrollLock();

  const [origTitleDraft, setOrigTitleDraft] = useState(detail.originalTitle ?? "");
  const [titlesDraft, setTitlesDraft] = useState<Record<string, string>>(() => ({
    ...(detail.localizedTitles ?? {}),
  }));
  const [newTitleLang, setNewTitleLang] = useState(locale === "en" ? "pt-BR" : "en");
  const [newTitleVal, setNewTitleVal] = useState("");
  const [savingTitles, setSavingTitles] = useState(false);

  const hasDisplaySection = detail.hasLogo || (detail.availableLogoLangs?.length ?? 0) > 1;

  const saveTitles = async () => {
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
      onTitlesSaved({
        originalTitle: res.originalTitle,
        localizedTitles: res.localizedTitles,
      });
      setTitlesDraft({ ...(res.localizedTitles ?? {}) });
      setOrigTitleDraft(res.originalTitle ?? "");
      setNewTitleVal("");
      onToast(t("details.titlesSaved"));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
    } finally {
      setSavingTitles(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      style={{ zIndex: 80 }}
    >
      <div
        className="modal-panel modal-panel--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="media-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <button className="modal-close" onClick={onClose} aria-label={t("common.close")}>
          <IconClose />
        </button>

        <div className="modal-header">
          <h2 id="media-edit-title" className="brand-heading">
            <IconEdit size={18} />
            <span>{t("common.edit")}</span>
          </h2>
          {displayTitle && <p className="modal-header__sub">{displayTitle}</p>}
        </div>

        <div className="modal-body">
          {hasDisplaySection && (
            <section className="settings-card">
              <h3>{t("details.coverLogoPos")}</h3>
              {detail.hasLogo && (
                <div
                  className="segmented-control"
                  role="radiogroup"
                  aria-label={t("details.coverLogoPos")}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={detail.posterLogoPosition === "top"}
                    className={`segmented-control__btn ${detail.posterLogoPosition === "top" ? "segmented-control__btn--active" : ""}`}
                    onClick={() => void onPosterLogoPositionChange("top")}
                  >
                    {t("details.logoPosTop")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={detail.posterLogoPosition === "center"}
                    className={`segmented-control__btn ${detail.posterLogoPosition === "center" ? "segmented-control__btn--active" : ""}`}
                    onClick={() => void onPosterLogoPositionChange("center")}
                  >
                    {t("details.logoPosCenter")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={detail.posterLogoPosition !== "top" && detail.posterLogoPosition !== "center"}
                    className={`segmented-control__btn ${detail.posterLogoPosition !== "top" && detail.posterLogoPosition !== "center" ? "segmented-control__btn--active" : ""}`}
                    onClick={() => void onPosterLogoPositionChange("bottom")}
                  >
                    {t("details.logoPosBottom")}
                  </button>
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
                          onClick={() => onPreviewLogoLangChange(code)}
                        >
                          {code.toUpperCase()}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="settings-card">
            <h3>{t("details.titlesByLang")}</h3>
            <div className="titles-editor">
              <div className="titles-editor__row">
                <code className="detail-titles__code">ORIG</code>
                <input
                  id="media-edit-orig-title"
                  name="originalTitle"
                  aria-label={t("details.originalTitle")}
                  value={origTitleDraft}
                  onChange={(e) => setOrigTitleDraft(e.target.value)}
                  placeholder={t("details.originalTitle")}
                />
              </div>
              {Object.entries(titlesDraft).map(([code, val]) => (
                <div key={code} className="titles-editor__row">
                  <code className="detail-titles__code">{code}</code>
                  <input
                    id={`media-edit-title-${code}`}
                    name={`title-${code}`}
                    aria-label={`${t("details.titlesByLang")} (${code})`}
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
                  id="media-edit-new-lang"
                  name="newTitleLang"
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
                  id="media-edit-new-title"
                  name="newTitleValue"
                  aria-label={t("details.titlePlaceholder")}
                  value={newTitleVal}
                  onChange={(e) => setNewTitleVal(e.target.value)}
                  placeholder={t("details.titlePlaceholder")}
                />
              </div>
              <div className="titles-editor__actions">
                <button
                  type="button"
                  className="btn btn--accent btn--sm"
                  disabled={savingTitles}
                  onClick={() => void saveTitles()}
                >
                  {savingTitles ? t("common.saving") : t("common.save")}
                </button>
              </div>
            </div>
          </section>

          <section className="settings-card">
            <h3 className="brand-heading">
              <LogoTmdb height={12} />
              <span>{t("details.identifyMeta")}</span>
            </h3>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>
              {t("tmdb.hint")}
            </p>
            <div>
              <button
                type="button"
                className="btn btn--secondary btn--sm modal-card-cta"
                onClick={() => {
                  onClose();
                  onOpenTmdb();
                }}
              >
                <IconSearch size={14} />
                <span>{t("details.identifyMeta")}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
