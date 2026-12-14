"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { Suspense, useState } from "react";
import { Plus } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { PlaybookCard, RULE_PATCH_KEYS, type PlaybookRecord } from "@/components/playbook-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PLAYBOOK_TEMPLATES, sampleStatus, type PlaybookTemplate } from "@/lib/playbook-templates";
import { useRulebook } from "@/lib/use-rulebook";
import { postJson, useApi } from "@/lib/use-api";

export default function PlaybooksPage() {
  return (
    <Suspense>
      <Playbooks />
    </Suspense>
  );
}

function Playbooks() {
  const { data, refresh } = useApi<{ playbooks: PlaybookRecord[] }>("/api/playbooks");
  const { data: rulebook } = useRulebook();
  const sampleMin = rulebook?.rulebook.sampleMin ?? 50;
  const [open, setOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState("");

  const create = async () => {
    await postJson("/api/playbooks", {
      name,
      description,
      rules: rules
        .split("\n")
        .map((rule) => rule.trim())
        .filter(Boolean),
    });
    setOpen(false);
    setName("");
    setDescription("");
    setRules("");
    refresh();
  };

  /** Adds one template as a new playbook. Templates never overwrite existing playbooks. */
  const addTemplate = async (template: PlaybookTemplate) => {
    await postJson("/api/playbooks", {
      name: template.name,
      direction: template.direction,
      marketRegime: template.marketRegime,
      prerequisites: template.prerequisites,
      triggers: template.triggers,
      entryRule: template.entryRule,
      stopRule: template.stopRule,
      targetsRule: template.targetsRule,
      managementRule: template.managementRule,
      invalidation: template.invalidation,
      mistakes: template.mistakes,
      source: template.source,
    });
  };

  const existingNames = new Set(data?.playbooks.map((playbook) => playbook.name) ?? []);
  /** Only one template request runs at a time; the buttons are disabled meanwhile. */
  const [pending, setPending] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const runTemplates = async (work: () => Promise<void>) => {
    setPending(true);
    setTemplateError("");
    try {
      await work();
    } catch (e) {
      setTemplateError(String(e));
    } finally {
      refresh();
      setPending(false);
    }
  };
  const addOne = (template: PlaybookTemplate) => runTemplates(() => addTemplate(template));
  const addAllMissing = () =>
    runTemplates(async () => {
      for (const template of PLAYBOOK_TEMPLATES) {
        if (!existingNames.has(template.name)) await addTemplate(template);
      }
    });

  /**
   * Asks before a rule change under the sample minimum (WB-32). The optional reason is shown in
   * the dialog only. No column exists for it, so it is not saved.
   */
  const [ruleChange, setRuleChange] = useState<{
    count: number;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [reason, setReason] = useState("");
  const confirmRuleChange = (count: number) =>
    new Promise<boolean>((resolve) => {
      setReason("");
      setRuleChange({ count, resolve });
    });
  const answerRuleChange = (ok: boolean) => {
    ruleChange?.resolve(ok);
    setRuleChange(null);
  };

  /** Rule changes below the sample minimum ask first (WB-32). Other changes save directly. */
  const saveCard = async (playbook: PlaybookRecord, patch: Record<string, unknown>) => {
    const touchesRules = Object.keys(patch).some((key) =>
      (RULE_PATCH_KEYS as readonly string[]).includes(key),
    );
    if (touchesRules && sampleStatus(playbook.tradeCount, sampleMin).askOnRuleChange) {
      const sure = await confirmRuleChange(playbook.tradeCount);
      if (!sure) return false;
    }
    await postJson(`/api/playbooks/${playbook.id}`, patch, "PATCH");
    refresh();
    return true;
  };

  const { ask, dialog } = useConfirm();
  return (
    <>
      <div>
        <FilterBar
          title="Playbooks"
          actions={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setTemplatesOpen(true)}>
                Start from template
              </Button>
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus />
                New playbook
              </Button>
            </div>
          }
        />
        <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
          {data?.playbooks.length === 0 && (
            <p className="col-span-full py-16 text-center text-body text-muted-foreground">
              A playbook is a setup you trade on purpose — name it, write its rules, then tag trades
              with it and let Reports tell you if it actually pays.
            </p>
          )}
          {data?.playbooks.map((playbook) => (
            <PlaybookCard
              key={playbook.id}
              playbook={playbook}
              onSave={(patch) => saveCard(playbook, patch)}
              confirmFirst={(title, confirm) => ask({ title, confirm })}
              onDelete={async () => {
                if (
                  await ask({
                    title: `Delete "${playbook.name}"? Trades keep their data, just lose the link.`,
                    confirm: "Delete playbook",
                  })
                ) {
                  await postJson(`/api/playbooks/${playbook.id}`, undefined, "DELETE");
                  refresh();
                }
              }}
            />
          ))}
        </div>

        <Dialog open={templatesOpen} onOpenChange={setTemplatesOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Start from template</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-meta text-muted-foreground">
                Adds a playbook card with the rules from the source. Existing playbooks are not
                changed.
              </p>
              <ul className="space-y-2">
                {PLAYBOOK_TEMPLATES.map((template) => {
                  const added = existingNames.has(template.name);
                  return (
                    <li
                      key={template.name}
                      className="flex items-center justify-between gap-3 text-body"
                    >
                      <span className="min-w-0 break-words">{template.name}</span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={added || pending}
                        onClick={() => addOne(template)}
                      >
                        {added ? "Added" : "Add"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <Button size="sm" onClick={addAllMissing} disabled={pending}>
                {pending ? "Adding…" : "Add all missing"}
              </Button>
              {templateError && (
                <p role="alert" className="text-meta text-danger-text">
                  {templateError}
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New playbook</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Name (e.g. Opening range breakout)"
              />
              <Input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="One-line description"
              />
              <Textarea
                value={rules}
                onChange={(event) => setRules(event.target.value)}
                placeholder={
                  "One rule per line:\nOnly A+ setups\nRisk max 1R\nNo entries after 11:30"
                }
                className="min-h-32"
              />
              <Button onClick={create} disabled={!name}>
                Create
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog
          open={ruleChange !== null}
          onOpenChange={(next) => !next && answerRuleChange(false)}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {`You are changing this setup after only ${ruleChange?.count ?? 0} trades. Save anyway?`}
              </DialogTitle>
            </DialogHeader>
            <Textarea
              aria-label="Reason (optional)"
              placeholder="Reason (optional). Shown here only, not saved."
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => answerRuleChange(false)}>
                Cancel
              </Button>
              <Button onClick={() => answerRuleChange(true)}>Save anyway</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
      {dialog}
    </>
  );
}
