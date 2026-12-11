import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../i18n.js";
import { EMPTY_PROGRESSION, MAX_NOTIONS, NOTION_RETENTION_DAYS, loadProgression, recordNotions, saveProgression } from "../progressionStore.js";
import { PLAIN_CODEC, PROTECTED_DATA_FILES, isEncrypted, makeCodec, setDataCodec } from "../secureFile.js";
import type { Notion } from "../untrusted.js";

const NOW = new Date("2026-10-20T10:00:00.000Z");
const dirs: string[] = [];
const file = () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-progress-"));
  dirs.push(dir);
  return join(dir, "progression.json");
};
const stat = { vues: 1, dernier: NOW.toISOString(), difficulte: 2 };
const names = Array.from({ length: 201 }, (_, i) => `notion ${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + i % 26)}`);
afterEach(() => { setDataCodec(PLAIN_CODEC); dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })); });

describe("progression.json", () => {
  it("records a notion: count, last seen, mean difficulty", () => {
    const first = recordNotions(EMPTY_PROGRESSION, [{ nom: "récursion", difficulte: 3 }], NOW);
    const later = new Date(NOW.getTime() + 1000);
    const second = recordNotions(first, [{ nom: "récursion", difficulte: 1 }], later);
    expect(second.notions["récursion"]).toEqual({ vues: 2, dernier: later.toISOString(), difficulte: 2, somme: 4 });
    const third = recordNotions(second, [{ nom: "récursion", difficulte: 1 }], later);
    expect(third.notions["récursion"].difficulte).toBe(1.67);
    expect(first.notions["récursion"].vues).toBe(1);
    expect(EMPTY_PROGRESSION.notions).toEqual({});
  });

  it("validates and deduplicates incoming notions with the shared cleaner", () => {
    const notions = [{ nom: " RÉCURSION ", difficulte: 3 }, { nom: "récursion", difficulte: 1 },
      { nom: "src/x", difficulte: 2 }, { nom: "constructor", difficulte: 1 }, { nom: "boucles", difficulte: 9 }];
    expect(recordNotions(EMPTY_PROGRESSION, notions as Notion[], NOW).notions).toEqual({ "récursion": { ...stat, difficulte: 3, somme: 3 } });
  });

  it("the mean keeps moving after hundreds of views (a running 2-decimal mean froze near 400)", () => {
    let data = EMPTY_PROGRESSION;
    for (let i = 0; i < 500; i++) data = recordNotions(data, [{ nom: "tri", difficulte: 1 }], NOW);
    for (let i = 0; i < 500; i++) data = recordNotions(data, [{ nom: "tri", difficulte: 3 }], NOW);
    expect(data.notions["tri"]).toMatchObject({ vues: 1000, difficulte: 2, somme: 2000 });
  });

  it("an older file without the sum keeps working: the sum is rebuilt from the mean", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ version: 1, notions: { tri: { vues: 400, dernier: NOW.toISOString(), difficulte: 1 } } }));
    let data = loadProgression(p).data;
    expect(data.notions["tri"]).toEqual({ vues: 400, dernier: NOW.toISOString(), difficulte: 1 });
    for (let i = 0; i < 400; i++) data = recordNotions(data, [{ nom: "tri", difficulte: 3 }], NOW);
    expect(data.notions["tri"]).toMatchObject({ vues: 800, difficulte: 2, somme: 1600 });
    writeFileSync(p, JSON.stringify({ version: 1, notions: { tri: { vues: 2, dernier: NOW.toISOString(), difficulte: 2, somme: 99 } } }));
    expect(loadProgression(p).data.notions["tri"]).toEqual({ vues: 2, dernier: NOW.toISOString(), difficulte: 2 }); // an impossible sum is dropped
  });

  it("keeps at most 200 notions, the least recently seen leaves", () => {
    let data = EMPTY_PROGRESSION;
    for (const [i, nom] of names.slice(0, 200).entries()) data = recordNotions(data, [{ nom, difficulte: 2 }], new Date(NOW.getTime() + i));
    data = recordNotions(data, [{ nom: names[0], difficulte: 2 }], new Date(NOW.getTime() + 300));
    data = recordNotions(data, [{ nom: names[200], difficulte: 2 }], new Date(NOW.getTime() + 400));
    expect(MAX_NOTIONS).toBe(200);
    expect(Object.keys(data.notions)).toHaveLength(200);
    expect(data.notions[names[1]]).toBeUndefined();
    expect(data.notions[names[0]].vues).toBe(2);
  });

  it("prefers notions touched now when all timestamps are equal", () => {
    let data = EMPTY_PROGRESSION;
    for (let i = 0; i < MAX_NOTIONS; i++) {
      const suffix = String.fromCharCode(97 + (i % 26)).repeat(1) + String.fromCharCode(97 + Math.floor(i / 26));
      data = recordNotions(data, [{ nom: `old ${suffix}`, difficulte: 2 }], NOW);
    }
    data = recordNotions(data, [{ nom: "new notion", difficulte: 2 }], NOW);
    expect(Object.keys(data.notions)).toHaveLength(MAX_NOTIONS);
    expect(data.notions["new notion"]).toBeDefined();
  });

  it("round trip through the codec, file mode 0600, no plaintext", () => {
    const p = file();
    setDataCodec(makeCodec(randomBytes(32)));
    const data = recordNotions(EMPTY_PROGRESSION, [{ nom: "récursion", difficulte: 2 }], NOW);
    expect(PROTECTED_DATA_FILES).toContain("progression.json");
    expect(saveProgression(p, data)).toBe(true);
    expect(isEncrypted(readFileSync(p, "utf8"))).toBe(true);
    expect(readFileSync(p, "utf8")).not.toContain("récursion");
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(loadProgression(p)).toEqual({ data, warning: null });
  });

  it("a locked file is never written", () => {
    const p = file();
    setDataCodec(makeCodec(randomBytes(32)));
    saveProgression(p, EMPTY_PROGRESSION);
    const before = readFileSync(p);
    setDataCodec(makeCodec(randomBytes(32)));
    expect(loadProgression(p)).toEqual({ data: EMPTY_PROGRESSION, locked: true, warning: t("memoryStore.locked", { file: "progression.json" }) });
    expect(saveProgression(p, EMPTY_PROGRESSION)).toBe(false);
    expect(readFileSync(p)).toEqual(before);
    expect(readdirSync(join(p, ".."))).toEqual(["progression.json"]);
  });

  it("hand-edited bad keys and values are dropped", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ version: 1, notions: {
      " RÉCURSION ": stat, "src/x": stat, constructor: stat,
      negatif: { ...stat, vues: -1 }, fraction: { ...stat, vues: 1.5 },
      grand: { ...stat, difficulte: 9 }, petit: { ...stat, difficulte: 0 },
      date: { ...stat, dernier: "invalid" }, nul: null,
    } }));
    expect(loadProgression(p)).toEqual({ data: { version: 1, notions: { "récursion": stat } }, warning: null });
  });

  it("caps hand-edited files after validating their entries", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ version: 1, notions: Object.fromEntries(names.map((n, i) => [n, { ...stat, dernier: new Date(NOW.getTime() + i).toISOString() }])) }));
    const data = loadProgression(p).data;
    expect(Object.keys(data.notions)).toHaveLength(200);
    expect(data.notions[names[0]]).toBeUndefined();
  });

  it("clamps future timestamps so a hand-edited date cannot pin a notion", () => {
    const p = file();
    const future = new Date(NOW.getTime() + 10 * 365 * 86_400_000).toISOString();
    writeFileSync(p, JSON.stringify({ version: 1, notions: {
      "future notion": { ...stat, dernier: future },
      "current notion": stat,
    } }));
    expect(loadProgression(p, NOW).data.notions["future notion"].dernier).toBe(NOW.toISOString());
  });

  it("expires notions older than the retention window", () => {
    const p = file();
    const old = new Date(NOW.getTime() - (NOTION_RETENTION_DAYS + 1) * 86_400_000).toISOString();
    writeFileSync(p, JSON.stringify({ version: 1, notions: {
      "stale notion": { ...stat, dernier: old },
      "recent notion": stat,
    } }));
    expect(Object.keys(loadProgression(p, NOW).data.notions)).toEqual(["recent notion"]);
  });

  it("returns independent defaults when absent", () => {
    const p = file();
    const loaded = loadProgression(p);
    expect(loaded).toEqual({ data: EMPTY_PROGRESSION, warning: null });
    loaded.data.notions.test = stat;
    expect(loadProgression(p).data.notions).toEqual({});
  });

  it.each(["{broken", '{"version":2}'])("sets damaged JSON or schema aside: %s", (text) => {
    const p = file();
    writeFileSync(p, text);
    const aside = `${p}.corrompu-2026-10-20T10-00-00-000Z`;
    expect(loadProgression(p, NOW)).toEqual({ data: EMPTY_PROGRESSION, warning: t("memoryStore.setAside", { file: aside.split("/").at(-1)! }) });
    expect(existsSync(p)).toBe(false);
    expect(readFileSync(aside, "utf8")).toBe(text);
  });

  it("reports a failed set-aside without rewriting the damaged file", () => {
    const p = file();
    writeFileSync(p, "{broken");
    mkdirSync(`${p}.corrompu-2026-10-20T10-00-00-000Z`);
    expect(loadProgression(p, NOW)).toEqual({ data: EMPTY_PROGRESSION, warning: t("memoryStore.cannotSetAside", { file: "progression.json" }) });
    expect(readFileSync(p, "utf8")).toBe("{broken");
  });
});
