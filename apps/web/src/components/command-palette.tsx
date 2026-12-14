"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { dayKeyOf } from "@cronix/journal-core";
import { useApi } from "@/lib/use-api";
import { globalShortcut } from "@/lib/global-shortcuts";
import { cn } from "@/lib/utils";
import { AddTradeDialog } from "./add-trade-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

interface PaletteEntry {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run: () => void;
}

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "⌘ K", action: "Open the command palette (jump to any page or action)" },
  { keys: "N", action: "New trade (not while typing, not in the backtest)" },
  { keys: "?", action: "Show this list" },
  { keys: "⌘ B", action: "Collapse or expand the sidebar" },
  { keys: "⌘ ↵", action: "Save the quick trade form, or insert a pasted transcript" },
  { keys: "⌘ ⇧ V", action: "Paste a transcript next to a note's Dictate button" },
];

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-sm border bg-[var(--surface-2)] px-1.5 py-0.5 text-meta text-muted-foreground">
      {children}
    </kbd>
  );
}

/** Cmd/Ctrl+K palette, N for a new trade and ? for the shortcut list, available on every page. */
export function CommandPalette({
  groups,
}: {
  groups: readonly { title: string; items: readonly { href: string; label: string }[] }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const settings = useApi<{ timeZone: string }>("/api/settings");
  const timeZone = settings.data?.timeZone;
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = globalShortcut(event, event.target as HTMLElement | null, pathname);
      if (!action) return;
      event.preventDefault();
      if (action === "palette") {
        setQuery("");
        setActive(0);
        setPaletteOpen((open) => !open);
      } else if (action === "new-trade") setTradeOpen(true);
      else setHelpOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const go = (href: string) => () => router.push(href);
    return [
      {
        id: "new-trade",
        label: "New trade",
        group: "Actions",
        hint: "N",
        run: () => setTradeOpen(true),
      },
      {
        id: "today-journal",
        label: "Today’s journal",
        group: "Actions",
        // Computed when it runs, so a palette left open past midnight still lands on today.
        run: () =>
          router.push(
            `/journal/${timeZone ? dayKeyOf(new Date().toISOString(), timeZone) : new Date().toLocaleDateString("sv-SE")}`,
          ),
      },
      {
        id: "help",
        label: "Keyboard shortcuts",
        group: "Actions",
        hint: "?",
        run: () => setHelpOpen(true),
      },
      ...groups.flatMap((group) =>
        group.items.map((item) => ({
          id: `page-${item.href}`,
          label: item.label,
          group: group.title,
          run: go(item.href),
        })),
      ),
    ];
  }, [groups, router, timeZone]);
  const shown = entries.filter((entry) =>
    `${entry.label} ${entry.group}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const index = Math.min(active, Math.max(shown.length - 1, 0));
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, paletteOpen]);
  const run = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    setPaletteOpen(false);
    entry.run();
  };

  return (
    <>
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent
          // Spotlight placement: anchored near the top instead of centred (overrides the grid centring).
          className="mt-[max(12vh,64px)] max-h-[calc(100dvh-max(12vh,64px)-16px)] max-w-[min(560px,calc(100vw-32px))] self-start rounded-lg sm:max-w-[min(560px,calc(100vw-32px))]"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>Command palette</DialogTitle>
            <DialogDescription className="sr-only">
              Type to filter, use the arrow keys and Enter to open a page or run an action.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <input
              role="combobox"
              aria-label="Search pages and actions"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={shown[index] ? `${id}-${shown[index].id}` : undefined}
              autoComplete="off"
              spellCheck={false}
              value={query}
              placeholder="Go to a page or run an action…"
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive(Math.min(index + 1, shown.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive(Math.max(index - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  run(shown[index]);
                }
              }}
              className="h-[var(--control-h)] w-full rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-3 text-body placeholder:text-[var(--text-3)] focus-ring"
            />
            <ul
              ref={listRef}
              id={`${id}-list`}
              role="listbox"
              aria-label="Results"
              className="max-h-72 overflow-y-auto overscroll-contain"
            >
              {shown.map((entry, i) => (
                <li
                  key={entry.id}
                  id={`${id}-${entry.id}`}
                  role="option"
                  aria-selected={i === index}
                  onClick={() => run(entry)}
                  onMouseMove={() => setActive(i)}
                  className={cn(
                    "flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-sm px-2 text-body",
                    i === index && "bg-[var(--selected-bg)]",
                  )}
                >
                  <span>{entry.label}</span>
                  <span className="flex items-center gap-2 text-meta text-muted-foreground">
                    {entry.hint && <Kbd>{entry.hint}</Kbd>}
                    {entry.group}
                  </span>
                </li>
              ))}
            </ul>
            {shown.length === 0 && (
              <p role="status" className="px-2 text-body text-muted-foreground">
                Nothing matches “{query}”.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
          </DialogHeader>
          <dl className="grid gap-2">
            {SHORTCUTS.map(({ keys, action }) => (
              <div key={keys} className="flex items-start justify-between gap-4 text-body">
                <dd className="order-2 text-right text-muted-foreground">{action}</dd>
                <dt className="order-1 shrink-0">
                  <Kbd>{keys}</Kbd>
                </dt>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
      <AddTradeDialog
        open={tradeOpen}
        onOpenChange={setTradeOpen}
        onSaved={() => {
          // Pages load their data with useApi; a reload is the simplest way to show the new trade.
          if (pathname === "/" || pathname === "/trades") window.location.reload();
          else router.push("/trades");
        }}
      />
    </>
  );
}
