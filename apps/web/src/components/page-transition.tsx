"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

const token = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/**
 * Reveal committed pages without delaying navigation or freezing the old screen.
 * After a route change focus moves to <main id="main"> and the new title is announced,
 * so keyboard and screen-reader users learn that the page changed (WCAG 2.4.2, 4.1.3).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const [announcement, setAnnouncement] = useState("");

  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    main.current?.focus({ preventScroll: true });
    // The shell writes document.title in an effect that runs after this one.
    const frame = requestAnimationFrame(() => setAnnouncement(document.title));
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return () => cancelAnimationFrame(frame);
    const animation = main.current?.animate([{ opacity: 0.65 }, { opacity: 1 }], {
      duration: parseFloat(token("--dur-base", "160")),
      easing: token("--ease-out", "ease-out"),
    });
    const settle = () => {
      if (motion.matches) animation?.cancel();
    };
    motion.addEventListener("change", settle);
    return () => {
      cancelAnimationFrame(frame);
      animation?.cancel();
      motion.removeEventListener("change", settle);
    };
  }, [pathname]);

  return (
    <>
      <main
        ref={main}
        id="main"
        tabIndex={-1}
        className="journal-main min-w-0 flex-1 focus:outline-none"
        data-page-transition
      >
        {children}
      </main>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
