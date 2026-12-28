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
import { IconEdit, IconSearch, IconTrash, LogoTmdb } from "./Icons";
import { CodeTag, ModalSheet, SegmentedControl } from "./ui";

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
  onDeleted: () => void;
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
  onDeleted,
  onToast,
  onClose,
}: MediaEditModalProps) {
  const { locale, t } = useI18n();

  const [origTitleDraft, setOrigTitleDraft] = useState(detail.originalTitle ?? "");
  const [titlesDraft, setTitlesDraft] = useState<Record<string, string>>(() => ({
    ...(detail.localizedTitles ?? {}),
  }));
  const [newTitleLang, setNewTitleLang] = useState(locale === "en" ? "pt-BR" : "en");
  const [newTitleVal, setNewTitleVal] = useState("");
  const [savingTitles, setSavingTitles] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hasDisplaySection = detail.hasLogo || (detail.availableLogoLangs?.length ?? 0) > 1;
  const activePos: PosterLogoPosition =
    detail.posterLogoPosition === "top" || detail.posterLogoPosition === "center"
      ? detail.posterLogoPosition
      : "bottom";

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

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.deleteMedia(detail.kind, detail.id);
      onToast(t("details.mediaDeleted"));
      onDeleted();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("common.errorGeneric"));
      setDeleting(false);
    }
  };

  return (
    <ModalSheet
      title={t("common.edit")}
      subtitle={displayTitle || undefined}
      headerIcon={<IconEdit size={18} />}
      closeLabel={t("common.close")}
      onClose={onClose}
    >
      {(requestClose) => (
        <>
          {hasDisplaySection && (
            <section className="settings-card">
              <h3>{t("details.coverLogoPos")}</h3>
              {detail.hasLogo && (
                <SegmentedControl<PosterLogoPosition>
                  label={t("details.coverLogoPos")}
                  value={activePos}
                  options={[
                    { value: "top", label: t("details.logoPosTop") },
                    { value: "center", label: t("details.logoPosCenter") },
                    { value: "bottom", label: t("details.logoPosBottom") },
                  ]}
                  onChange={(pos) => void onPosterLogoPositionChange(pos)}
                />
              )}
              {(detail.availableLogoLangs?.length ?? 0) > 1 && (
                <div className="logo-lang-row">
                  <span>{t("details.logoLangs")}:</span>
                  <div className="logo-lang-pills">
                    {detail.availableLogoLangs!.map((code) => {
                      const isSelected =
                        previewLogoLang === code ||
                        (!previewLogoLang &&
                          activeLogoLang
                            .toLowerCase()
                            .startsWith(code.split("-")[0]!.toLowerCase()));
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
                <CodeTag>ORIG</CodeTag>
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
                  <CodeTag>{code}</CodeTag>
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
            <p className="settings-desc">{t("tmdb.hint")}</p>
            <div>
              <button
                type="button"
                className="btn btn--secondary btn--sm modal-card-cta"
                onClick={() => {
                  requestClose();
                  window.setTimeout(onOpenTmdb, 230);
                }}
              >
                <IconSearch size={14} />
                <span>{t("details.identifyMeta")}</span>
              </button>
            </div>
          </section>

          <section className="settings-card settings-card--danger">
            <h3>
              <IconTrash size={15} />
              <span>{t("details.deleteMedia")}</span>
            </h3>
            <p className="settings-desc">{t("details.deleteMediaDesc")}</p>
            {!confirmingDelete ? (
              <div>
                <button
                  type="button"
                  className="btn btn--danger-outline btn--sm modal-card-cta"
                  onClick={() => setConfirmingDelete(true)}
                >
                  <IconTrash size={14} />
                  <span>{t("details.deleteMedia")}</span>
                </button>
              </div>
            ) : (
              <div className="danger-confirm" role="alert">
                <p className="danger-confirm__text">
                  {t("details.deleteConfirm", { title: displayTitle })}
                </p>
                <div className="danger-confirm__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={deleting}
                    onClick={() => setConfirmingDelete(false)}
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                  >
                    <IconTrash size={14} />
                    <span>
                      {deleting ? t("details.deletingMedia") : t("details.confirmDeleteBtn")}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </ModalSheet>
  );
}
