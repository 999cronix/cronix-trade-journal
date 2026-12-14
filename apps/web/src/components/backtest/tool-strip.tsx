"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CalendarRange,
  ChevronRight,
  Equal,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Magnet,
  Minus,
  MousePointer2,
  MoveDiagonal,
  MoveRight,
  MoveVertical,
  PencilLine,
  Percent,
  Redo2,
  Scaling,
  SeparatorVertical,
  Slash,
  Square,
  Trash2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { TOOL_GROUPS, type ToolDef } from "./drawing-tools";

export const TOOL_ICONS: Record<string, LucideIcon> = {
  trend: Slash,
  ray: ArrowUpRight,
  extended: MoveDiagonal,
  hline: Minus,
  hray: MoveRight,
  vline: SeparatorVertical,
  channel: Equal,
  fib: Percent,
  rect: Square,
  arrow: ArrowUpRight,
  text: Type,
  priceRange: MoveVertical,
  dateRange: CalendarRange,
  datePriceRange: Scaling,
};

export type MagnetMode = "normal" | "weak_magnet" | "strong_magnet";
const MAGNET_LABEL: Record<MagnetMode, string> = {
  normal: "Magnet aus",
  weak_magnet: "Schwacher Magnet",
  strong_magnet: "Starker Magnet (rastet an OHLC ein)",
};

/** Keyboard shortcuts of the drawing tools (see `lib/backtest-keys`); labels in drawing-tools stay plain. */
const SHORTCUT_HINT: Record<string, string> = { trend: "Alt+T", hline: "Alt+H", fib: "Alt+F" };
const hinted = (t: { id: string; label: string }) =>
  SHORTCUT_HINT[t.id] ? `${t.label} (${SHORTCUT_HINT[t.id]})` : t.label;

/**
 * TradingView's left toolbar: one button per tool group showing the last tool used, a
 * flyout with the whole group, then magnet / keep drawing / lock / hide / undo / redo / clear.
 */
export function ToolStrip({
  active,
  onPick,
  onCursor,
  magnet,
  onMagnet,
  stay,
  onStay,
  locked,
  onLock,
  hidden,
  onHide,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  onClear,
  children,
}: {
  /** id of the tool being drawn right now */
  active: string | null;
  onPick: (tool: ToolDef) => void;
  onCursor: () => void;
  magnet: MagnetMode;
  onMagnet: (m: MagnetMode) => void;
  stay: boolean;
  onStay: () => void;
  locked: boolean;
  onLock: () => void;
  hidden: boolean;
  onHide: () => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  onClear: () => void;
  /** position tools and the default-style picker, between the groups and the switches */
  children?: ReactNode;
}) {
  const [last, setLast] = useState<Record<string, string>>(() =>
    Object.fromEntries(TOOL_GROUPS.map((g) => [g.id, g.tools[0]!.id])),
  );
  const pick = (groupId: string, tool: ToolDef) => {
    setLast((l) => ({ ...l, [groupId]: tool.id }));
    onPick(tool);
  };
  const nextMagnet: Record<MagnetMode, MagnetMode> = {
    normal: "weak_magnet",
    weak_magnet: "strong_magnet",
    strong_magnet: "normal",
  };

  return (
    <div className="relative flex w-10 shrink-0 flex-col items-center gap-0.5 rounded-lg border bg-card py-1.5">
      <StripButton label="Cursor (Esc)" active={!active} onClick={onCursor}>
        <MousePointer2 className="size-4" />
      </StripButton>
      {TOOL_GROUPS.map((group) => {
        const current = group.tools.find((t) => t.id === last[group.id]) ?? group.tools[0]!;
        const Icon = TOOL_ICONS[current.id] ?? PencilLine;
        return (
          <div key={group.id} className="group/tool relative">
            <StripButton
              label={hinted(current)}
              active={group.tools.some((t) => t.id === active)}
              onClick={() => pick(group.id, current)}
            >
              <Icon className="size-4" />
            </StripButton>
            {group.tools.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`${group.label}: alle Werkzeuge`}
                  className="absolute -right-3 bottom-0 z-[var(--z-sticky)] flex size-6 items-center justify-center rounded-sm text-muted-foreground opacity-60 hover:bg-accent hover:opacity-100 group-hover/tool:opacity-100"
                >
                  <ChevronRight className="size-2.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="start" className="min-w-48">
                  <div className="px-2 py-1 text-meta text-muted-foreground">{group.label}</div>
                  {group.tools.map((t) => {
                    const ToolIcon = TOOL_ICONS[t.id] ?? PencilLine;
                    return (
                      <DropdownMenuItem
                        key={t.id}
                        onSelect={() => pick(group.id, t)}
                        className={cn("gap-2", t.id === current.id && "text-brand")}
                      >
                        <ToolIcon className="size-4" /> {hinted(t)}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        );
      })}
      <div className="my-1 h-px w-6 bg-border" />
      {children}
      <div className="my-1 h-px w-6 bg-border" />
      <StripButton
        label={`${MAGNET_LABEL[magnet]} – klicken zum Wechseln`}
        active={magnet !== "normal"}
        onClick={() => onMagnet(nextMagnet[magnet])}
      >
        <span className="relative">
          <Magnet className="size-4" />
          {magnet === "strong_magnet" && (
            <span className="absolute -right-1 -top-1 text-meta">S</span>
          )}
        </span>
      </StripButton>
      <StripButton label="Im Zeichenmodus bleiben" active={stay} onClick={onStay}>
        <PencilLine className="size-4" />
      </StripButton>
      <StripButton
        label={locked ? "Zeichnungen entsperren" : "Alle Zeichnungen sperren"}
        active={locked}
        onClick={onLock}
      >
        {locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
      </StripButton>
      <StripButton
        label={hidden ? "Zeichnungen einblenden" : "Alle Zeichnungen ausblenden"}
        active={hidden}
        onClick={onHide}
      >
        {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </StripButton>
      <StripButton label="Rückgängig (Strg/Cmd+Z)" disabled={!canUndo} onClick={onUndo}>
        <Undo2 className="size-4" />
      </StripButton>
      <StripButton label="Wiederholen (Strg/Cmd+Shift+Z)" disabled={!canRedo} onClick={onRedo}>
        <Redo2 className="size-4" />
      </StripButton>
      <StripButton label="Alle Zeichnungen löschen" onClick={onClear}>
        <Trash2 className="size-4" />
      </StripButton>
    </div>
  );
}

export function StripButton({
  label,
  active,
  disabled,
  children,
  onClick,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35",
        active && "bg-brand/15 text-brand hover:bg-brand/20 hover:text-brand",
      )}
    >
      {children}
    </button>
  );
}
