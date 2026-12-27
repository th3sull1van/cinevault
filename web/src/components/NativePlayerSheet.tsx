/**
 * @module web/src/components/NativePlayerSheet
 * Responsive sheet/modal to open media in the device's native player
 * (VLC, Infuse, Android Intent with subtitle, .m3u playlist, copy stream URL, or host PC).
 */

import type { OwnerKind } from "../../../shared/types";
import { api } from "../api";
import { useI18n } from "../i18n";
import { buildNativeLinks } from "../lib/nativeLinks";
import { IconExternal } from "./Icons";
import { ModalSheet } from "./ui";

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

  const links = buildNativeLinks({
    origin: window.location.origin,
    ownerKind: target.ownerKind,
    ownerId: target.ownerId,
    title: target.title,
    defaultSubId: target.defaultSubId,
  });

  return (
    <ModalSheet
      title={t("native.title")}
      subtitle={target.title}
      headerIcon={<IconExternal size={18} />}
      size="sm"
      layer="top"
      closeLabel={t("common.close")}
      onClose={onClose}
    >
      {(requestClose) => {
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
          requestClose();
        };

        return (
          <div className="native-sheet__list">
            <a className="native-action-item" href={links.vlcUrl} onClick={requestClose}>
              <span>{t("native.openVlc")}</span>
              <small>iOS / Android / PC</small>
            </a>
            <a className="native-action-item" href={links.infuseUrl} onClick={requestClose}>
              <span>{t("native.openInfuse")}</span>
              <small>iPhone / iPad / Apple TV</small>
            </a>
            <a className="native-action-item" href={links.androidIntentUrl} onClick={requestClose}>
              <span>{t("native.openAndroid")}</span>
              <small>MX / Nova / VLC</small>
            </a>
            <a className="native-action-item" href={links.m3uUrl} onClick={requestClose}>
              <span>{t("native.downloadM3u")}</span>
              <small>LAN</small>
            </a>
            <button type="button" className="native-action-item" onClick={copyUrl}>
              <span>{t("native.copyUrl")}</span>
              <small>HTTP 206</small>
            </button>
            <button
              type="button"
              className="native-action-item native-action-item--secondary"
              onClick={launchHost}
            >
              <span>{t("native.openOnPc")}</span>
              <small>Windows Host</small>
            </button>
          </div>
        );
      }}
    </ModalSheet>
  );
}
