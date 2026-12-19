import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Architekturinvarianten (PKG-24, ARC-01..05, ARC-38..39). Reine Dateisystem-Scans:
// keine Datenbank, kein Server, keine Netzwerkzugriffe.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const web = path.join(repo, "apps/web");
const src = path.join(web, "src");

/** Ausgangsstand: Routen mit direktem `@/db`-Import (ARC-04). Darf nicht wachsen. */
const ROUTE_DB_IMPORT_BASELINE = 47;
/** Bekannte Verletzung von ARC-01 (offen): lib importiert `@/server/validation`. */
const KNOWN_LIB_SERVER_IMPORTS = ["apps/web/src/lib/playbook-templates.ts"];
/** Wrapper-Dateien, in denen Next-Spezifika erlaubt sind (ARC-39). */
const NEXT_WRAPPERS = ["apps/web/src/server/api.ts", "apps/web/src/server/auth.ts"];

function walk(dir: string, keep: (file: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, keep));
    else if (keep(full)) out.push(full);
  }
  return out;
}

const isTs = (file: string) => /\.tsx?$/.test(file);
const rel = (file: string) => path.relative(repo, file).split(path.sep).join("/");
const read = (file: string) => fs.readFileSync(file, "utf8");

// Modulspezifikatoren aus import/export-from und dynamischem import().
const SPECIFIER =
  /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
function specifiers(file: string): string[] {
  return [...read(file).matchAll(SPECIFIER)].map((m) => m[1] ?? m[2] ?? "");
}

