"use client";

import { useRef, useState } from "react";
import { TriangleAlert, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useConfirm } from "@/components/ui/use-confirm";
import { MonetaryValue } from "@/components/privacy";
import { decodeImportFile } from "@/lib/decode-import";
import { postJson, useApi } from "@/lib/use-api";
import type { PositionChange } from "@/lib/positions-summary";

interface Row {
  symbol: string;
  side: string;
  quantity: number;
  avgCost: number | null;
  markPrice: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  currency: string;
  weightPct: number | null;
}
interface Preview {
  source: string;
  positions: Row[];
  skippedRows: number;
  warnings: string[];
  concentration: { symbol: string; weightPct: number }[];
}
interface Saved {
  snapshot: {
    id: string;
    source: string;
    fileName: string;
    asOf: string;
    rows: Row[];
  } | null;
  changes: PositionChange[];
  previousAsOf: string | null;
  concentration: { symbol: string; weightPct: number }[];
  history: { id: string; source: string; fileName: string; asOf: string }[];
}

const num = (value: number | null, digits = 2) =>
  value === null ? "–" : value.toLocaleString(undefined, { maximumFractionDigits: digits });
const SOURCE: Record<string, string> = { ibkr: "IBKR statement", table: "Table" };
const today = () => new Date().toISOString().slice(0, 10);

