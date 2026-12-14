"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { DRAW_COLORS } from "./chart-overlays";
import {
  CAN_EXTEND,
  CAN_TEXT,
  SELF_COLORED,
  TOOL_GROUPS,
  type Dash,
  type DrawStyle,
  type Extend,
} from "./drawing-tools";

export interface EditedDrawing {
  id: string;
  name: string;
  style: DrawStyle;
  points: { timestamp: number; value: number; dataIndex?: number }[];
}

const NAMES: Record<string, string> = Object.fromEntries(
  TOOL_GROUPS.flatMap((g) => g.tools).map((t) => [t.overlay, t.label]),
);

/**
 * TradingView-like settings of one drawing (double-click it): Stil, Text, Koordinaten.
 * Changes preview live; Abbrechen restores the drawing as it was.
 */
export function DrawingSettings({
  drawing,
  tab,
  onPreview,
  onClose,
}: {
  drawing: EditedDrawing;
  tab?: "style" | "text" | "coords";
  onPreview: (d: EditedDrawing) => void;
  onClose: (commit: boolean) => void;
}) {
  const [d, setD] = useState(drawing);
  const update = (next: EditedDrawing) => {
    setD(next);
    onPreview(next);
  };
  const style = (change: Partial<DrawStyle>) => update({ ...d, style: { ...d.style, ...change } });
  const hasText = CAN_TEXT.has(d.name);
  const colored = !SELF_COLORED.has(d.name);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{NAMES[d.name] ?? "Zeichnung"}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue={tab ?? (colored ? "style" : "coords")}>
          <TabsList>
            {colored && <TabsTrigger value="style">Stil</TabsTrigger>}
            {hasText && <TabsTrigger value="text">Text</TabsTrigger>}
            <TabsTrigger value="coords">Koordinaten</TabsTrigger>
          </TabsList>

          <TabsContent value="style" className="space-y-4">
            <Row label="Farbe">
              <div className="flex flex-wrap items-center gap-1.5">
                {DRAW_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Farbe ${c}`}
                    onClick={() => style({ color: c })}
                    className={cn(
                      "size-6 rounded-full border border-border",
                      d.style.color === c &&
                        "ring-2 ring-ring ring-offset-1 ring-offset-background",
                    )}
                    style={{ background: c }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Eigene Farbe"
                  value={d.style.color}
                  onChange={(e) => style({ color: e.target.value })}
                  className="size-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </div>
            </Row>
            <Row label="Stärke">
              <Choice
                options={[1, 2, 3, 4].map((w) => [w, `${w}px`] as const)}
                value={d.style.width}
                onPick={(width) => style({ width })}
              />
            </Row>
            <Row label="Linie">
              <Choice
                options={
                  [
                    ["solid", "Durchgezogen"],
                    ["dashed", "Gestrichelt"],
                    ["dotted", "Gepunktet"],
                  ] as [Dash, string][]
                }
                value={d.style.dash}
                onPick={(dash) => style({ dash })}
              />
            </Row>
            {CAN_EXTEND.has(d.name) && (
              <Row label="Verlängern">
                <Choice
                  options={
                    [
                      ["none", "Nein"],
                      ["left", "Links"],
                      ["right", "Rechts"],
                      ["both", "Beide"],
                    ] as [Extend, string][]
                  }
                  value={d.style.extend ?? "none"}
                  onPick={(extend) => style({ extend })}
                />
              </Row>
            )}
          </TabsContent>

          {hasText && (
            <TabsContent value="text" className="space-y-3">
              <Textarea
                autoFocus
                rows={3}
                placeholder="Text eingeben"
                value={d.style.text ?? ""}
                onChange={(e) => style({ text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onClose(true);
                }}
              />
              <Row label="Größe">
                <Choice
                  options={[12, 14, 18, 24].map((n) => [n, String(n)] as const)}
                  value={d.style.textSize}
                  onPick={(textSize) => style({ textSize })}
                />
              </Row>
            </TabsContent>
          )}

          <TabsContent value="coords" className="space-y-2">
            {d.points.map((p, i) => (
              <div
                key={i}
                className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 text-body"
              >
                <span className="text-meta text-muted-foreground">Punkt {i + 1}</span>
                <input
                  aria-label={`Preis Punkt ${i + 1}`}
                  inputMode="decimal"
                  defaultValue={p.value.toFixed(2)}
                  onChange={(e) => {
                    const value = Number(e.target.value.replace(",", "."));
                    if (!Number.isFinite(value)) return;
                    update({
                      ...d,
                      points: d.points.map((q, j) => (j === i ? { ...q, value } : q)),
                    });
                  }}
                  className="h-8 rounded-md border bg-background px-2 font-mono text-body"
                />
                <span className="font-mono text-meta text-muted-foreground">
                  {new Date(p.timestamp).toLocaleString("de-DE", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </TabsContent>
        </Tabs>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onClose(false)}>
            Abbrechen
          </Button>
          <Button onClick={() => onClose(true)}>OK</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
      <span className="text-meta text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Choice<T extends string | number>({
  options,
  value,
  onPick,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-0.5">
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onPick(v)}
          className={cn(
            "rounded-md px-2 py-1 text-meta text-muted-foreground transition-colors hover:text-foreground",
            value === v && "bg-brand/15 text-brand",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
