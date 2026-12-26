/**
 * @module web/src/components/NativePlayerSheet
 * Responsive sheet/modal to open media in the device's native player
 * (VLC, Infuse, Android Intent with subtitle, .m3u playlist, copy stream URL, or host PC).
 */

import { useCallback, useRef, useState } from "react";
import type { OwnerKind } from "../../../shared/types";
import { api } from "../api";
import { useI18n } from "../i18n";
import { buildNativeLinks } from "../lib/nativeLinks";
import { useBodyScrollLock } from "../lib/scrollLock";
import { IconClose, IconExternal } from "./Icons";

export interface NativeSheetTarget {
  ownerKind: OwnerKind;
  ownerId: number;
  title: string;
  defaultSubId?: number | null;
}

interface NativePlayerSheetProps {
  target: NativeSheetTarget;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function NativePlayerSheet({ target, onClose, onToast }: NativePlayerSheetProps) {
  const { t } = useI18n();
  useBodyScrollLock();
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(onClose, 220);
  }, [onClose]);

  const links = buildNativeLinks({
    origin: window.location.origin,
    ownerKind: target.ownerKind,
    ownerId: target.ownerId,
    title: target.title,
    defaultSubId: target.defaultSubId,
  });

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(links.streamUrl);
      onToast(t("native.urlCopied"));
    } catch {
      onToast(links.streamUrl);
    }
    requestClose();
  };

  const launchHost = async () => {
    try {
      await api.playNativeHost(target.ownerKind, target.ownerId);
      onToast(t("native.launched"));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("details.nativeLaunchError"));
    }
    onClose();
  };

  return (
    <div className={`modal-backdrop ${closing ? "modal-backdrop--closing" : ""}`} onClick={requestClose} style={{ zIndex: 130 }}>
      <div
        className={`modal-panel modal-panel--narrow ${closing ? "modal-panel--exit" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="native-sheet-title"
        style={{ maxWidth: 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <button className="modal-close" onClick={requestClose} aria-label={t("common.close")}>
          <IconClose />
        </button>
        <div className="modal-header">
          <h2 id="native-sheet-title" style={{ fontSize: "1.2rem", display: "flex", alignItems: "center", gap: 8 }}>
            <IconExternal /> {t("native.title")}
          </h2>
        </div>
        <div className="modal-body" style={{ gap: 8 }}>
          <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", marginBottom: 6 }}>
            {target.title}
          </div>
          <a className="dropdown-item" href={links.vlcUrl} onClick={onClose} style={{ background: "rgba(255,255,255,0.06)", padding: "12px 14px" }}>
            <span>{t("native.openVlc")}</span>
            <small>iOS / Android / PC</small>
          </a>
          <a className="dropdown-item" href={links.infuseUrl} onClick={onClose} style={{ background: "rgba(255,255,255,0.06)", padding: "12px 14px" }}>
            <span>{t("native.openInfuse")}</span>
            <small>iPhone / iPad / Apple TV</small>
          </a>
          <a className="dropdown-item" href={links.androidIntentUrl} onClick={onClose} style={{ background: "rgba(255,255,255,0.06)", padding: "12px 14px" }}>
            <span>{t("native.openAndroid")}</span>
            <small>MX / Nova / VLC</small>
          </a>
          <a className="dropdown-item" href={links.m3uUrl} onClick={onClose} style={{ background: "rgba(255,255,255,0.06)", padding: "12px 14px" }}>
            <span>{t("native.downloadM3u")}</span>
            <small>LAN</small>
          </a>
          <button className="dropdown-item" onClick={copyUrl} style={{ background: "rgba(255,255,255,0.06)", padding: "12px 14px" }}>
            <span>{t("native.copyUrl")}</span>
            <small>HTTP 206</small>
          </button>
          <button className="dropdown-item" onClick={launchHost} style={{ background: "rgba(255,255,255,0.04)", padding: "12px 14px", marginTop: 4 }}>
            <span>{t("native.openOnPc")}</span>
            <small>Windows Host</small>
          </button>
        </div>
      </div>
    </div>
  );
}
