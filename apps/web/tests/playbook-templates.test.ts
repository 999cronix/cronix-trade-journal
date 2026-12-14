import { describe, expect, it } from "vitest";
import {
  PLAYBOOK_TEMPLATES,
  completenessOf,
  isCleanRep,
  playbookBodyError,
  sampleStatus,
} from "@/lib/playbook-templates";

const template = (name: string) => {
  const found = PLAYBOOK_TEMPLATES.find((t) => t.name.startsWith(name));
  if (!found) throw new Error(`missing template ${name}`);
  return found;
};

describe("playbook templates (WB-30, WB-31)", () => {
  it("contains the 15 table rows of WB-30 and WB-31, each with a unique name", () => {
    expect(PLAYBOOK_TEMPLATES).toHaveLength(15);
    expect(new Set(PLAYBOOK_TEMPLATES.map((t) => t.name)).size).toBe(15);
  });

  it("has no Spot template (K12 is excluded)", () => {
    expect(PLAYBOOK_TEMPLATES.some((t) => /spot|tranche/i.test(t.name))).toBe(false);
  });

  it("gives every template a source reference and a valid direction", () => {
    for (const t of PLAYBOOK_TEMPLATES) {
      expect(t.source.length).toBeGreaterThan(0);
      expect(["long", "short", "both"]).toContain(t.direction);
    }
  });

  it("keeps the source's gaps empty instead of inventing a stop (WB-30 Abnahme c)", () => {
    const asymmetric = template("Asymmetric Setup");
    expect(asymmetric.stopRule).toBe("");
    expect(asymmetric.triggers).toHaveLength(4);
    expect(completenessOf(asymmetric)).toBe(4);
  });

  it("counts the 7 completeness parts only when they are filled", () => {
    expect(
      completenessOf({
        prerequisites: [],
        triggers: ["a"],
        entryRule: "",
        stopRule: "below sweep low",
        targetsRule: "",
        managementRule: "",
        invalidation: "",
      }),
    ).toBe(2);
    expect(
      completenessOf({
        prerequisites: ["p"],
        triggers: ["a", "b"],
        entryRule: "e",
        stopRule: "s",
        targetsRule: "t",
        managementRule: "m",
        invalidation: "i",
      }),
    ).toBe(7);
  });
});

describe("clean rep (WB-32)", () => {
  const rules = ["Sweep", "MSS"];

  it("counts a trade only when every rule is followed and the plan was followed", () => {
    expect(
      isCleanRep({
        rules,
        checks: [
          { rule: "Sweep", followed: true },
          { rule: "MSS", followed: true },
        ],
        followedPlan: true,
      }),
    ).toBe(true);
  });

  it("does not count a trade with an open or broken rule", () => {
    expect(
      isCleanRep({
        rules,
        checks: [{ rule: "Sweep", followed: true }],
        followedPlan: true,
      }),
    ).toBe(false);
    expect(
      isCleanRep({
        rules,
        checks: [
          { rule: "Sweep", followed: true },
          { rule: "MSS", followed: false },
        ],
        followedPlan: true,
      }),
    ).toBe(false);
  });

  it("does not count a trade that did not follow the plan", () => {
    expect(
      isCleanRep({
        rules,
        checks: [
          { rule: "Sweep", followed: true },
          { rule: "MSS", followed: true },
        ],
        followedPlan: false,
      }),
    ).toBe(false);
  });
});

describe("sample guard (WB-32)", () => {
  it("labels fewer than 20 trades as tracking, not proven", () => {
    expect(sampleStatus(15, 50).tracking).toBe(true);
    expect(sampleStatus(19, 50).tracking).toBe(true);
    expect(sampleStatus(20, 50).tracking).toBe(false);
  });

  it("asks before changing rules below the sample minimum, and not from it on", () => {
    expect(sampleStatus(18, 50).askOnRuleChange).toBe(true);
    expect(sampleStatus(49, 50).askOnRuleChange).toBe(true);
    expect(sampleStatus(50, 50).askOnRuleChange).toBe(false);
  });
});

describe("playbook body validation", () => {
  it("accepts a body with only a name", () => {
    expect(playbookBodyError({ name: "Range reclaim long" }, false)).toBeNull();
  });

  it("rejects an unknown direction", () => {
    expect(playbookBodyError({ name: "x", direction: "up" }, false)).not.toBeNull();
  });

  it("rejects a repGoal that is not a positive whole number", () => {
    expect(playbookBodyError({ name: "x", repGoal: 0 }, false)).not.toBeNull();
    expect(playbookBodyError({ name: "x", repGoal: 100 }, false)).toBeNull();
  });
});

describe("playbook columns on an existing journal", () => {
  it("migrates a journal one schema version behind, so the playbook columns arrive via COLUMN_MIGRATIONS", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { default: Database } = await import("better-sqlite3");
    // Importing the module does not open the database; the connection opens on first query.
    const { db, playbooks, SCHEMA_VERSION } = await import("@/db");
    const dir = mkdtempSync(join(tmpdir(), "playbook-legacy-"));
    const legacy = new Database(join(dir, "journal.db"));
    legacy.exec(
      `CREATE TABLE playbooks (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', rules_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL); PRAGMA user_version = ${SCHEMA_VERSION - 1};`,
    );
    legacy.close();
    process.env.JOURNAL_DATA_DIR = dir;
    expect(db.select().from(playbooks).all()).toEqual([]);
  });
});
