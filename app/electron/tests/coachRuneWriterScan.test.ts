// The rune writer's test factory (`createRuneWriterForTests`, a bare write of a page the session did not offer) must
// never reach the app: no source the app ships, nor a maintainer script, names an identifier ending in `ForTests`,
// except where runeWriter.ts defines it. The app writes runes only through `createRuneWriter(...).accept` (R21).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SCANNED = ["brain", "core", "electron", "ui", "scripts"];
const DEFINING = "electron/coach/runeWriter.ts";

/** Every source under the scanned folders, outside tests/ (and node_modules, dist). */
function sources(dir = appDir, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (dir === appDir && !SCANNED.includes(e.name)) continue;
      if (e.name === "tests" || e.name === "node_modules" || e.name === "dist") continue;
      sources(p, out);
    } else if (/\.(c|m)?[tj]s$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const FOR_TESTS = /[A-Za-z_$][\w$]*ForTests\b/g;
/** Every identifier ending in `ForTests` in a source text. */
const testOnlyNames = (text: string): string[] => text.match(FOR_TESTS) ?? [];

describe("the rune writer's test factory stays out of the app", () => {
  const files = sources();
  const rel = (f: string) => relative(appDir, f).split("\\").join("/");

  it("scans the app's sources and the scripts, not nothing", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map(rel)).toContain(DEFINING);
    expect(files.some((f) => rel(f).startsWith("scripts/"))).toBe(true);
    expect(files.some((f) => rel(f).startsWith("ui/"))).toBe(true);
    expect(files.some((f) => rel(f).includes("/tests/"))).toBe(false);
  });

  it("finds the definition in runeWriter.ts", () => {
    const text = readFileSync(join(appDir, DEFINING), "utf8");
    expect(text).toMatch(/export function createRuneWriterForTests\(/);
    expect(testOnlyNames(text)).toContain("createRuneWriterForTests");
  });

  it("would catch an import of it", () => {
    expect(testOnlyNames('import { createRuneWriter, createRuneWriterForTests } from "./coach/runeWriter.js";')).toEqual(["createRuneWriterForTests"]);
    expect(testOnlyNames("const w = runeWriter.createRuneWriterForTests(ports); w.writeUnofferedForTests(pick);"))
      .toEqual(["createRuneWriterForTests", "writeUnofferedForTests"]);
    expect(testOnlyNames('import { createRuneWriter } from "./coach/runeWriter.js";')).toEqual([]);
  });

  it("no source but runeWriter.ts names an identifier ending in ForTests", () => {
    const offenders = files.filter((f) => rel(f) !== DEFINING && testOnlyNames(readFileSync(f, "utf8")).length > 0).map(rel);
    expect(offenders).toEqual([]);
  });
});