function PositionsTable({ rows }: { rows: Row[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Symbol</TableHead>
          <TableHead className="text-right">Qty</TableHead>
          <TableHead className="text-right">Avg cost</TableHead>
          <TableHead className="text-right">Mark</TableHead>
          <TableHead className="text-right">Value</TableHead>
          <TableHead className="text-right">Unrealized</TableHead>
          <TableHead className="text-right">Weight</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={`${r.symbol}-${i}`}>
            <TableCell>
              {r.symbol}
              {r.side === "short" && (
                <span className="ml-1 text-meta text-muted-foreground">short</span>
              )}
              {r.currency && (
                <span className="ml-1 text-meta text-muted-foreground">{r.currency}</span>
              )}
            </TableCell>
            <TableCell className="tnum text-right">{num(r.quantity, 6)}</TableCell>
            <TableCell className="tnum text-right">{num(r.avgCost)}</TableCell>
            <TableCell className="tnum text-right">{num(r.markPrice)}</TableCell>
            <TableCell className="tnum text-right">
              <MonetaryValue>{num(r.marketValue)}</MonetaryValue>
            </TableCell>
            <TableCell
              className={`tnum text-right ${(r.unrealizedPnl ?? 0) > 0 ? "text-profit-text" : (r.unrealizedPnl ?? 0) < 0 ? "text-loss-text" : ""}`}
            >
              <MonetaryValue>{num(r.unrealizedPnl)}</MonetaryValue>
            </TableCell>
            <TableCell className="tnum text-right">
              {r.weightPct === null ? "–" : `${num(r.weightPct, 1)} %`}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-body">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Positions from a pasted sheet, a CSV/TSV file or an IBKR activity statement. Everything is read
 * locally; the app never connects to a broker for this.
 */
export function PositionsSnapshot() {
  const saved = useApi<Saved>("/api/positions");
  const [content, setContent] = useState(""),
    [fileName, setFileName] = useState(""),
    [asOf, setAsOf] = useState(today),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { ask, dialog } = useConfirm();

  const load = async (file: File | undefined) => {
    if (!file) return;
    setContent(decodeImportFile(await file.arrayBuffer()));
    setFileName(file.name);
    setPreview(null);
    setFailure("");
  };
  const run = async (mode: "preview" | "commit") => {
    setBusy(true);
    setFailure("");
    try {
      const body = { mode, content, fileName, asOf };
      if (mode === "preview") setPreview(await postJson<Preview>("/api/positions", body));
      else {
        await postJson("/api/positions", body);
        setPreview(null);
        setContent("");
        setFileName("");
        saved.refresh();
      }
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Could not read the positions.");
    } finally {
      setBusy(false);
    }
  };

  const snapshot = saved.data?.snapshot;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Positions snapshot</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-body text-muted-foreground">
            Paste a table from Google Sheets or Excel, drop a CSV/TSV file, or use an Interactive
            Brokers activity statement with an Open Positions section. Nothing is sent anywhere.
          </p>
          <div
            data-screenshot-zone
            className="space-y-2 rounded-md border border-dashed border-input p-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void load(e.dataTransfer.files[0]);
            }}
          >
            <Label htmlFor="positions-paste">
              Paste from sheet, or drop a .csv / .tsv file here
            </Label>
            <Textarea
              id="positions-paste"
              rows={6}
              value={content}
              placeholder={"Symbol\tQuantity\tAvg Cost\tLast Price\nAAPL\t10\t185.5\t190"}
              onChange={(e) => {
                setContent(e.target.value);
                setFileName("");
                setPreview(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => input.current?.click()}
              >
                <Upload /> Choose file
              </Button>
              <input
                ref={input}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                aria-label="Upload positions file"
                className="hidden"
                onChange={async (e) => {
                  await load(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <div className="flex items-center gap-2">
                <Label htmlFor="positions-as-of" className="text-meta text-muted-foreground">
                  As of
                </Label>
                <Input
                  id="positions-as-of"
                  type="date"
                  value={asOf}
                  onChange={(e) => setAsOf(e.target.value)}
                  className="w-40"
                />
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busy || !content.trim()}
                onClick={() => run("preview")}
              >
                Preview
              </Button>
            </div>
          </div>
          {failure && (
            <p role="alert" className="text-meta text-danger-text">
              {failure}
            </p>
          )}
          {preview && (
            <div className="space-y-3">
              <p className="text-body">
                {preview.positions.length} positions found (
                {SOURCE[preview.source] ?? preview.source})
                {preview.skippedRows > 0 ? ` · ${preview.skippedRows} rows skipped` : ""}
              </p>
              {preview.warnings.map((w) => (
                <Notice key={w}>{w}</Notice>
              ))}
              {preview.concentration.length > 0 && (
                <Notice>
                  Large share of the book:{" "}
                  {preview.concentration
                    .map((c) => `${c.symbol} ${num(c.weightPct, 1)} %`)
                    .join(", ")}
                </Notice>
              )}
              <PositionsTable rows={preview.positions} />
              <Button type="button" disabled={busy} onClick={() => run("commit")}>
                Save snapshot
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {snapshot && (
        <Card>
          <CardHeader>
            <CardTitle>Latest snapshot · {snapshot.asOf}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-meta text-muted-foreground">
              {SOURCE[snapshot.source] ?? snapshot.source}
              {snapshot.fileName ? ` · ${snapshot.fileName}` : ""}
            </p>
            {saved.data!.concentration.length > 0 && (
              <Notice>
                Large share of the book:{" "}
                {saved
                  .data!.concentration.map((c) => `${c.symbol} ${num(c.weightPct, 1)} %`)
                  .join(", ")}
              </Notice>
            )}
            <PositionsTable rows={snapshot.rows} />
            {saved.data!.previousAsOf && (
              <div className="space-y-1">
                <h3 className="text-body font-semibold">Since {saved.data!.previousAsOf}</h3>
                {saved.data!.changes.length === 0 ? (
                  <p className="text-body text-muted-foreground">No changes.</p>
                ) : (
                  <ul className="text-body">
                    {saved.data!.changes.map((c) => (
                      <li key={c.symbol}>
                        {c.symbol}:{" "}
                        {c.status === "new"
                          ? "new"
                          : c.status === "closed"
                            ? "closed"
                            : "size changed"}{" "}
                        ({c.quantityDelta > 0 ? "+" : ""}
                        {num(c.quantityDelta, 6)})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (
                    !(await ask({
                      title: `Delete the snapshot of ${snapshot.asOf}?`,
                      confirm: "Delete",
                    }))
                  )
                    return;
                  try {
                    await postJson(`/api/positions?id=${snapshot.id}`, undefined, "DELETE");
                    saved.refresh();
                  } catch (err) {
                    setFailure(err instanceof Error ? err.message : "Could not delete.");
                  }
                }}
              >
                <Trash2 /> Delete snapshot
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {dialog}
    </div>
  );
}
