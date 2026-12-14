"use client";

import { useState } from "react";
import { Archive, ChevronRight, ImageIcon, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  assetFor,
  assetsFor,
  customAsset,
  OTHER_KEY,
  periodKey,
  type Horizon,
  type OutlookAsset,
} from "@/lib/outlook-assets";
import { planMetrics } from "@/lib/trade-plan";
import { postJson, useApi } from "@/lib/use-api";
import { DirectionBadge } from "./direction-badge";
import { NewsToday } from "./news-today";
import { MarketRulesPanel } from "./market-rule-hints";
import { WeekType } from "./week-type";
import { stateLabel } from "@/lib/market-rules";
import { useConfirm } from "@/components/ui/use-confirm";
import type { PlanListItem } from "./types";

const SHOWN = 3;

/**
 * The outlook: today's news, then every asset in order. Assets with a plan or a chart show
 * their picture and plan titles; the rest are slim rows. Your own assets sit at the end.
 */
export function AssetGrid({
  plans,
  horizon,
  extra,
  onExtraChanged,
  onOpenAsset,
  onOpenArchive,
  onOpenEvents,
}: {
  plans: PlanListItem[];
  horizon: Horizon;
  extra: OutlookAsset[];
  onExtraChanged: () => void;
  onOpenAsset: (key: string) => void;
  onOpenArchive: () => void;
  onOpenEvents: () => void;
}) {
  const { data } = useApi<{ covers: Record<string, string>; states: Record<string, string> }>(
    `/api/outlooks?horizon=${horizon}&period=${periodKey(horizon, new Date())}`,
  );
  const covers = data?.covers ?? {};
  const states = data?.states ?? {};
  const { ask, dialog } = useConfirm();
  const [removeError, setRemoveError] = useState("");
  const open = plans.filter((p) => p.status === "planned" && p.horizon === horizon);
  const hasOther = open.some((p) => assetFor(p.symbol, extra) === OTHER_KEY);
  const assets = [
    ...assetsFor(horizon, extra).map((a) => ({
      key: a.key,
      label: a.label,
      custom: extra.some((e) => e.key === a.key),
    })),
    ...(hasOther ? [{ key: OTHER_KEY, label: "Other", custom: false }] : []),
  ].map((a) => ({ ...a, plans: open.filter((p) => assetFor(p.symbol, extra) === a.key) }));

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      {dialog}
      <NewsToday onSearch={onOpenEvents} />
      {horizon === "weekly" && <WeekType />}
      <MarketRulesPanel showPairs={horizon === "weekly"} />

      <section aria-label="Assets" className="space-y-2">
        {assets.map((a) => (
          <AssetRow
            key={a.key}
            label={a.label}
            cover={covers[a.key] ?? null}
            state={states[a.key] ? stateLabel(a.key, states[a.key]!) : ""}
            plans={a.plans}
            onClick={() => onOpenAsset(a.key)}
            onRemove={
              a.custom
                ? async () => {
                    const ok = await ask({
                      title: `Remove ${a.label}?`,
                      description:
                        "It leaves your asset list. Plans and charts you saved for it stay in the archive.",
                      confirm: "Remove asset",
                    });
                    if (!ok) return;
                    setRemoveError("");
                    try {
                      await postJson(
                        "/api/outlook-assets",
                        { assets: extra.filter((e) => e.key !== a.key) },
                        "PUT",
                      );
                      onExtraChanged();
                    } catch (cause) {
                      setRemoveError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not remove the asset. Try again.",
                      );
                    }
                  }
                : undefined
            }
          />
        ))}
      </section>

      {removeError && (
        <p role="alert" className="text-body text-loss-text">
          {removeError}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <AddAsset extra={extra} onAdded={onExtraChanged} />
        <Button variant="ghost" size="sm" onClick={onOpenArchive}>
          <Archive /> Archive
        </Button>
      </div>
    </div>
  );
}

function AddAsset({ extra, onAdded }: { extra: OutlookAsset[]; onAdded: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState("");
  const [error, setError] = useState("");

  const add = async () => {
    const asset = customAsset(name, aliases, extra);
    if (!asset) {
      setError("Enter a name that is not in the list yet.");
      return;
    }
    try {
      await postJson("/api/outlook-assets", { assets: [...extra, asset] }, "PUT");
      setName("");
      setAliases("");
      setError("");
      setAdding(false);
      onAdded();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add the asset. Try again.");
    }
  };

  if (!adding)
    return (
      <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
        <Plus /> Add asset
      </Button>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <input
        autoFocus
        aria-label="Asset name"
        placeholder="Name, e.g. LINK"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-9 w-40 rounded-md border bg-background px-2 text-body"
      />
      <input
        aria-label="Other symbols"
        placeholder="Other symbols, e.g. LINKUSDT (optional)"
        value={aliases}
        onChange={(e) => setAliases(e.target.value)}
        className="h-9 w-64 rounded-md border bg-background px-2 text-body"
      />
      <Button type="submit" size="sm">
        Add
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
        Cancel
      </Button>
      {error && <p className="w-full text-meta text-loss-text">{error}</p>}
    </form>
  );
}

function AssetRow({
  label,
  cover,
  state,
  plans,
  onClick,
  onRemove,
}: {
  label: string;
  cover: string | null;
  /** The market state set on this period's outlook, as a label; empty when none. */
  state: string;
  plans: PlanListItem[];
  onClick: () => void;
  onRemove?: () => void;
}) {
  const empty = plans.length === 0 && !cover && !state;
  return (
    <div className="group relative">
      <div
        className={
          empty
            ? "flex w-full items-center gap-3 rounded-lg border bg-card px-4 py-3 text-left transition-colors group-hover:border-[var(--border-strong)]"
            : "grid w-full grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-4 rounded-lg border bg-card p-3 text-left transition-colors group-hover:border-[var(--border-strong)] sm:grid-cols-[10rem_minmax(0,1fr)_auto]"
        }
      >
        {empty ? (
          <>
            <span className="text-body font-semibold">{label}</span>
            <span className="text-meta text-muted-foreground">Nothing yet</span>
            <ChevronRight className="ml-auto size-4 text-muted-foreground" aria-hidden />
          </>
        ) : (
          <>
            <div className="flex aspect-[16/9] items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
              {cover ? (
                <img src={`/api/attachments/${cover}`} alt="" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-5 text-muted-foreground/60" aria-hidden />
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="text-title font-semibold">{label}</div>
              {state && <div className="text-meta text-muted-foreground">State: {state}</div>}
              {plans.length === 0 && (
                <div className="text-meta text-muted-foreground">
                  Chart saved, no trade plan yet
                </div>
              )}
              {plans.slice(0, SHOWN).map((p) => {
                const rr = planMetrics(p, null).rr;
                return (
                  <div key={p.id} className="flex min-w-0 items-center gap-2 text-body">
                    <DirectionBadge direction={p.direction} />
                    <span className="min-w-0 flex-1 truncate">{p.title || "Untitled"}</span>
                    {rr != null && (
                      <span className="font-mono text-meta tabular-nums text-muted-foreground">
                        {rr.toFixed(1)}R
                      </span>
                    )}
                  </div>
                );
              })}
              {plans.length > SHOWN && (
                <div className="text-meta text-muted-foreground">+{plans.length - SHOWN} more</div>
              )}
            </div>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onClick}
        aria-label={`${label}${plans.length ? `: ${plans.map((p) => `${p.direction} ${p.title || "untitled"}`).join(", ")}` : ""}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className="absolute right-10 top-2 inline-flex size-7 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity [@media(hover:none)]:opacity-100 hover:text-loss-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
