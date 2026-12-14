"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { Suspense, useState } from "react";
import { Archive, ArchiveRestore, RefreshCw, Trash2 } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { postJson, useApi } from "@/lib/use-api";
import { fmtMoney } from "@/lib/utils";
import { MonetaryValue, MonetaryField } from "@/components/privacy";

interface AccountRow {
  id: string;
  name: string;
  broker: string;
  kind: "sync" | "import" | "manual";
  currency: string;
  initialBalance: number;
  profitCalcMethod: "fifo" | "lifo" | "wavg";
  autoSync: boolean;
  lastSyncAt: string | null;
  archivedAt: string | null;
  connected: boolean;
  snapshot: { equity: number; positions: unknown[] } | null;
}

export default function AccountsPage() {
  return (
    <Suspense>
      <Accounts />
    </Suspense>
  );
}

function Accounts() {
  const { data, refresh } = useApi<{ accounts: AccountRow[] }>("/api/accounts");
  const [syncing, setSyncing] = useState<string | null>(null);
  /** One inline message per account instead of an OK dialog (HIG: feedback lives in the interface). */
  const [notice, setNotice] = useState<{
    id: string;
    kind: "error" | "status";
    text: string;
  } | null>(null);
  const [transferFrom, setTransferFrom] = useState<AccountRow | null>(null);

  const action = async <T = unknown,>(id: string, body: Record<string, unknown>) => {
    const result = await postJson<T>(`/api/accounts/${id}/actions`, body);
    refresh();
    return result;
  };

  const sync = async (id: string) => {
    setSyncing(id);
    setNotice(null);
    try {
      const { sync: outcome } = await action<{
        sync: { inserted: number; skipped: number; skippedReasons: string[] };
      }>(id, { action: "sync" });
      setNotice({
        id,
        kind: "status",
        text:
          outcome.skipped > 0
            ? `Sync finished: ${outcome.inserted} new fills, ${outcome.skipped} broker record(s) skipped.`
            : `Sync finished: ${outcome.inserted} new fills.`,
      });
    } catch {
      setNotice({ id, kind: "error", text: "Sync failed. Check the connection and try again." });
    } finally {
      setSyncing(null);
    }
  };

  const { ask, dialog } = useConfirm();
  return (
    <>
      <div>
        <FilterBar title="Accounts" />
        <div className="grid gap-3 p-4 md:grid-cols-2">
          {data?.accounts.length === 0 && (
            <p className="col-span-full py-16 text-center text-body text-muted-foreground">
              No accounts yet — create one on the Import page.
            </p>
          )}
          {data?.accounts.map((account) => (
            <Card key={account.id} className={account.archivedAt ? "opacity-60" : undefined}>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle className="min-w-0 flex-1 text-title font-semibold normal-case text-foreground">
                  <span className="block break-words">{account.name}</span>
                  <Badge variant="secondary" className="mt-1.5 mr-2">
                    {account.kind}
                  </Badge>
                  {account.broker && (
                    <span className="text-meta font-normal text-muted-foreground">
                      {account.broker}
                    </span>
                  )}
                </CardTitle>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  {account.kind === "sync" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      disabled={syncing === account.id}
                      onClick={() => void sync(account.id)}
                      title="Sync now"
                    >
                      <RefreshCw className={syncing === account.id ? "animate-spin" : undefined} />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={account.archivedAt ? "Unarchive" : "Archive"}
                    onClick={() =>
                      void action(account.id, {
                        action: account.archivedAt ? "unarchive" : "archive",
                      })
                    }
                  >
                    {account.archivedAt ? <ArchiveRestore /> : <Archive />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-danger-text"
                    title="Delete account"
                    onClick={async () => {
                      if (
                        await ask({
                          title: `Delete "${account.name}" and ALL its trades? This cannot be undone.`,
                          confirm: "Delete account",
                        })
                      ) {
                        await postJson(`/api/accounts/${account.id}`, undefined, "DELETE");
                        refresh();
                      }
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {account.snapshot && (
                  <div className="text-body">
                    Broker equity:{" "}
                    <span className="tnum">
                      <MonetaryValue>{fmtMoney(account.snapshot.equity)}</MonetaryValue>
                    </span>
                    <span className="ml-2 text-meta text-muted-foreground">
                      {account.snapshot.positions.length} open positions · synced{" "}
                      {account.lastSyncAt?.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-meta text-muted-foreground">
                      Initial balance (anchors drawdown %)
                    </label>
                    <MonetaryField>
                      <Input
                        defaultValue={account.initialBalance || ""}
                        placeholder="0"
                        inputMode="decimal"
                        onBlur={async (event) => {
                          const value = Number(event.target.value || 0);
                          if (value !== account.initialBalance) {
                            await postJson(
                              `/api/accounts/${account.id}`,
                              { initialBalance: value },
                              "PATCH",
                            );
                            refresh();
                          }
                        }}
                      />
                    </MonetaryField>
                  </div>
                  <div>
                    <label className="text-meta text-muted-foreground">Profit calculation</label>
                    <Select
                      value={account.profitCalcMethod}
                      onValueChange={async (value) => {
                        await postJson(
                          `/api/accounts/${account.id}`,
                          { profitCalcMethod: value },
                          "PATCH",
                        );
                        refresh();
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fifo">FIFO</SelectItem>
                        <SelectItem value="lifo">LIFO</SelectItem>
                        <SelectItem value="wavg">Weighted average</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      if (
                        await ask({
                          title: `Clear ALL trades from "${account.name}"? The account stays.`,
                          confirm: "Clear trades",
                        })
                      ) {
                        await action(account.id, { action: "clear" });
                      }
                    }}
                  >
                    Clear trades
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (data.accounts.every((candidate) => candidate.id === account.id)) {
                        setNotice({
                          id: account.id,
                          kind: "status",
                          text: "No other account to transfer into.",
                        });
                        return;
                      }
                      setTransferFrom(account);
                    }}
                  >
                    Transfer data
                  </Button>
                </div>
                {notice?.id === account.id &&
                  (notice.kind === "error" ? (
                    <p role="alert" className="text-body text-danger-text">
                      {notice.text}
                    </p>
                  ) : (
                    <p role="status" className="text-body text-muted-foreground">
                      {notice.text}
                    </p>
                  ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      {dialog}
      {transferFrom && data && (
        <TransferDialog
          from={transferFrom}
          others={data.accounts.filter((candidate) => candidate.id !== transferFrom.id)}
          onClose={() => setTransferFrom(null)}
          onTransfer={async (toAccountId) => {
            const from = transferFrom;
            setTransferFrom(null);
            await action(from.id, { action: "transfer", toAccountId });
          }}
        />
      )}
    </>
  );
}

/** Replaces the browser prompt(): pick the target account from a list. */
function TransferDialog({
  from,
  others,
  onClose,
  onTransfer,
}: {
  from: AccountRow;
  others: AccountRow[];
  onClose: () => void;
  onTransfer: (toAccountId: string) => Promise<void>;
}) {
  const [target, setTarget] = useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transfer data</DialogTitle>
          <DialogDescription>
            Move all data from "{from.name}" into another account.
          </DialogDescription>
        </DialogHeader>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger aria-label="Target account">
            <SelectValue placeholder="Choose an account" />
          </SelectTrigger>
          <SelectContent>
            {others.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" disabled={!target} onClick={() => void onTransfer(target)}>
            Transfer data
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
