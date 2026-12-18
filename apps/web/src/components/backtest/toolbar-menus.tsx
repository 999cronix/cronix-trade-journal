"use client";

import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CalendarClock, Camera, Check, Keyboard, Layers, Settings2, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FIB_LEVEL_CHOICES } from "@/lib/backtest-practice";
import type { LevelGroups } from "@/lib/trainer-levels";

/** Same look as the replay toolbar buttons (`ToolbarButton` in replay-trainer). */
const TRIGGER =
  "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

export type LevelGroup = keyof LevelGroups;

/** How many chart layers are on: sessions, previous highs/lows, SMT (WB-41 counts these). */
export const activeLayerCount = (sessions: boolean, levels: LevelGroups, smtOn: boolean) =>
  Number(sessions) + Object.values(levels).filter(Boolean).length + Number(smtOn);

/** A layer switch that keeps the menu open; the check mark and aria-checked carry the state. */
function LayerItem({
  on,
  onToggle,
  children,
}: {
  on: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem
      role="menuitemcheckbox"
      aria-checked={on}
      onSelect={(e) => {
        e.preventDefault();
        onToggle();
      }}
      className="gap-2"
    >
      <Check className={on ? "size-3.5 shrink-0" : "invisible size-3.5 shrink-0"} />
      {children}
    </DropdownMenuItem>
  );
}

