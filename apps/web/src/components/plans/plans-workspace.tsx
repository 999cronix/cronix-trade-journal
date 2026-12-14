"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Layers, Mic, Plus } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { Button } from "@/components/ui/button";
import { periodKey, type Horizon, type OutlookAsset } from "@/lib/outlook-assets";
import { postJson, useApi } from "@/lib/use-api";
import { AssetGrid } from "./asset-grid";
import { AssetPage } from "./asset-page";
import { BatchPlanModal } from "./batch-plan-modal";
import { EventSearch } from "./event-search";
import { PlanBoard } from "./plan-board";
import { PlanCockpit } from "./plan-cockpit";
import { PlanAssistPanel } from "./plan-assist-panel";
import { PlanEditor } from "./plan-editor";
import type { LinkableTrade, PlanListItem, Playbook, TradePlan } from "./types";

/**
 * Trade plans page. The route lives in the query: `?view=weekly|archive` (absent = daily
 * outlook), `?asset=KEY` for an asset page, `?plan=ID` for one plan (cockpit), `&edit=1` for
 * its editor.
 */
export function PlansWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = params.get("plan");
  const assetKey = params.get("asset");
  const editing = params.get("edit") === "1";
  const archive = params.get("view") === "archive";
  const events = params.get("view") === "events";
  const horizon: Horizon = params.get("view") === "weekly" ? "weekly" : "daily";
  const requested = params.get("period");
  const period =
    requested && (horizon === "daily" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-W\d{2}$/).test(requested)
      ? requested
      : periodKey(horizon, new Date());
  const {
    data: list,
    error,
    refresh,
  } = useApi<{
    plans: PlanListItem[];
    rules: string[];
    multipliers: Record<string, number>;
  }>("/api/plans");
  const { data: detail, refresh: refreshDetail } = useApi<{
    plan: TradePlan;
    trade: LinkableTrade | null;
    candidates: LinkableTrade[];
    rules: string[];
    multipliers: Record<string, number>;
  }>(activeId ? `/api/plans/${activeId}` : null);
  const { data: extraData, refresh: refreshExtra } = useApi<{ assets: OutlookAsset[] }>(
    "/api/outlook-assets",
  );
  const extra = extraData?.assets ?? [];
  const { data: books } = useApi<{ playbooks: Playbook[] }>("/api/playbooks");
  const { data: accountData } = useApi<{
    accounts: { id: string; name: string; archivedAt: string | null }[];
  }>("/api/accounts");

  // Sets or removes query params (null removes) and keeps the rest of the route.
  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const open = (id: string) => go({ plan: id, edit: null });
  const home = () => {
    refresh();
    go({ plan: null, edit: null });
  };
  const refreshPlan = () => {
    refresh();
    refreshDetail();
  };
  // a new plan opens straight in the editor: there is nothing to read yet
  const [createError, setCreateError] = useState("");
  const [batchOpen, setBatchOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const create = async (body: Record<string, unknown>) => {
    setCreateError("");
    try {
      const { id } = await postJson<{ id: string }>("/api/plans", body);
      refresh();
      go({ plan: id, edit: "1" });
    } catch (cause) {
      setCreateError(
        cause instanceof Error ? cause.message : "Could not create the plan. Try again.",
      );
    }
  };

  const plan = detail && detail.plan.id === activeId ? detail : null;
  const backLabel = editing
    ? "View plan"
    : assetKey
      ? "Back to asset"
      : archive
        ? "Back to archive"
        : "All plans";
  return (
    <div>
      <FilterBar
        title="Trade plans"
        actions={
          activeId || events ? undefined : archive ? (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => go({ view: null })}>
                <ArrowLeft /> Outlook
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAssistOpen(true)}>
                <Mic /> Dictate or paste plan
              </Button>
              <Button size="sm" variant="outline" onClick={() => setBatchOpen(true)}>
                <Layers /> Plan several
              </Button>
              <Button size="sm" onClick={() => void create({})}>
                <Plus /> New plan
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setAssistOpen(true)}>
                <Mic /> Dictate or paste plan
              </Button>
              <Button size="sm" variant="outline" onClick={() => setBatchOpen(true)}>
                <Layers /> Plan several
              </Button>
              <div role="group" aria-label="Horizon" className="flex items-center gap-1">
                {(["daily", "weekly"] as const).map((h) => (
                  <Button
                    key={h}
                    size="sm"
                    variant={horizon === h ? "default" : "ghost"}
                    aria-pressed={horizon === h}
                    onClick={() => go({ view: h === "weekly" ? "weekly" : null })}
                  >
                    {h === "daily" ? "Daily" : "Weekly"}
                  </Button>
                ))}
              </div>
            </div>
          )
        }
      />
      {batchOpen && (
        <BatchPlanModal
          horizon={horizon}
          playbooks={books?.playbooks ?? []}
          onClose={() => setBatchOpen(false)}
          onCreated={() => {
            setBatchOpen(false);
            refresh();
            go({ view: "archive", plan: null, edit: null, asset: null });
          }}
        />
      )}
      {assistOpen && (
        <PlanAssistPanel
          mode="create"
          horizon={horizon}
          onClose={() => setAssistOpen(false)}
          onCreated={() => {
            setAssistOpen(false);
            refresh();
            go({ view: "archive", plan: null, edit: null, asset: null });
          }}
        />
      )}
      {(error || createError) && (
        <p role="alert" className="p-4 text-body text-loss-text">
          {error || createError}
        </p>
      )}
      {!list && !error && !activeId && !events && (
        <p role="status" className="p-8 text-center text-body text-muted-foreground">
          Loading plans…
        </p>
      )}
      {events && !activeId ? (
        <>
          <div className="px-4 pt-3">
            <Button variant="ghost" size="sm" onClick={() => go({ view: null, q: null })}>
              <ArrowLeft /> Outlook
            </Button>
          </div>
          <EventSearch initial={params.get("q") ?? ""} />
        </>
      ) : activeId ? (
        <>
          <div className="px-4 pt-3">
            <Button variant="ghost" size="sm" onClick={editing ? () => go({ edit: null }) : home}>
              <ArrowLeft /> {backLabel}
            </Button>
          </div>
          {plan && !editing ? (
            <PlanCockpit
              key={plan.plan.id}
              plan={plan.plan}
              trade={plan.trade}
              rules={plan.rules}
              multipliers={plan.multipliers}
              onChanged={refreshPlan}
              onEdit={() => go({ edit: "1" })}
              onBack={home}
            />
          ) : plan ? (
            <PlanEditor
              // a fresh draft per plan; linked-trade changes arrive through refreshDetail
              key={plan.plan.id}
              plan={plan.plan}
              trade={plan.trade}
              rules={plan.rules}
              multipliers={plan.multipliers}
              playbooks={books?.playbooks ?? []}
              accounts={(accountData?.accounts ?? []).filter((a) => !a.archivedAt)}
              onSaved={() => {
                refreshDetail();
                refresh();
              }}
              onFinished={() => go({ edit: null })}
              onDeleted={home}
            />
          ) : (
            <p role="status" className="p-8 text-center text-body text-muted-foreground">
              Loading plan…
            </p>
          )}
        </>
      ) : (
        list &&
        (archive ? (
          <PlanBoard
            plans={list.plans}
            rules={list.rules}
            multipliers={list.multipliers}
            playbooks={books?.playbooks ?? []}
            onOpen={open}
            onChanged={refresh}
            onRulesSaved={refresh}
          />
        ) : assetKey ? (
          <AssetPage
            asset={assetKey}
            horizon={horizon}
            period={period}
            extra={extra}
            plans={list.plans}
            onOpenPlan={open}
            onNewPlan={(marketPhase) =>
              void create({ symbol: assetKey, horizon, direction: "long", marketPhase })
            }
            onPeriod={(next) =>
              go({ period: next === periodKey(horizon, new Date()) ? null : next })
            }
            onChanged={refresh}
            onBack={() => go({ asset: null })}
          />
        ) : (
          <AssetGrid
            plans={list.plans}
            horizon={horizon}
            extra={extra}
            onExtraChanged={refreshExtra}
            onOpenAsset={(key) => go({ asset: key, period: null })}
            onOpenArchive={() => go({ view: "archive" })}
            onOpenEvents={() => go({ view: "events" })}
          />
        ))
      )}
    </div>
  );
}
