import { finite, oneOf, stringList, text } from "@/server/validation";

/**
 * Playbook setup cards (WB-29), Stefan model cards (WB-30) and level/range cards (WB-31).
 * Texts follow the source table row by row. Where a PDF names nothing, the field stays empty
 * and the card shows "not named in the source". Nothing is added that the PDF does not say.
 * The Spot tranche (K12 in the A9 list) is not a template here.
 */

export const DIRECTIONS = ["long", "short", "both"] as const;
export type PlaybookDirection = (typeof DIRECTIONS)[number];

/** Sample sizes from WB-32: below this the card says "tracking, not proven". */
export const SAMPLE_PROOF_MIN = 20;

/** Focus pins for the 12-week plan (WB-06 / B-102): one main setup, at most one more. */
export const FOCUS_SETUP_MAX = 2;

export interface CompletenessCard {
  prerequisites: string[];
  triggers: string[];
  entryRule: string;
  stopRule: string;
  targetsRule: string;
  managementRule: string;
  invalidation: string;
}

export interface PlaybookTemplate extends CompletenessCard {
  name: string;
  direction: PlaybookDirection;
  marketRegime: string;
  mistakes: string[];
  source: string;
}

/** Empty defaults per template: every field the source does not name stays empty. */
const base = (): Omit<PlaybookTemplate, "name" | "source"> => ({
  direction: "both",
  marketRegime: "",
  prerequisites: [],
  triggers: [],
  entryRule: "",
  stopRule: "",
  targetsRule: "",
  managementRule: "",
  invalidation: "",
  mistakes: [],
});

