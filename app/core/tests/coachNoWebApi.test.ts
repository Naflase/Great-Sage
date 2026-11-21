// Riot's web API is named by one runtime module only, electron/coach/riotWeb.ts, which sends the user's own key
// (Keychain) for the players' profiles. The maintainer's key variable and Data Dragon belong to the scripts
// (app/scripts/), run by hand: no source the app ships names them.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildsDir } from "../../scripts/coach/store.js";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "../..");
const repoRoot = join(appDir, "..");
const SHIPPED = ["brain", "core", "electron", "ui"];
const WEB_API_MODULE = "electron/coach/riotWeb.ts";                    // the one runtime module allowed to name the host and the header
const FORBIDDEN_OUTSIDE = ["api.riotgames.com", "X-Riot-Token"];      // forbidden in every shipped source but WEB_API_MODULE
const FORBIDDEN_EVERYWHERE = ["RIOT_API_KEY", "ddragon.leagueoflegends.com"];   // the maintainer's key variable and Data Dragon: never in the app
const WEB_API_IMPORTERS = ["electron/coach/profiles.ts", "electron/main.ts"];   // the only shipped sources allowed to import it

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

const IMPORTS_WEB_API = /from\s+["'][^"']*\/riotWeb\.js["']|(?:import|require)\(\s*["'][^"']*\/riotWeb\.js["']/;

const offenders = (term: string, files: string[], read: (f: string) => string): string[] =>
  files.filter((f) => read(f).toLowerCase().includes(term.toLowerCase())).map((f) => relative(appDir, f));

describe("the app names Riot's web API in one module only", () => {
  const files = shippedSources();
  const read = (f: string) => readFileSync(f, "utf8");

  it("scans the shipped sources, not nothing", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.endsWith("core/coach/winModel.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith(".cts"))).toBe(true);
    expect(files.some((f) => f.includes(`${join("core", "tests")}`))).toBe(false);
    expect(files.some((f) => f.includes("scripts"))).toBe(false);
  });

  for (const term of FORBIDDEN_EVERYWHERE) {
    it(`no source of app/{brain,core,electron,ui} outside tests/ contains ${term}`, () => {
      expect(offenders(term, files, read)).toEqual([]);
    });
  }

  for (const term of FORBIDDEN_OUTSIDE) {
    it(`no source of app/{brain,core,electron,ui} outside tests/ but ${WEB_API_MODULE} contains ${term}`, () => {
      expect(offenders(term, files, read).filter((f) => f !== WEB_API_MODULE)).toEqual([]);
    });
  }

  it(`${WEB_API_MODULE} exists and names both the host and the header: the exemption is not stale`, () => {
    const module = files.find((f) => relative(appDir, f) === WEB_API_MODULE);
    expect(module).toBeDefined();
    for (const term of FORBIDDEN_OUTSIDE) expect(offenders(term, [module!], read)).toEqual([WEB_API_MODULE]);
  });

  it(`only ${WEB_API_IMPORTERS.join(" and ")} import riotWeb.js`, () => {
    const importers = files.filter((f) => IMPORTS_WEB_API.test(read(f))).map((f) => relative(appDir, f));
    expect(importers.filter((f) => !WEB_API_IMPORTERS.includes(f))).toEqual([]);
  });

  it("the scan would catch a mention", () => {
    const planted = new Map([["a.ts", "fetch('https://euw1.api.riotgames.com/x')"], ["b.ts", "const h = { 'x-riot-token': k }"], ["c.ts", "// fine"]]);
    expect(offenders("api.riotgames.com", [...planted.keys()], (f) => planted.get(f)!)).toEqual(["a.ts"]);
    expect(offenders("X-Riot-Token", [...planted.keys()], (f) => planted.get(f)!)).toEqual(["b.ts"]);
  });

  it("the import scan would catch an importer, static, dynamic or require, and not riotWebData.js", () => {
    expect(IMPORTS_WEB_API.test('import { createRiotWeb } from "./coach/riotWeb.js";')).toBe(true);
    expect(IMPORTS_WEB_API.test("const m = await import( '../coach/riotWeb.js' );")).toBe(true);
    expect(IMPORTS_WEB_API.test('const { createRiotWeb } = require("./coach/riotWeb.js");')).toBe(true);
    expect(IMPORTS_WEB_API.test("const w = require( '../electron/coach/riotWeb.js' );")).toBe(true);
    expect(IMPORTS_WEB_API.test('const d = require("../core/coach/riotWebData.js");')).toBe(false);
    expect(IMPORTS_WEB_API.test('import { RIOT_KEY_SHAPE } from "../core/coach/riotWebData.js";')).toBe(false);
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
