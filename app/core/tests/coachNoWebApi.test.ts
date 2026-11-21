// The app reads game data only from the local Live Client Data API. Riot's web API, its developer key and Data
// Dragon belong to the maintainer scripts (app/scripts/), run by hand: no source the app ships names them.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildsDir } from "../../scripts/coach/store.js";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "../..");
const repoRoot = join(appDir, "..");
const SHIPPED = ["brain", "core", "electron", "ui"];
const FORBIDDEN = ["api.riotgames.com", "X-Riot-Token", "RIOT_API_KEY", "ddragon.leagueoflegends.com"];

/** Every .ts / .cts under the shipped folders, outside tests/ (and node_modules, dist, generated output). */
function shippedSources(dir = appDir, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (dir === appDir && !SHIPPED.includes(e.name)) continue;
      if (e.name === "tests" || e.name === "node_modules" || e.name === "dist") continue;
      shippedSources(p, out);
    } else if (/\.c?ts$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const offenders = (term: string, files: string[], read: (f: string) => string): string[] =>
  files.filter((f) => read(f).toLowerCase().includes(term.toLowerCase())).map((f) => relative(appDir, f));

describe("the app never names Riot's web API", () => {
  const files = shippedSources();

  it("scans the shipped sources, not nothing", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.endsWith("core/coach/winModel.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith(".cts"))).toBe(true);
    expect(files.some((f) => f.includes(`${join("core", "tests")}`))).toBe(false);
    expect(files.some((f) => f.includes("scripts"))).toBe(false);
  });

  for (const term of FORBIDDEN) {
    it(`no source of app/{brain,core,electron,ui} outside tests/ contains ${term}`, () => {
      expect(offenders(term, files, (f) => readFileSync(f, "utf8"))).toEqual([]);
    });
  }

  it("the scan would catch a mention", () => {
    const planted = new Map([["a.ts", "fetch('https://euw1.api.riotgames.com/x')"], ["b.ts", "const h = { 'x-riot-token': k }"], ["c.ts", "// fine"]]);
    expect(offenders("api.riotgames.com", [...planted.keys()], (f) => planted.get(f)!)).toEqual(["a.ts"]);
    expect(offenders("X-Riot-Token", [...planted.keys()], (f) => planted.get(f)!)).toEqual(["b.ts"]);
  });
});

describe("the maintainer data stays out of git", () => {
  const ignored = (path: string): number | null =>
    spawnSync("git", ["check-ignore", "-q", path], { cwd: repoRoot }).status;

  it("git check-ignore -q data/coach/matchs/x.json.gz exits 0, from the repository root", () => {
    expect(ignored("data/coach/matchs/x.json.gz")).toBe(0);
    expect(ignored("data/coach/matchs/manifest.json")).toBe(0);
    expect(ignored("data/coach/matchs/items-14.23.json")).toBe(0);
  });

  it("the builds folder the scripts write to is ignored too, wherever the constant puts it", () => {
    const folder = relative(repoRoot, buildsDir(repoRoot));
    expect(folder).toBe(join("data", "coach", "builds"));
    expect(ignored(`${folder}/EUW1_1.json.gz`)).toBe(0);
  });

  it("the check is not vacuous: a tracked source file is not ignored", () => {
    expect(ignored("app/scripts/coach/riotFetch.ts")).toBe(1);
  });
});
