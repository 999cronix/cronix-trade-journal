/**
 * The mentor's knowledge base (knowledge/mentor.md) as sections. Each section has an id, the
 * instruments it applies to, words that find it, sections it pulls along and the symptoms
 * (computed by the journal) it explains. See the comment at the top of mentor.md.
 */

export type KbUse = "all" | "crypto" | "futures" | "reference";
/** What a trade or a question is about: decides whose execution rules apply. */
export type InstrumentClass = "futures" | "crypto" | "mixed";

export interface KbSection {
  id: string;
  title: string;
  use: KbUse;
  core: boolean;
  aliases: string[];
  refs: string[];
  signals: string[];
  body: string;
}

const list = (v: string) =>
  v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function parseKnowledge(md: string): KbSection[] {
  const text = md.replace(/<!--[\s\S]*?-->/g, "");
  const out: KbSection[] = [];
  for (const chunk of text.split(/^## /m).slice(1)) {
    const [head = "", ...lines] = chunk.split("\n");
    const [id = "", ...title] = head.split("|");
    const s: KbSection = {
      id: id.trim(),
      title: title.join("|").trim(),
      use: "all",
      core: false,
      aliases: [],
      refs: [],
      signals: [],
      body: "",
    };
    let i = 0;
    for (; i < lines.length; i++) {
      const m = /^(use|core|aliases|refs|signals):\s*(.*)$/.exec(lines[i]!.trim());
      if (!m) break;
      const [, key, value = ""] = m;
      if (key === "use") s.use = value.trim() as KbUse;
      else if (key === "core") s.core = value.trim() === "yes";
      else if (key === "aliases") s.aliases = list(value.toLowerCase());
      else if (key === "refs") s.refs = list(value);
      else if (key === "signals") s.signals = list(value);
    }
    // a "# Part" heading ends the section body
    s.body = lines
      .slice(i)
      .join("\n")
      .replace(/^# .*$/gm, "")
      .trim();
    if (s.id) out.push(s);
  }
  return out;
}

/** Problems that would make the file mislead the mentor: duplicate ids, dead refs, bad use. */
export function checkKnowledge(sections: KbSection[]): string[] {
  const ids = new Set<string>();
  const problems: string[] = [];
  for (const s of sections) {
    if (ids.has(s.id)) problems.push(`duplicate id ${s.id}`);
    ids.add(s.id);
    if (!["all", "crypto", "futures", "reference"].includes(s.use))
      problems.push(`${s.id}: unknown use "${s.use}"`);
    if (!s.body) problems.push(`${s.id}: empty`);
  }
  for (const s of sections)
    for (const r of s.refs) if (!ids.has(r)) problems.push(`${s.id}: unknown ref ${r}`);
  return problems;
}

// gold first: exchanges list it as XAUUSDT, which would otherwise read as crypto
const GOLD = /XAU|GOLD|^M?GC/i;
const FUTURES = /^(M?NQ|M?ES|US100|US500|USTEC|NAS100|SPX)/i;
const CRYPTO = /(BTC|ETH|SOL|XRP|DOGE|BNB|ADA|AVAX|LINK|USDT|USDC|PERP)/i;

/** Index futures and gold follow PB Blake's execution rules, crypto Stefan B's. */
export function instrumentClass(symbols: string[]): InstrumentClass {
  const classes = new Set(
    symbols.map((s) =>
      GOLD.test(s) || FUTURES.test(s) ? "futures" : CRYPTO.test(s) ? "crypto" : "mixed",
    ),
  );
  return classes.size === 1 ? ([...classes][0] as InstrumentClass) : "mixed";
}

/** The routing as a fact line, so the model never has to guess the instrument's teacher. */
export const routingFact = (cls: InstrumentClass) =>
  `[Routing] ${
    cls === "futures"
      ? "index futures / gold: execution rules from PB Blake"
      : cls === "crypto"
        ? "crypto: execution rules from Stefan B"
        : "mixed instruments: PB Blake for index futures and gold, Stefan B for crypto"
  }; psychology and context from Stefan B.`;

/** Whether a section may be sent for trades of this class (reference only when asked by name). */
export const fitsClass = (s: KbSection, cls: InstrumentClass) =>
  s.use === "all" || (s.use !== "reference" && (cls === "mixed" || s.use === cls));
