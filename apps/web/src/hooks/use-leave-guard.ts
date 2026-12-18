import { useEffect } from "react";

export const LEAVE_MESSAGE =
  "Es gibt noch eine offene Order, eine offene Position oder einen nicht gespeicherten Trade. Seite trotzdem verlassen?";

/** Something the backtest would lose when the page is left (BT-65, UX-40). */
export function hasUnsavedTrade(s: {
  order: boolean;
  position: boolean;
  /** null: no closed trade waiting; false: closed but not stored yet (saving or failed) */
  lastSaved: boolean | null;
}) {
  return s.order || s.position || s.lastSaved === false;
}

type LinkInfo = { href: string; target: string; download: boolean; button: number; mod: boolean };

/** Does a click on this link take the user to another page (same tab, plain click)? */
export function linkLeavesPage(link: LinkInfo, currentHref: string): boolean {
  if (link.button !== 0 || link.mod || link.download) return false;
  if (link.target && link.target !== "_self") return false;
  if (!link.href || link.href.startsWith("#")) return false;
  let to: URL;
  let from: URL;
  try {
    from = new URL(currentHref);
    to = new URL(link.href, from);
  } catch {
    return false;
  }
  if (to.protocol !== "http:" && to.protocol !== "https:") return false;
  return to.origin !== from.origin || to.pathname + to.search !== from.pathname + from.search;
}

/**
 * While `active`: the browser asks before the tab is closed or reloaded, and a click on an
 * in-app link asks first. (Next's App Router has no navigation hook; links are caught on click.)
 */
export function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // legacy browsers need a value
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented) return;
      const info = {
        href: a.getAttribute("href") ?? "",
        target: a.target,
        download: a.hasAttribute("download"),
        button: e.button,
        mod: e.metaKey || e.ctrlKey || e.shiftKey || e.altKey,
      };
      if (!linkLeavesPage(info, window.location.href)) return;
      if (!window.confirm(LEAVE_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);
}
