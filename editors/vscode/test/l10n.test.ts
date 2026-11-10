import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
const json = (f: string): Record<string, string> => JSON.parse(read(f));
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? sources(join(dir, n)) : n.endsWith(".ts") ? [join(dir, n)] : []));

describe("localisation", () => {
  it("every vscode.l10n.t message in src has a French entry, and the bundle has no orphan", () => {
    const used = new Set<string>();
    for (const f of sources(join(root, "src"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/l10n\.t\(\s*"((?:[^"\\]|\\.)*)"/g)) used.add(JSON.parse(`"${m[1]}"`));
    }
    const bundle = json("l10n/bundle.l10n.fr.json");
    expect(used.size).toBeGreaterThan(5);
    expect([...used].filter((k) => !(k in bundle))).toEqual([]);
    expect(Object.keys(bundle).filter((k) => !used.has(k))).toEqual([]);
  });

  it("every %key% of package.json exists in both nls files, with the same keys in each", () => {
    const keys = [...read("package.json").matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]);
    const en = json("package.nls.json"), fr = json("package.nls.fr.json");
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) { expect(en[k], k).toBeTruthy(); expect(fr[k], k).toBeTruthy(); }
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it("package.json points at the l10n folder", () => {
    expect(JSON.parse(read("package.json")).l10n).toBe("./l10n");
  });
});