/** Overlays of the chart: sessions, previous highs and lows, the SMT compare chart. */
export function LayersMenu({
  disabled,
  sessions,
  onSessions,
  levels,
  onLevel,
  smt,
}: {
  disabled: boolean;
  sessions: boolean;
  onSessions: () => void;
  levels: LevelGroups;
  onLevel: (g: LevelGroup) => void;
  /** Omitted when the symbol has no partner index. */
  smt?: { available: boolean; on: boolean; onToggle: () => void };
}) {
  const levelItems: [LevelGroup, string][] = [
    ["day", "Vortag Hoch/Tief (PD)"],
    ["week", "Vorwoche (PW)"],
    ["month", "Vormonat (PM)"],
    ["year", "Vorjahr + aktuelles Jahr (PY)"],
  ];
  const active = activeLayerCount(sessions, levels, !!(smt?.available && smt.on));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} className={TRIGGER}>
        <Layers className="size-3.5" /> Ebenen
        <span className="text-muted-foreground">{active} aktiv</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-56"
        // arrows, space and escape belong to the menu, not to the replay shortcuts
        onKeyDown={(e) => e.stopPropagation()}
      >
        <LayerItem on={sessions} onToggle={onSessions}>
          Sessions (Asia/London/NY Hoch/Tief)
        </LayerItem>
        {levelItems.map(([g, label]) => (
          <LayerItem key={g} on={levels[g]} onToggle={() => onLevel(g)}>
            {label}
          </LayerItem>
        ))}
        {smt?.available && (
          <LayerItem on={smt.on} onToggle={smt.onToggle}>
            SMT-Divergenz (zweiter Chart)
          </LayerItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Replay settings: exit screenshot, blind mode, fib level set. */
export function SettingsMenu({
  screenshots,
  onScreenshots,
  singleKeys,
  onSingleKeys,
  blind,
  onBlind,
  fibLevels,
  onFibLevel,
}: {
  screenshots: boolean;
  onScreenshots: (v: boolean) => void;
  singleKeys: boolean;
  onSingleKeys: (v: boolean) => void;
  blind: boolean;
  onBlind: (v: boolean) => void;
  fibLevels: number[];
  onFibLevel: (level: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Replay-Einstellungen"
        title="Replay-Einstellungen"
        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
      >
        <Settings2 className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-56"
        // arrows, space and escape belong to the menu, not to the replay shortcuts
        onKeyDown={(e) => e.stopPropagation()}
      >
        <LayerItem on={screenshots} onToggle={() => onScreenshots(!screenshots)}>
          <Camera className="size-3.5" /> Chart-Screenshot bei jedem Exit
        </LayerItem>
        <LayerItem on={singleKeys} onToggle={() => onSingleKeys(!singleKeys)}>
          <Keyboard className="size-3.5" /> Einzeltasten-Kürzel (B, S, P, Leertaste)
        </LayerItem>
        <LayerItem on={blind} onToggle={() => onBlind(!blind)}>
          Blind-Modus (Datum, Uhrzeit und Kontrakt ausblenden)
        </LayerItem>
        <div className="px-2 pb-1 pt-2 text-meta text-muted-foreground">Fib-Stufen</div>
        {FIB_LEVEL_CHOICES.filter((lv) => lv !== 0 && lv !== 1).map((lv) => (
          <LayerItem key={lv} on={fibLevels.includes(lv)} onToggle={() => onFibLevel(lv)}>
            <span className="font-mono">{lv}</span>
          </LayerItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Jump the replay head to a date and time, or to a random trading day. */
export function JumpMenu({
  date,
  onDate,
  time,
  onTime,
  disabled,
  jumpDisabled,
  jumpTitle,
  onJump,
  onRandom,
  randomDisabled,
  randomTitle,
}: {
  date: string;
  onDate: (v: string) => void;
  time: string;
  onTime: (v: string) => void;
  disabled: boolean;
  jumpDisabled: boolean;
  jumpTitle: string;
  onJump: () => void;
  onRandom: () => void;
  randomDisabled: boolean;
  randomTitle: string;
}) {
  // a popover, not a dropdown: typing in the date and time fields must not move menu focus
  return (
    <Popover.Root>
      <Popover.Trigger disabled={disabled} className={TRIGGER}>
        <CalendarClock className="size-3.5" /> Springen
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="journal-popup journal-menu-surface z-[var(--z-popover)] w-64 max-w-[calc(100vw-24px)] rounded-lg border bg-popover p-3 text-popover-foreground outline-none"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Datum"
              value={date}
              onChange={(e) => onDate(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-meta [color-scheme:light] dark:[color-scheme:dark]"
            />
            <input
              type="time"
              aria-label="Uhrzeit"
              value={time}
              onChange={(e) => onTime(e.target.value)}
              className="h-7 w-[84px] rounded-md border border-input bg-transparent px-2 text-meta [color-scheme:light] dark:[color-scheme:dark]"
            />
          </div>
          <div className="mt-2 grid gap-1.5">
            <Button size="sm" disabled={jumpDisabled} title={jumpTitle} onClick={onJump}>
              Zum Zeitpunkt springen
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={randomDisabled}
              title={randomTitle}
              onClick={onRandom}
            >
              <Shuffle /> Zufälliger Tag
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Leertaste / Shift+↓", "Play / Pause"],
  ["→", "Eine Kerze vor"],
  ["←", "Eine Kerze zurück"],
  ["B / S", "Long- / Short-Ticket öffnen"],
  ["Alt+T / Alt+H / Alt+F", "Trendlinie / Horizontale / Fib"],
  ["P", "Chart-Screenshot speichern"],
  ["Esc", "Zeichnen oder Auswahl abbrechen"],
  ["Entf", "Gewählte Zeichnung oder Order löschen"],
  ["Cmd/Strg+Z, Cmd/Strg+Shift+Z", "Rückgängig / Wiederholen"],
];

/** Overview of every keyboard shortcut of the replay (BT-32). */
export function ShortcutsMenu() {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Tastaturkürzel"
        title="Tastaturkürzel"
        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Keyboard className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="journal-popup journal-menu-surface z-[var(--z-popover)] w-80 max-w-[calc(100vw-24px)] rounded-lg border bg-popover p-3 text-popover-foreground outline-none"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <dl className="space-y-1.5 text-meta">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="flex items-baseline justify-between gap-3">
                <dt className="font-mono text-foreground">{keys}</dt>
                <dd className="text-right text-muted-foreground">{what}</dd>
              </div>
            ))}
          </dl>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
