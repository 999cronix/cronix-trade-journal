"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { FILTER_KEYS } from "@cronix/journal-core";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  BookText,
  CalendarDays,
  Import,
  LayoutDashboard,
  ListOrdered,
  NotebookPen,
  Settings,
  ListChecks,
  BookmarkPlus,
  Wallet,
  Landmark,
  FlaskConical,
  ClipboardList,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PrivacyToggle } from "./privacy";
import { ThemeToggle } from "./theme";
import { CommandPalette } from "./command-palette";
import { ScreenshotCatcher } from "./screenshot-catcher";
import { PageTransition } from "./page-transition";
import { Button } from "./ui/button";
import { HoverHint } from "./ui/tooltip";

// Four groups in the order of the working day, at most four entries each (docs/plan 06 section 12).
const NAV_GROUPS = [
  {
    title: "Today",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/plans", label: "Trade plans", icon: ClipboardList },
      { href: "/journal", label: "Daily journal", icon: NotebookPen },
      { href: "/trades", label: "Trades", icon: ListOrdered },
    ],
  },
  {
    title: "Review",
    items: [
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/missed", label: "Missed trades", icon: BookmarkPlus },
      { href: "/notebook", label: "Notebook", icon: BookText },
    ],
  },
  {
    title: "Practice",
    items: [
      { href: "/backtest", label: "Backtest", icon: FlaskConical },
      { href: "/playbooks", label: "Playbooks", icon: BookOpen },
      { href: "/progress", label: "Learn", icon: ListChecks },
      { href: "/rules", label: "Rules", icon: ScrollText },
    ],
  },
  {
    title: "Account",
    items: [
      { href: "/prop-firms", label: "Prop firms", icon: Landmark },
      { href: "/import", label: "Import", icon: Import },
      { href: "/accounts", label: "Accounts", icon: Wallet },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

const NAV_ITEMS = NAV_GROUPS.flatMap((group) => [...group.items]);

/** "<Page> · Journal": every route gets its own tab title (WCAG 2.4.2). */
export function pageTitle(pathname: string): string {
  if (pathname === "/login") return "Sign in · Journal";
  const match = NAV_ITEMS.filter(({ href }) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`),
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return match ? `${match.label} · Journal` : "Journal";
}

const isActive = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

const SIDEBAR_COLLAPSED_KEY = "journal-sidebar-collapsed-v1";

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  collapsed = false,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  collapsed?: boolean;
}) {
  return (
    <HoverHint content={collapsed ? label : null} side="right">
      <Link
        href={href}
        // The text label is hidden when the sidebar is collapsed, the name stays (WCAG 4.1.2).
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "journal-sidebar-nav-link relative flex items-center gap-2 rounded-sm px-2 text-body transition-colors focus-ring",
          active
            ? "bg-[var(--selected-bg)] font-semibold text-foreground before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-xs before:bg-[var(--focus)]"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        <Icon className="size-4" />
        <span className="journal-sidebar-label">{label}</span>
      </Link>
    </HoverHint>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    // The pages are client components, so Next only knows the fallback title and writes it
    // again whenever a route's metadata resolves. Keep ours on top.
    const title = pageTitle(pathname);
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pathname]);
  useEffect(() => {
    // Browser chrome follows the theme: theme-color = --surface-0 (DES-08).
    const sync = () => {
      const value = getComputedStyle(document.documentElement)
        .getPropertyValue("--surface-0")
        .trim();
      if (value) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", value);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  useEffect(() => {
    const read = () => {
      try {
        setSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true");
      } catch {
        setSidebarCollapsed(false);
      } finally {
        setSidebarReady(true);
      }
    };
    read();
    const sync = (event: StorageEvent) => {
      if (event.key === SIDEBAR_COLLAPSED_KEY || event.key === null) read();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "b") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  function toggleSidebar() {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // The interaction still works when storage is unavailable.
      }
      return next;
    });
  }
  const filterQuery = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = search.get(key);
    if (value) filterQuery.set(key, value);
  }
  if (search.get("range")) filterQuery.set("range", search.get("range")!);
  if (pathname === "/login") return <>{children}</>;
  const navigation = (idPrefix: string, collapsed = false) => (
    <nav
      aria-label="Journal navigation"
      className="journal-sidebar-navigation min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-2"
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) setMenuOpen(false);
      }}
    >
      {NAV_GROUPS.map((group) => (
        <div
          key={group.title}
          role="group"
          aria-labelledby={`${idPrefix}-group-${group.title}`}
          className="journal-sidebar-group space-y-0.5"
        >
          <div
            id={`${idPrefix}-group-${group.title}`}
            className="journal-sidebar-group-title text-meta"
          >
            {group.title}
          </div>
          {group.items.map(({ href, label, icon }) => (
            <NavLink
              key={href}
              href={href === "/prop-firms" || !filterQuery.size ? href : `${href}?${filterQuery}`}
              label={label}
              icon={icon}
              collapsed={collapsed}
              active={isActive(href, pathname)}
            />
          ))}
        </div>
      ))}
    </nav>
  );
  const footer = (
    <div className="journal-sidebar-footer border-t p-3 text-meta text-[var(--text-3)]">
      Not investment advice.
    </div>
  );
  return (
    <div className="journal-shell min-h-dvh lg:flex">
      <a
        href="#main"
        className="sr-only text-body focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[var(--z-toast)] focus:rounded-sm focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground focus-ring"
      >
        Skip to content
      </a>
      <header className="journal-mobile-header sticky top-0 z-[var(--z-header)] flex h-[var(--header-h)] items-center gap-2 border-b bg-background px-3 lg:hidden">
        <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogPrimitive.Trigger asChild>
            <Button variant="ghost" size="icon" className="shrink-0" aria-label="Open navigation">
              <Menu />
            </Button>
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="journal-nav-overlay fixed inset-0 z-[var(--z-overlay)] bg-[var(--scrim)] backdrop-blur-sm" />
            <DialogPrimitive.Content
              className="journal-nav-drawer fixed inset-y-0 left-0 z-[var(--z-modal)] flex w-[min(288px,calc(100vw-40px))] flex-col bg-popover text-popover-foreground shadow-modal"
              aria-describedby={undefined}
            >
              <div className="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b px-4">
                <DialogPrimitive.Title className="text-title">
                  Cronix Trade Journal
                </DialogPrimitive.Title>
                <DialogPrimitive.Close asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto"
                    aria-label="Close navigation"
                  >
                    <X />
                  </Button>
                </DialogPrimitive.Close>
              </div>
              {navigation("drawer")}
              <div className="border-t p-3">
                <PrivacyToggle />
              </div>
              {footer}
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
        <Link
          href="/"
          className="mr-auto flex min-h-8 min-w-0 items-center gap-2 text-title focus-ring"
        >
          <span className="truncate">Cronix Trade Journal</span>
        </Link>
        <PrivacyToggle compact />
        <ThemeToggle iconOnly />
      </header>
      <aside
        className="journal-desktop-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card lg:flex"
        data-collapsed={sidebarCollapsed}
        data-ready={sidebarReady}
      >
        <div className="journal-sidebar-header relative flex h-[var(--header-h)] shrink-0 items-center border-b">
          <Link
            href="/"
            className="journal-sidebar-home flex h-full min-w-0 items-center gap-2 focus-ring"
          >
            <span className="journal-sidebar-brand-label text-title">Cronix Trade Journal</span>
          </Link>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="journal-sidebar-trigger absolute size-7 rounded-full bg-background"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            aria-keyshortcuts="Meta+B Control+B"
            title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar (⌘B)`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-3.5" />
            ) : (
              <PanelLeftClose className="size-3.5" />
            )}
          </Button>
        </div>
        {navigation("sidebar", sidebarCollapsed)}
        <div className="journal-sidebar-privacy border-t p-3">
          <div className="w-full space-y-1">
            <ThemeToggle iconOnly={sidebarCollapsed} />
            <PrivacyToggle iconOnly={sidebarCollapsed} />
          </div>
        </div>
        {footer}
      </aside>
      <PageTransition>{children}</PageTransition>
      <CommandPalette groups={NAV_GROUPS} />
      <ScreenshotCatcher />
    </div>
  );
}
