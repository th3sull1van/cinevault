/**
 * @module web/src/components/ui/ModalSheet
 * Unified accessible modal/bottom-sheet shell portaled to `document.body`:
 * scroll lock, Escape dismissal, smooth ease-in-out exit transition, and focus restoration.
 */

import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "../../lib/scrollLock";
import { IconClose } from "../Icons";

export interface ModalSheetProps {
  title: ReactNode;
  subtitle?: string;
  headerIcon?: ReactNode;
  size?: "md" | "sm";
  layer?: "modal" | "top";
  closeLabel: string;
  onClose: () => void;
  children: ReactNode | ((requestClose: () => void) => ReactNode);
}

const EXIT_DURATION_MS = 220;

export function ModalSheet({
  title,
  subtitle,
  headerIcon,
  size = "md",
  layer = "modal",
  closeLabel,
  onClose,
  children,
}: ModalSheetProps) {
  useBodyScrollLock();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const invokerRef = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(onClose, EXIT_DURATION_MS);
  }, [onClose]);

  useEffect(() => {
    invokerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      invokerRef.current?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [requestClose]);

  const panelSizeClass = size === "sm" ? "modal-panel--sm" : "modal-panel--narrow";
  const backdropClass = [
    "modal-backdrop",
    layer === "top" ? "modal-backdrop--top" : "",
    closing ? "modal-backdrop--closing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const panelClass = ["modal-panel", panelSizeClass, closing ? "modal-panel--exit" : ""]
    .filter(Boolean)
    .join(" ");

  const node = (
    <div
      className={backdropClass}
      onClick={(e) => {
        e.stopPropagation();
        requestClose();
      }}
    >
      <div
        ref={panelRef}
        className={panelClass}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <button
          type="button"
          className="modal-close"
          onClick={requestClose}
          aria-label={closeLabel}
        >
          <IconClose />
        </button>

        <div className="modal-header">
          <h2 id={titleId} className={headerIcon ? "brand-heading" : undefined}>
            {headerIcon}
            <span>{title}</span>
          </h2>
          {subtitle && <p className="modal-header__sub">{subtitle}</p>}
        </div>

        <div className="modal-body">
          {typeof children === "function" ? children(requestClose) : children}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
