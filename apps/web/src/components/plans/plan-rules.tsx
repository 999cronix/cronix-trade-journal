"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Pencil, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { postJson } from "@/lib/use-api";

/** The standing rules, read-only with an editor (board) or as a pre-trade checklist (plan). */
export function PlanRules({
  rules,
  strategy,
  checked,
  onToggle,
  onSaved,
  className,
}: {
  rules: string[];
  /** Rules of the plan's playbook, listed under the standing rules. */
  strategy?: { name: string; rules: string[] } | null;
  checked?: string[];
  onToggle?: (rule: string) => void;
  onSaved?: (rules: string[]) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const checklist = checked !== undefined;
  const all = [...rules, ...(strategy?.rules ?? [])];
  const done = checklist ? all.filter((r) => checked.includes(r)).length : 0;
  const ready = checklist && all.length > 0 && done === all.length;

  async function save() {
    try {
      const saved = await postJson<{ rules: string[] }>(
        "/api/plans/rules",
        { rules: draft.split("\n") },
        "PUT",
      );
      onSaved?.(saved.rules);
      setEditing(false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the rules. Try again.");
    }
  }

  const list = (items: string[], offset = 0) => (
    <ol className={cn("grid gap-1.5", !checklist && "sm:grid-cols-2")}>
      {items.map((rule, i) => {
        const on = checked?.includes(rule) ?? false;
        const Row = checklist ? "button" : "div";
        return (
          <li key={`${rule}${i}`}>
            <Row
              {...(checklist && {
                type: "button" as const,
                "aria-pressed": on,
                onClick: () => onToggle?.(rule),
              })}
              className={cn(
                "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-body",
                checklist && "transition-colors hover:bg-accent",
                on && "text-muted-foreground",
              )}
            >
              {checklist ? (
                <span
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                    on ? "border-profit bg-profit text-white" : "border-muted-foreground",
                  )}
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
              ) : (
                <span className="mt-px w-4 shrink-0 text-right font-mono text-meta text-muted-foreground">
                  {offset + i + 1}
                </span>
              )}
              <span className={cn(on && "line-through decoration-muted-foreground/50")}>
                {rule}
              </span>
            </Row>
          </li>
        );
      })}
    </ol>
  );

  return (
    <section
      className={cn(
        "rounded-lg border bg-card p-4",
        ready ? "border-profit/50" : "border-border",
        className,
      )}
    >
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck
          className={cn("size-4", ready ? "text-profit-text" : "text-muted-foreground")}
        />
        <h2 className="text-body font-semibold">My rules</h2>
        <Link href="/rules" className="text-meta text-link underline-offset-4 hover:underline">
          Rules
        </Link>
        {checklist && (
          <span className="ml-auto font-mono text-meta tabular-nums text-muted-foreground">
            {done}/{all.length}
          </span>
        )}
        {onSaved && !editing && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => {
              setDraft(rules.join("\n"));
              setEditing(true);
            }}
          >
            <Pencil /> Edit
          </Button>
        )}
      </div>
      {checklist && (
        <div className="mb-3 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full transition-colors", ready ? "bg-profit" : "bg-muted-foreground")}
            style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }}
          />
        </div>
      )}
      {editing ? (
        <div className="space-y-2">
          <Textarea
            aria-label="Rules, one per line"
            rows={Math.max(6, rules.length + 2)}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="text-meta text-muted-foreground">One rule per line. Shown on every plan.</p>
          {error && (
            <p role="alert" className="text-meta text-loss-text">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void save()}>
              Save rules
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          {rules.length ? (
            list(rules)
          ) : (
            <p className="text-body text-muted-foreground">No rules yet.</p>
          )}
          {strategy && strategy.rules.length > 0 && (
            <div className="mt-3 border-t pt-3">
              <div className="mb-1.5 text-meta text-muted-foreground">
                Strategy · {strategy.name}
              </div>
              {list(strategy.rules, rules.length)}
            </div>
          )}
          {ready && (
            <p className="mt-3 rounded-lg bg-profit/10 px-3 py-2 text-meta text-profit-text">
              All rules checked. Execute the plan, nothing else.
            </p>
          )}
        </>
      )}
    </section>
  );
}