export const PLAYBOOK_TEMPLATES: PlaybookTemplate[] = [
  {
    ...base(),
    name: "Asymmetric Setup",
    triggers: [
      "Preis klar im HTF-POI",
      "LTF-Sweep eines Session-Hochs/-Tiefs",
      "Bestätigte MSS",
      "Entry nur nach MSS, ab Golden Pocket mit gestapelten Konfluenzen",
    ],
    entryRule: "Nur nach MSS, ab Golden Pocket, mit gestapelten Konfluenzen",
    targetsRule: "Nächster Liquiditätspool",
    managementRule: "Ca. 50 % Teilgewinn, Rest trailen; Risiko 0,5 % oder 1 %",
    source: "S-057 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "SS Setup with HTF POI Deviation",
    triggers: [
      "Grind in HTF-POI",
      "Divergenz + SFPs/Three Drives",
      "Erste MSS",
      "Fib Punkt 0 zu Punkt 1",
    ],
    entryRule: "Limit .618 bis .658",
    stopRule: "Über Protected High",
    targetsRule: "−1 / −2 / −2.5",
    source: "S-049 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "ILTR",
    prerequisites: ["HTF-Impuls", "Unberührtes Hoch"],
    triggers: [
      "Erstes Tief in HTF-FVG/Pool",
      "MSS über die Trendlinie",
      "Nicht jagen, Retest abwarten",
    ],
    entryRule: "Mit FVG/iFVG, unter .618, POC/VAL, S/R-Flip",
    targetsRule: "Unberührtes Hoch",
    source: "S-051 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "4H Displacement Sweep, Short",
    direction: "short",
    triggers: [
      "Sweep des Hochs der Displacement-Kerze",
      "Im Kill Zone",
      "Folgekerzen schließen nicht darüber",
      "LTF-Trigger",
    ],
    source: "S-053 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "PO3 Reclaim, Long",
    direction: "long",
    triggers: [
      "Akkumulation",
      "Manipulation unter das Range-Tief",
      "Reclaim plus Trendlinienbruch",
      "LTF-Entry nach Reclaim",
    ],
    entryRule: "LTF-Entry nach Reclaim, nicht auf den Sweep",
    source: "S-054 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "CVD-Divergenz-Long mit .618-Retest",
    direction: "long",
    triggers: [
      "Bullische CVD-Divergenz",
      "Double Bottom mit Deviation und Reclaim",
      "Displacement mit Breaker, MSS",
      "Retest .618 hält",
    ],
    stopRule: "Unter dem Tief (Bildunterschrift)",
    targetsRule: "−2 / −2.5",
    mistakes: ["first entry at the initial low"],
    source: "S-068 (CVD, Case Study 2)",
  },
  {
    ...base(),
    name: "NY-open Asia sweep",
    prerequisites: [
      "Asia-Hoch/-Tief in den NY-Open gesweept",
      "pWH/pWL geraidet, Deviation/Reclaim",
    ],
    triggers: [
      "CVD divergiert",
      "Mind. 2 EQLs/EQHs als Ziel",
      "Stop über dem gesweepten Hoch",
      "Nicht in Seek-&-Destroy-Woche ohne reduziertes Risiko",
    ],
    stopRule: "Über dem gesweepten Hoch",
    targetsRule: "Mind. 2 EQLs/EQHs",
    source: "A-051 (Setup Models 008 S. 5)",
  },
  {
    ...base(),
    name: "Value area 80 % rule",
    triggers: [
      "Preis öffnet/spikt außerhalb der Vortages-Value-Area, nicht jagen",
      "Rückkehr in die VA",
      "Zwei 30-Min-Schlüsse innen",
    ],
    entryRule: "Nach dem zweiten 30-Min-Schluss innen",
    stopRule: "Knapp außerhalb der Einstiegs-Kante",
    targetsRule: "Teil am POC, Ziel Gegenseite",
    source: "A-026, S-039 (Stefans Aussage „ca. 80 %“, keine Garantie)",
  },
  {
    ...base(),
    name: "Range reversal",
    prerequisites: ["Range-Hoch/-Tief und Equilibrium markiert"],
    triggers: [
      "Sweep eines EQL/EQH oder Pivots",
      "Sweep an Key-Fib (.618 bis .786/GP)",
      "Horizontaler Pivot am selben Preis",
      "Kanal und/oder FVG",
    ],
    entryRule: "Nicht im Equilibrium",
    source: "A-015 (Setup Models 003 S. 10-11)",
  },
  {
    ...base(),
    name: "Trendline break + retest",
    triggers: [
      "Linie und Kontext",
      "Ort in der Range",
      "Divergenz/HTF-POI",
      "Eine Kerze jenseits ist kein Ausbruch",
      "Daily-Close jenseits, haltender Retest",
      "Konfluenzen stapeln",
      "Level für Level",
    ],
    targetsRule: "Erstes Ziel: Range-Mitte",
    source: "S-026 (Setup Models 003)",
  },
  {
    ...base(),
    name: "SFP into PDH + .786 + trendline",
    prerequisites: ["PDH, .786 und Linie am selben Preis"],
    triggers: ["SFP"],
    source: "S-027 (Setup Models 003)",
  },
  {
    ...base(),
    name: "Continuation short into weak lows",
    direction: "short",
    prerequisites: [
      "Downtrend",
      "Bounce bis .618 in bestätigte Supply",
      "Rechte Schulter M-Top",
      "Schwache EQL darunter",
    ],
    stopRule: "Über der Supply-Zone",
    targetsRule: "Knapp unter den EQL",
    source: "S-073 (Case Study 3)",
  },
  {
    ...base(),
    name: "SFP + reclaim at weak lows, long",
    direction: "long",
    triggers: ["Sweep der Lows (SFP an pWL/pML)", "Reclaim innerhalb 5 bis 15 Minuten"],
    stopRule: "Unter dem Sweep-Low",
    invalidation: "No reclaim, no trade",
    targetsRule: "Zwei Ziele (Werte nicht genannt)",
    managementRule: "Alarme statt Dauer-Screen",
    source: "S-074 (Case Study 3)",
  },
  {
    ...base(),
    name: "SS Setup, 1h long after a flush",
    direction: "long",
    prerequisites: ["1h: großer Flush, neue Range startet"],
    triggers: [
      "LTF-Sweep des intermediate Pivot-Tiefs im Golden Pocket",
      "Tiefer Rücksetzer in .618 bis .786",
      "pQL-Retest und Reclaim mit 1h-Bestätigung (1h-Schluss über dem pQL-Bereich)",
      "Fractal-Prüfzeile 1h: Kontext großer Flush · Tief LTF-Sweep · Ort GP, tief in .618 bis .786 · Bestätigung 1h-Schluss über pQL · Ziel Nachfrage, zweites Setup löst aus",
    ],
    source: "B-185, B-188 (Setup Models 010 S. 1–4)",
  },
  {
    ...base(),
    name: "SS Setup, 1m scalp",
    direction: "long",
    prerequisites: ["1m: HTF-PD-Array bereits genommen"],
    triggers: [
      "W-Bottom auf 1m",
      "Interne MSS auf 1m, Breaker",
      "FVG und .618 desselben Beins",
      "Fractal-Prüfzeile 1m: Kontext HTF-PD-Array genommen · Tief W-Bottom · Ort FVG plus .618 · Bestätigung interne MSS, Breaker · Ziel SD 2",
    ],
    entryRule: "Clean retest inside the FVG + .618",
    targetsRule: "SD 2: dasselbe Bein mit dem Fib messen, zwei Standardabweichungen projizieren",
    source: "B-186, B-187, B-188 (Setup Models 010 S. 2–4)",
  },
];