/** Tarjan-Algorithmus: alle Zyklen im Importgraph der server/-Module (ARC-05). */
function serverCycles(): { nodes: number; cycles: string[][] } {
  const serverDir = path.join(src, "server");
  const files = walk(serverDir, isTs);
  const known = new Set(files);
  const graph = new Map<string, Set<string>>();
  for (const file of files) {
    const deps = new Set<string>();
    for (const spec of specifiers(file)) {
      let target: string | null = null;
      if (spec.startsWith("./") || spec.startsWith("../"))
        target = path.resolve(path.dirname(file), spec);
      else if (spec.startsWith("@/server/")) target = path.join(src, spec.slice("@/".length));
      if (!target) continue;
      const hit = [target, `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")].find(
        (c) => known.has(c),
      );
      if (hit) deps.add(hit);
    }
    graph.set(file, deps);
  }
  let index = 0;
  const stack: string[] = [];
  const onStack = new Set<string>();
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const cycles: string[][] = [];
  const visit = (v: string): void => {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!indices.has(w)) {
        visit(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }
    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1 || graph.get(v)!.has(v)) cycles.push(component.map(rel));
    }
  };
  for (const file of files) if (!indices.has(file)) visit(file);
  return { nodes: files.length, cycles };
}

const apiRoutes = walk(path.join(src, "app/api"), (file) => path.basename(file) === "route.ts");
const uiFiles = [...walk(path.join(src, "lib"), isTs), ...walk(path.join(src, "components"), isTs)];
const pageFiles = walk(path.join(src, "app"), (file) => /\.tsx$/.test(file));

describe("API-Routen", () => {
  it("jede Route ruft handler() auf, also keine ungeschützte Route (Sanity: mehr als 70 Routen)", () => {
    expect(apiRoutes.length).toBeGreaterThan(70);
    const unguarded = apiRoutes.filter((file) => !/\bhandler\(/.test(read(file))).map(rel);
    expect(unguarded).toEqual([]);
  });

  it("Routen importieren höchstens so viele Datenbank-Module direkt wie im Ausgangsstand (ARC-04, Ratchet)", () => {
    const direct = apiRoutes.filter((file) => specifiers(file).includes("@/db")).length;
    expect(direct).toBeLessThanOrEqual(ROUTE_DB_IMPORT_BASELINE);
  });
});

describe("Schichtgrenzen", () => {
  it("lib/ und components/ importieren kein @/server und kein @/db, außer den dokumentierten Ausnahmen (ARC-01)", () => {
    const hits = uiFiles
      .filter((file) => specifiers(file).some((s) => s === "@/db" || s.startsWith("@/server")))
      .map(rel);
    expect(hits).toEqual(KNOWN_LIB_SERVER_IMPORTS);
  });

  it("App-Seiten (*.tsx unter app/) importieren kein @/server und kein @/db (ARC-01)", () => {
    const hits = pageFiles
      .filter((file) => specifiers(file).some((s) => s === "@/db" || s.startsWith("@/server")))
      .map(rel);
    expect(hits).toEqual([]);
  });

  it("Domänenpakete importieren keine node:-Module (ARC-02, Sanity: Dateien gefunden)", () => {
    const domain = [
      ...walk(path.join(repo, "packages/core/src"), isTs),
      ...walk(path.join(repo, "packages/importers/src"), isTs),
    ];
    expect(domain.length).toBeGreaterThan(10);
    const hits = domain.filter((file) => /["']node:/.test(read(file))).map(rel);
    expect(hits).toEqual([]);
  });

  it("apps/web importiert keine src-Interna der Pakete, nur die Paket-Exporte (ARC-38)", () => {
    const hits = walk(src, isTs)
      .filter((file) =>
        specifiers(file).some((s) => /^@cronix\/journal-(core|importers)\/(src|dist)\//.test(s)),
      )
      .map(rel);
    expect(hits).toEqual([]);
  });

  it("Next-Importe in server/ und lib/ nur in den Wrapper-Dateien (ARC-39)", () => {
    const hits = walk(path.join(src, "server"), isTs)
      .concat(walk(path.join(src, "lib"), isTs))
      .filter((file) => specifiers(file).some((s) => s === "next" || s.startsWith("next/")))
      .map(rel);
    expect(hits.filter((h) => !NEXT_WRAPPERS.includes(h))).toEqual([]);
  });

  it("server/-Module haben keine zyklischen Importe (ARC-05, Sanity: über 40 Module geprüft)", () => {
    const { nodes, cycles } = serverCycles();
    expect(nodes).toBeGreaterThan(40);
    expect(cycles).toEqual([]);
  });
});

describe("Schutzgrenzen", () => {
  it("mentor.ts und ai-scope.ts lesen die privaten Schlüssel learn.forwardJournal und sizeAudit nicht", () => {
    for (const file of ["server/mentor.ts", "server/ai-scope.ts"]) {
      const text = read(path.join(src, file));
      expect(text, file).not.toMatch(/forwardJournal|sizeAudit/);
    }
  });

  it("kein Test schreibt die privaten Wissensdateien mentor.md oder mentor.draft.md", () => {
    const tests = walk(path.join(web, "tests"), isTs).filter(
      (f) => !f.endsWith("architecture-invariants.test.ts"),
    );
    const hits = tests
      .filter((file) =>
        /\b(writeFile|writeFileSync|appendFile|appendFileSync|unlink|unlinkSync|rm|rmSync|rename|renameSync)\(\s*[^)]*mentor(\.draft)?\.md/.test(
          read(file),
        ),
      )
      .map(rel);
    expect(hits).toEqual([]);
  });
});

describe("Werkzeuge", () => {
  it("apps/web hat ein verify-Skript aus typecheck und Tests, ohne next build oder typegen", () => {
    const pkg = JSON.parse(read(path.join(web, "package.json"))) as {
      scripts?: Record<string, string>;
    };
    const verify = pkg.scripts?.verify;
    expect(verify).toBeDefined();
    expect(verify).toMatch(/tsc --noEmit/);
    expect(verify).toMatch(/vitest run/);
    expect(verify).not.toMatch(/next (build|typegen|dev|start)/);
  });

  it("packages/core typisiert auch tests/ mit (ARC-17)", () => {
    const cfg = JSON.parse(read(path.join(repo, "packages/core/tsconfig.json"))) as {
      include?: string[];
    };
    expect(cfg.include).toContain("tests");
  });
});
