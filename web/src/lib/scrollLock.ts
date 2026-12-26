/**
 * @module web/src/lib/scrollLock
 * Ref-counted background body scroll lock preventing scroll chaining on iOS Safari PWA and desktop
 * while modals or bottom sheets are open, preserving exact scroll position on close.
 */

import { useEffect } from "react";

interface ScrollLockEnv {
  doc: {
    documentElement: {
      clientWidth: number;
      style: { overflow: string };
    };
    body: {
      style: {
        overflow: string;
        position: string;
        top: string;
        left: string;
        right: string;
        width: string;
        paddingRight: string;
      };
    };
  };
  win: {
    scrollY: number;
    innerWidth: number;
    scrollTo: (x: number, y: number) => void;
  };
}

/** Creates an isolated, ref-counted body scroll locker (injectable env for unit tests). */
export function createBodyScrollLocker(env?: ScrollLockEnv) {
  let count = 0;
  let savedScrollY = 0;
  let savedHtmlOverflow = "";
  let savedBodyStyles = {
    overflow: "",
    position: "",
    top: "",
    left: "",
    right: "",
    width: "",
    paddingRight: "",
  };

  function getEnv(): ScrollLockEnv | null {
    if (env) return env;
    if (typeof document === "undefined" || typeof window === "undefined") return null;
    return { doc: document, win: window };
  }

  return function acquire(): () => void {
    const activeEnv = getEnv();
    if (!activeEnv) return () => {};

    if (count === 0) {
      const { doc, win } = activeEnv;
      savedScrollY = win.scrollY;
      savedHtmlOverflow = doc.documentElement.style.overflow;
      savedBodyStyles = {
        overflow: doc.body.style.overflow,
        position: doc.body.style.position,
        top: doc.body.style.top,
        left: doc.body.style.left,
        right: doc.body.style.right,
        width: doc.body.style.width,
        paddingRight: doc.body.style.paddingRight,
      };

      const scrollbarW = Math.max(0, win.innerWidth - doc.documentElement.clientWidth);
      doc.documentElement.style.overflow = "hidden";
      doc.body.style.overflow = "hidden";
      doc.body.style.position = "fixed";
      doc.body.style.top = `-${savedScrollY}px`;
      doc.body.style.left = "0";
      doc.body.style.right = "0";
      doc.body.style.width = "100%";
      if (scrollbarW > 0) {
        doc.body.style.paddingRight = `${scrollbarW}px`;
      }
    }

    count += 1;
    let released = false;

    return () => {
      if (released) return;
      released = true;
      count = Math.max(0, count - 1);
      if (count === 0) {
        const { doc, win } = activeEnv;
        doc.documentElement.style.overflow = savedHtmlOverflow;
        doc.body.style.overflow = savedBodyStyles.overflow;
        doc.body.style.position = savedBodyStyles.position;
        doc.body.style.top = savedBodyStyles.top;
        doc.body.style.left = savedBodyStyles.left;
        doc.body.style.right = savedBodyStyles.right;
        doc.body.style.width = savedBodyStyles.width;
        doc.body.style.paddingRight = savedBodyStyles.paddingRight;
        win.scrollTo(0, savedScrollY);
      }
    };
  };
}

const defaultAcquire = createBodyScrollLocker();

/** Locks the background document scroll while this component is mounted and `active` is true. */
export function useBodyScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return;
    return defaultAcquire();
  }, [active]);
}
