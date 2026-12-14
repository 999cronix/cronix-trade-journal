"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { postJson, useApi } from "@/lib/use-api";
import { formatTimestamp } from "@/lib/timezone";

interface HandTrade {
  symbol: string;
  direction: string;
  openedAt: string;
  quantity: number;
  avgEntry: number;
  journaled: boolean;
}
export interface ImportScreen {
  watermark: string | null;
  fresh: number;
  beforeWatermark: number;
  duplicates: number;
  keptManual: number;
  replacedTrades: HandTrade[];
  unmatchedManualTrades: HandTrade[];
}

/** What a commit into the chosen account would add, replace and keep out. */
export function ImportScreenSummary({
  screen,
  timeZone,
}: {
  screen: ImportScreen;
  timeZone: string;
}) {
  const line = (t: HandTrade) =>
    `${formatTimestamp(t.openedAt, timeZone)} · ${t.symbol} ${t.direction} ${t.quantity} @ ${t.avgEntry}${t.journaled ? " · journaled" : ""}`;
  return (
    <div className="space-y-1.5 rounded-md bg-muted/60 p-3 text-meta">
      <p className="text-body">
        {screen.fresh} execution{screen.fresh === 1 ? "" : "s"} will be imported
      </p>
      <p className="text-muted-foreground">
        {screen.watermark
          ? `Watermark: already imported up to ${formatTimestamp(screen.watermark, timeZone)}. `
          : "First upload into this account: no watermark yet. "}
        {screen.beforeWatermark > 0 && `${screen.beforeWatermark} older rows skipped. `}
        {screen.duplicates > 0 && `${screen.duplicates} exact duplicates skipped. `}
        {screen.keptManual > 0 &&
          `${screen.keptManual} rows skipped: a hand entry reaching outside this file covers them.`}
      </p>
      {screen.replacedTrades.length > 0 && (
        <div className="border-t pt-1.5">
          <p className="">
            {screen.replacedTrades.length} hand-entered trade
            {screen.replacedTrades.length === 1 ? "" : "s"} replaced by the exact fills. Notes,
            tags, mistakes, strategy, rating, screenshots, rule checks and plan links move over.
          </p>
          <ul className="text-muted-foreground">
            {screen.replacedTrades.map((t, i) => (
              <li key={i}>{line(t)}</li>
            ))}
          </ul>
        </div>
      )}
      {screen.unmatchedManualTrades.length > 0 && (
        <div className="border-t pt-1.5 text-loss-text">
          <p className="">
            Check: {screen.unmatchedManualTrades.length} hand-entered trade
            {screen.unmatchedManualTrades.length === 1 ? "" : "s"} in this period match no fill
            (combined or mistyped?). They stay and may double up with the import.
          </p>
          <ul>
            {screen.unmatchedManualTrades.map((t, i) => (
              <li key={i}>{line(t)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Every CSV upload of an account with its load tag; an upload can be undone as a whole. */
export function UploadHistory({ accountId, timeZone }: { accountId: string; timeZone: string }) {
  const { data, refresh } = useApi<{
    watermark: string | null;
    uploads: {
      id: string;
      fileName: string;
      format: string;
      inserted: number;
      duplicates: number;
      beforeWatermark: number;
      manualMatches: number;
      createdAt: string;
    }[];
  }>(`/api/import/uploads?accountId=${encodeURIComponent(accountId)}`);
  if (!data?.uploads.length) return null;
  const { ask, dialog } = useConfirm();
  return (
    <>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex items-center gap-2 text-body">
          <Tag className="size-4 text-muted-foreground" /> Uploads
          {data.watermark && (
            <span className="ml-auto text-meta font-normal text-muted-foreground">
              watermark {formatTimestamp(data.watermark, timeZone)}
            </span>
          )}
        </div>
        <ul className="divide-y text-meta">
          {data.uploads.map((u) => (
            <li key={u.id} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1 truncate">
                <span className="">{u.fileName}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatTimestamp(u.createdAt, timeZone)} · {u.inserted} imported
                  {u.duplicates + u.beforeWatermark + u.manualMatches > 0 &&
                    ` · ${u.duplicates + u.beforeWatermark + u.manualMatches} skipped`}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={`Undo upload ${u.fileName}`}
                onClick={async () => {
                  if (
                    !(await ask({
                      title: `Undo "${u.fileName}"? Its ${u.inserted} executions are removed and the trades rebuilt. Notes on those trades are lost.`,
                      confirm: "Undo upload",
                    }))
                  )
                    return;
                  await postJson(`/api/import/uploads/${u.id}`, undefined, "DELETE");
                  refresh();
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      </div>
      {dialog}
    </>
  );
}
