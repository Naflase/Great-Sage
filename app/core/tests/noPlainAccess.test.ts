import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTECTED_DATA_FILES } from "../secureFile.js";

/**
 * Static guard: the personal-data files (PROTECTED_DATA_FILES) are read and written only through secureFile.ts (readData/writeData),
 * never with readFileSync/writeFileSync, anywhere in app/core or app/electron.
 */
const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RAW_IO = /\b(readFileSync|writeFileSync)\b/;
const STORES = ["memoryStore.ts", "journalStore.ts", "workStore.ts", "suggestionsStore.ts", "identityStore.ts", "progressionStore.ts", "ritualStore.ts", "learnStore.ts", "protectedStore.ts"];
/** variables that hold a protected path in main.ts */
const PATH_VARS = ["memoryFile", "journalFile", "workFile", "suggestionsFile", "identityFile", "progressionFile", "ritualsFile", "learnFile", "explainFile", "protectedFiles"];
/** reads/writes the non-protected data files with raw fs, and the protected ones through the codec (checked below) */
const ALLOWED = new Set(["core/secureFile.ts", "electron/backup.ts"]);

function sources(): { rel: string; text: string }[] {
  return ["core", "electron"].flatMap((d) => readdirSync(join(APP, d))
    .filter((n) => /\.(c?ts)$/.test(n))
    .map((n) => ({ rel: `${d}/${n}`, text: readFileSync(join(APP, d, n), "utf8") })));
}

describe("protected data files never go through raw fs", () => {
  it("includes learning data files", () => {
    expect(PROTECTED_DATA_FILES).toEqual(expect.arrayContaining(["apprentissage.json", "explications.json"]));
  });
  it("the stores (and their shared helper) never import readFileSync or writeFileSync", () => {
    for (const n of STORES) expect(readFileSync(join(APP, "core", n), "utf8"), n).not.toMatch(RAW_IO);
  });

  it("no raw read or write names a protected file or a variable holding its path", () => {
    const names = PROTECTED_DATA_FILES.map((n) => n.replace(".", "\\."));
    const target = new RegExp(`(${[...names, ...PATH_VARS.map((v) => `\\b${v}\\b`)].join("|")})`);
    const offenders: string[] = [];
    for (const { rel, text } of sources()) {
      if (ALLOWED.has(rel)) continue;
      text.split("\n").forEach((line, i) => {
        if (RAW_IO.test(line) && target.test(line)) offenders.push(`${rel}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("backup.ts sends the protected files through the codec in both directions", () => {
    const text = readFileSync(join(APP, "electron", "backup.ts"), "utf8");
    expect(text).toMatch(/PROTECTED\.has\(n\) \? readData\(/);
    expect(text).toMatch(/if \(PROTECTED\.has\(n\)\) writeData\(/);
  });

  it("dataExport.ts reads the protected files only through readProtected and never names them", () => {
    const text = readFileSync(join(APP, "electron", "dataExport.ts"), "utf8");
    expect(text).toMatch(/import \{[^}]*readProtected[^}]*\} from "..\/core\/protectedStore\.js"/);
    expect(text).toMatch(/if \(s\.protected\) \{\s*const r = readCodec\(s\.path\)/);
    for (const n of PROTECTED_DATA_FILES) expect(text, n).not.toContain(n);
    expect(text).not.toMatch(/\b(readData|writeData)\b/);
  });

  it("main.ts lists every protected file of the export as protected, and the two plain ones as plain", () => {
    const text = readFileSync(join(APP, "electron", "main.ts"), "utf8");
    for (const v of ["memoryFile", "journalFile", "workFile", "suggestionsFile", "identityFile", "progressionFile", "ritualsFile", "learnFile", "explainFile"]) {
      expect(text, v).toMatch(new RegExp(`path: ${v}, protected: true`));
      expect(text, v).toMatch(new RegExp(`const protectedFiles = \\[[^\\]]*\\b${v}\\b`)); // unlocked and encrypted at rest
    }
    expect(text).toMatch(/\bmemory, progression,/); // the orchestrator holds the progression: « tout oublier » empties it too
    for (const v of ["growthFile", "onboardingFile"]) expect(text, v).toMatch(new RegExp(`path: ${v}, protected: false`));
  });
});
