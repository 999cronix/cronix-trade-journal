"use client";

import { Suspense, useEffect, useState } from "react";
import { JournalDefaultSettings } from "@/components/journal-default-settings";
import { MarketDataSettings } from "@/components/market-data-settings";
import { AiSettings } from "@/components/ai-settings";
import { AiKnowledge } from "@/components/ai-knowledge";
import { Download, Check } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TimeZonePicker } from "@/components/timezone-picker";
import { Label } from "@/components/ui/label";
import { OptionSelect } from "@/components/ui/option-select";
import { postJson, useApi } from "@/lib/use-api";

interface SettingsPayload {
  timeZone: string;
  importTimeZone: string;
  multipliers: Record<string, number>;
  defaultAccountId: string | null;
}

export default function SettingsPage() {
  return (
    <Suspense>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const { data, refresh } = useApi<SettingsPayload>("/api/settings");
  const { data: accountList } = useApi<{
    accounts: { id: string; name: string; broker: string; archivedAt: string | null }[];
  }>("/api/accounts?summary=1");
  const [defaultAccountId, setDefaultAccountId] = useState("");
  const [timeZone, setTimeZone] = useState("");
  const [importTimeZone, setImportTimeZone] = useState("");
  const [multipliers, setMultipliers] = useState("");
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    if (data) {
      setTimeZone(data.timeZone);
      setImportTimeZone(data.importTimeZone);
      setDefaultAccountId(data.defaultAccountId ?? "");
      setMultipliers(
        Object.entries(data.multipliers)
          .map(([symbol, multiplier]) => `${symbol}=${multiplier}`)
          .join("\n"),
      );
    }
  }, [data]);

  const save = async () => {
    const parsedMultipliers: Record<string, number> = {};
    for (const line of multipliers.split("\n")) {
      const [symbol, value] = line.split("=").map((part) => part.trim());
      if (symbol && value && Number.isFinite(Number(value))) {
        parsedMultipliers[symbol.toUpperCase()] = Number(value);
      }
    }
    try {
      await postJson(
        "/api/settings",
        { timeZone, importTimeZone, multipliers: parsedMultipliers, defaultAccountId },
        "PATCH",
      );
      setFailure("");
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Save failed");
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    refresh();
  };

  return (
    <div>
      <FilterBar title="Settings" />
      <div className="mx-auto max-w-2xl space-y-3 p-4">
        <JournalDefaultSettings />
        <MarketDataSettings />
        <Card>
          <CardHeader>
            <CardTitle>Journal</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label
                htmlFor="default-account"
                className="mb-1 block text-meta text-muted-foreground"
              >
                Default account
              </Label>
              <OptionSelect
                id="default-account"
                value={defaultAccountId}
                onValueChange={setDefaultAccountId}
                disabled={!data}
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-body"
              >
                <option value="">All accounts</option>
                {accountList?.accounts
                  .filter((account) => !account.archivedAt && account.broker !== "demo")
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
              </OptionSelect>
              <p className="mt-1 text-meta text-muted-foreground">
                The journal opens on this account and preselects it when you add or import trades.
              </p>
            </div>
            <div>
              <Label
                htmlFor="display-timezone"
                className="mb-1 block text-meta text-muted-foreground"
              >
                Display timezone (IANA)
              </Label>
              <TimeZonePicker
                id="display-timezone"
                label="Display timezone"
                value={timeZone}
                onValueChange={setTimeZone}
                disabled={!data}
              />
              <p className="mt-1 text-meta text-muted-foreground">
                Trade times, calendars, journal days, and analytics use this timezone.
              </p>
              <button
                className="mt-1 text-meta text-muted-foreground underline"
                onClick={() => setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}
              >
                Use this device's timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              </button>
            </div>
            <div>
              <Label
                htmlFor="import-timezone"
                className="mb-1 block text-meta text-muted-foreground"
              >
                Default import timezone (IANA)
              </Label>
              <TimeZonePicker
                id="import-timezone"
                label="Default import timezone"
                value={importTimeZone}
                onValueChange={setImportTimeZone}
                disabled={!data}
              />
              <p className="mt-1 text-meta text-muted-foreground">
                Use your broker statement's timezone for timestamps without an offset. You can
                override it for each file. Changing this setting affects future imports only.
              </p>
            </div>
            <div>
              <Label className="mb-1 block text-meta text-muted-foreground">
                Contract multipliers (futures/options) — one per line, SYMBOL=multiplier
              </Label>
              <textarea
                value={multipliers}
                onChange={(event) => setMultipliers(event.target.value)}
                placeholder={"ES=50\nNQ=20\nMES=5"}
                className="flex min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-body"
              />
            </div>
            <p className="text-meta text-muted-foreground">
              Saving multipliers recalculates existing trade P&L from fills and preserves
              annotations.
            </p>
            {failure && (
              <p role="alert" className="text-meta text-danger-text">
                {failure}
              </p>
            )}
            {/* Always mounted so screen readers announce the change. */}
            <p role="status" className="min-h-5 text-meta text-muted-foreground">
              {saved ? "Saved" : ""}
            </p>
            <Button onClick={save} disabled={!data}>
              {saved ? (
                <span className="inline-flex items-center gap-1.5">
                  <Check aria-hidden="true" className="size-3.5" />
                  Saved
                </span>
              ) : (
                "Save"
              )}
            </Button>
          </CardContent>
        </Card>

        <AiSettings />
        <AiKnowledge />

        <Card>
          <CardHeader>
            <CardTitle>Your data</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <a href="/api/export" download="trade-journal-export.json">
              <Button variant="outline">
                <Download />
                Full backup (JSON)
              </Button>
            </a>
            <a href="/api/export?format=csv" download>
              <Button variant="outline">
                <Download />
                Trades (CSV)
              </Button>
            </a>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
