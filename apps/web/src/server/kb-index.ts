import Database from "better-sqlite3";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fitsClass, parseKnowledge, type InstrumentClass, type KbSection } from "@/lib/kb";

/**
 * knowledge/mentor.md, indexed for full-text search (SQLite FTS5, in memory). Rebuilt when the
 * file changes, so a regenerated knowledge base is live without a restart.
 */
const CANDIDATES = [
  join(process.cwd(), "knowledge", "mentor.md"),
  join(process.cwd(), "apps", "web", "knowledge", "mentor.md"),
  // Neutral sample shipped with the repository; your own file above takes precedence.
  join(process.cwd(), "knowledge", "mentor.example.md"),
  join(process.cwd(), "apps", "web", "knowledge", "mentor.example.md"),
];

let cache: { path: string; mtime: number; sections: KbSection[]; db: Database.Database } | null =
  null;

export function knowledgeBase() {
  const path = CANDIDATES.find((p) => existsSync(p));
  if (!path) return { sections: [] as KbSection[], db: null };
  const mtime = statSync(path).mtimeMs;
  if (cache?.path !== path || cache.mtime !== mtime) {
    const sections = parseKnowledge(readFileSync(path, "utf8"));
    const db = new Database(":memory:");
    db.exec(
      `CREATE VIRTUAL TABLE kb USING fts5(id UNINDEXED, title, aliases, body, tokenize = 'porter unicode61')`,
    );
    const insert = db.prepare("INSERT INTO kb (id, title, aliases, body) VALUES (?, ?, ?, ?)");
    for (const s of sections) insert.run(s.id, s.title, s.aliases.join(", "), s.body);
    cache?.db.close();
    cache = { path, mtime, sections, db };
  }
  return { sections: cache.sections, db: cache.db };
}

// filler words of his (German or English) notes that would match everything
const STOP = new Set(
  "zu und oder der die das den dem ein eine einen ich bin war hat habe hatte ist nicht nur noch auch dann dass da im in am an auf aus bei mit von vor nach so wie was es er the a an to of and or is it was i my me in on at for with this that".split(
    " ",
  ),
);

/**
 * German and English wordings of the same idea. When a question uses any phrase of a group, the
 * search also looks for the rest, so a German question finds the English section and back.
 */
const SYNONYMS: string[][] = [
  ["verlustserie", "verlustserien", "losing streak", "loss streak"],
  ["teilgewinn", "teilgewinne", "teilgewinnmitnahme", "partial", "partials", "tp1"],
  ["stop verschoben", "sl verschoben", "stop moved", "moved stop", "widened stop"],
  ["geduld", "ungeduld", "patience", "impatience", "waited", "forced"],
  ["einstand", "break even", "breakeven", "risk free"],
  ["positionsgröße", "positionsgroesse", "position size", "sizing", "oversized"],
  ["nachrichten", "news", "red folder", "event risk"],
  ["tagesplan", "daily plan", "pre-market", "preparation"],
  ["zu früh", "too early", "early exit"],
  ["zu spät", "too late", "late entry", "chased"],
  ["rache", "revenge", "make it back"],
  ["langeweile", "boredom", "bored", "overtrading"],
  ["regeln gebrochen", "broke rules", "discipline"],
];

const expandSynonyms = (text: string): string => {
  const extra: string[] = [];
  for (const group of SYNONYMS)
    if (group.some((phrase) => text.includes(phrase))) extra.push(...group);
  return extra.length ? `${text} ${extra.join(" ")}` : text;
};

/** Words of a trade or question as an FTS query: each word quoted, any may match. */
const ftsQuery = (terms: string[]) => {
  const words = new Set(
    expandSynonyms(terms.join(" ").toLowerCase())
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 2 && !STOP.has(w)),
  );
  return [...words].map((w) => `"${w}"`).join(" OR ");
};

const TABLE_KEYWORDS = {
  symbol: ["symbol", "instrument", "market", "markt", "asset", "pair", "ticker"],
  weekday: [
    "weekday",
    "day of the week",
    "wochentag",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "montag",
    "dienstag",
    "mittwoch",
    "donnerstag",
    "freitag",
  ],
  hour: [
    "hour",
    "time of day",
    "uhrzeit",
    "stunde",
    "session",
    "morning",
    "afternoon",
    "vormittag",
    "nachmittag",
  ],
  duration: ["holding", "duration", "hold time", "haltedauer", "haltezeit", "how long"],
  tag: ["tag", "tags", "label"],
  mistake: ["mistake", "fehler"],
  playbook: ["playbook", "setup", "strategy", "strategie"],
} as const;
export type AskTable = keyof typeof TABLE_KEYWORDS;

/**
 * Which aggregate tables a question needs: those whose keywords it contains. A question that
 * names none gets all of them, so nothing the answer might need is withheld.
 */
export function tablesForQuestion(question: string): AskTable[] {
  const q = question.toLowerCase();
  const all = Object.keys(TABLE_KEYWORDS) as AskTable[];
  const hit = all.filter((table) =>
    TABLE_KEYWORDS[table].some((k) => new RegExp(`\\b${k}`).test(q)),
  );
  return hit.length ? hit : all;
}

export interface KnowledgeQuery {
  /** tags, mistakes, emotion, playbook name, note or question words */
  terms: string[];
  /** symptoms the journal detected (lib/mentor-signals.ts) */
  signals: string[];
  cls: InstrumentClass;
  /** sections found by search or signal, before their refs are added */
  limit?: number;
  /** size budget for the non-core sections */
  maxChars?: number;
}

/**
 * The sections the mentor gets: the core ones, then the diagnoses for the detected symptoms,
 * then the best text matches, then what those point to, within the size budget. Reference
 * sections (ICT) only come in when the words ask for them directly.
 */
export function selectKnowledge(q: KnowledgeQuery): KbSection[] {
  const { sections, db } = knowledgeBase();
  if (!db) return [];
  const byId = new Map(sections.map((s) => [s.id, s]));
  const limit = q.limit ?? 5;
  const maxChars = q.maxChars ?? 9000;
  const picked: KbSection[] = [];
  const add = (s: KbSection | undefined, viaRef = false) => {
    if (!s || s.core || picked.includes(s)) return;
    if (!fitsClass(s, q.cls) && (viaRef || s.use !== "reference")) return;
    picked.push(s);
  };

  for (const sig of q.signals)
    for (const s of sections) if (s.signals.includes(sig) && picked.length < limit) add(s);

  const match = ftsQuery(q.terms);
  if (match) {
    const rows = db
      .prepare("SELECT id FROM kb WHERE kb MATCH ? ORDER BY bm25(kb, 0, 5.0, 10.0, 1.0) LIMIT 12")
      .all(match) as { id: string }[];
    for (const r of rows) if (picked.length < limit) add(byId.get(r.id));
  }

  for (const s of [...picked]) for (const r of s.refs) add(byId.get(r), true);

  const out = sections.filter((s) => s.core);
  let size = 0;
  for (const s of picked) {
    size += s.body.length;
    if (size > maxChars) break;
    out.push(s);
  }
  return out;
}

/** The sections as the prompt's <knowledge> block. */
export const knowledgeBlock = (sections: KbSection[]) =>
  `<knowledge>\n${sections
    .map((s) => `<section id="${s.id}" title="${s.title}">\n${s.body}\n</section>`)
    .join("\n")}\n</knowledge>`;