/** How many of the 7 WB-29 parts are filled: prerequisites, triggers, entry, stop, targets, management, invalidation. */
export const completenessOf = (card: CompletenessCard): number =>
  [
    card.prerequisites.length > 0,
    card.triggers.length > 0,
    card.entryRule.trim() !== "",
    card.stopRule.trim() !== "",
    card.targetsRule.trim() !== "",
    card.managementRule.trim() !== "",
    card.invalidation.trim() !== "",
  ].filter(Boolean).length;

/** A clean rep (WB-32): plan followed, every rule of the playbook ticked as followed. */
export const isCleanRep = (trade: {
  rules: string[];
  checks: { rule: string; followed: boolean }[];
  followedPlan: boolean;
}): boolean =>
  trade.rules.length > 0 &&
  trade.followedPlan &&
  trade.rules.every((rule) => trade.checks.some((check) => check.rule === rule && check.followed));

/** Sample guard (WB-32): under 20 trades = "tracking"; under the sample minimum a rule change asks first. */
export const sampleStatus = (trades: number, sampleMin: number) => ({
  tracking: trades < SAMPLE_PROOF_MIN,
  askOnRuleChange: trades < sampleMin,
});

const RULE_TEXT_MAX = 2000;

/**
 * Checks a playbook body from the API. Uses only the shared helpers in server/validation.ts.
 * `partial` = PATCH (every field optional). Returns the first problem or null.
 */
export function playbookBodyError(body: Record<string, unknown>, partial: boolean): string | null {
  const bad = (key: string) => `Invalid ${key}.`;
  const has = (key: string) => body[key] !== undefined;
  if (!partial || has("name")) if (!(text(body.name, 200) && body.name.trim())) return bad("name");
  for (const key of [
    "description",
    "marketRegime",
    "entryRule",
    "stopRule",
    "targetsRule",
    "managementRule",
    "invalidation",
    "source",
  ])
    if (has(key) && !text(body[key], key === "description" ? 20_000 : RULE_TEXT_MAX))
      return bad(key);
  for (const key of ["rules", "prerequisites", "triggers", "mistakes"])
    if (has(key) && !stringList(body[key])) return bad(key);
  if (has("direction") && !oneOf(body.direction, DIRECTIONS)) return bad("direction");
  if (
    has("repGoal") &&
    !(
      finite(body.repGoal) &&
      Number.isInteger(body.repGoal) &&
      body.repGoal >= 1 &&
      body.repGoal <= 10_000
    )
  )
    return bad("repGoal");
  if (has("isFocusSetup") && typeof body.isFocusSetup !== "boolean") return bad("isFocusSetup");
  return null;
}
