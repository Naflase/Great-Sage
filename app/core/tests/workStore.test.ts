import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Beat } from "../beats.js";
import { EMPTY_WORK } from "../work.js";
import { loadWork, saveWork } from "../workStore.js";
import { dayKey } from "../journal.js";

const T0 = new Date(2026, 8, 29, 10, 0).getTime();
const now = new Date(T0 + 3_600_000);
const b = (over: Partial<Beat> = {}): Beat => ({ time: T0, project: "/p", file: "src/a.ts", language: "typescript", branch: null, isWrite: false, editor: "vscode", ...over });
const dirs: string[] = [];
const path = () => { const dir = mkdtempSync(join(tmpdir(), "sage-work-")); dirs.push(dir); return join(dir, "travail.json"); };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const totals = { total: 300, langages: { typescript: 300 }, projets: { "/p": 300 }, frameworks: {} };

describe("work store", () => {
  it("loads an old file without actor and keeps agent beats as they are", () => {
    const p = path();
    const agent = b({ time: T0 + 60_000, editor: "codex", acteur: "agent" });
    writeFileSync(p, JSON.stringify({ version: 1, battements: [b(), agent, { ...b({ time: T0 + 120_000 }), acteur: "humain" }], anciens: {}, dependances: {} }));
    expect(loadWork(p, now).data.battements).toEqual([b(), agent, b({ time: T0 + 120_000 })]);
  });
  it("round trips using an atomic write, including a new folder", () => {
    const p = join(path(), "nested", "travail.json");
    const data = { ...EMPTY_WORK, battements: [b()], anciens: { "2026-09-01": totals }, dependances: { "/p": { noms: ["react"], date: now.toISOString() } } };
    saveWork(p, data);
    expect(loadWork(p, now)).toEqual({ data, warning: null });
    expect(existsSync(`${p}.tmp`)).toBe(false);
    saveWork(p, EMPTY_WORK);
    expect(loadWork(p, now).data).toEqual(EMPTY_WORK);
  });
  it("missing file returns an independent empty state without writing", () => {
    const p = path();
    const result = loadWork(p, now);
    expect(result).toEqual({ data: EMPTY_WORK, warning: null });
    result.data.battements.push(b());
    expect(EMPTY_WORK.battements).toEqual([]);
    expect(existsSync(p)).toBe(false);
  });
  it.each(["{abîmé", "null", '{"version":2}'])("puts damaged file aside: %s", (raw) => {
    const p = path(); writeFileSync(p, raw);
    const aside = `${p}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
    expect(loadWork(p, now)).toEqual({ data: EMPTY_WORK, warning: `Temps de travail illisible, mis de côté dans ${aside.split("/").at(-1)}.` });
    expect(readFileSync(aside, "utf8")).toBe(raw);
    expect(existsSync(p)).toBe(false);
  });
  it("only valid entries survive hostile types and prototype keys", () => {
    const p = path();
    const raw = JSON.parse('{"version":1,"anciens":{"__proto__":{"total":1},"2026-09-01":{"total":"x"}},"dependances":{"relatif":{"noms":["react"],"date":"x"},"__proto__":{}}}');
    raw.battements = [b(), b({ file: ".env" }), { ...b(), content: "secret" }, { ...b(), time: "x" }, null, [], b({ time: NaN }), b({ time: 1e100 }), b({ time: now.getTime() + 120_001 })];
    raw.anciens["2026-09-02"] = { total: 300, langages: { typescript: 300, constructor: 2, BAD: 1, python: -1, rust: "3" }, projets: { "/p": 300, relatif: 2 } };
    raw.anciens["2026-09-03"] = { total: -1 };
    raw.anciens["2026-09-04"] = { total: null };
    raw.dependances["/p"] = { noms: ["react", 2, null, {}, "__proto__", "../bad", "bad name"], date: now.toISOString() };
    raw.dependances["/q"] = { noms: "react", date: now.toISOString() };
    writeFileSync(p, JSON.stringify(raw));
    const result = loadWork(p, now);
    expect(result.warning).toBeNull();
    expect(result.data.battements).toEqual([b()]);
    expect(result.data.anciens).toEqual({ "2026-09-02": { total: 300, langages: { typescript: 300, constructor: 2 }, projets: { "/p": 300 }, frameworks: {} } });
    expect(result.data.dependances).toEqual({ "/p": { noms: ["react"], date: now.toISOString() } });
    expect(Object.getPrototypeOf(result.data.anciens)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.data.anciens["2026-09-02"].langages)).toBe(Object.prototype);
  });
  it("a 16-day-old beat in the file ends up in anciens", () => {
    const p = path(); const time = T0 - 16 * 86_400_000;
    writeFileSync(p, JSON.stringify({ ...EMPTY_WORK, battements: [b({ time }), b({ time: time + 300_000 }), b()] }));
    expect(loadWork(p, now)).toEqual({ data: { ...EMPTY_WORK, battements: [b()], anciens: { [dayKey(new Date(time))]: { ...totals, agents: {}, agentsLangages: {} } } }, warning: null });
  });
  it("drops a year-500 beat at load and freezes two beats from 28 days ago", () => {
    const p = path();
    const time = T0 - 28 * 86_400_000;
    const ancient = Date.UTC(500, 0, 1);
    writeFileSync(p, JSON.stringify({ ...EMPTY_WORK, battements: [
      b({ time: ancient }), b({ time: ancient + 300_000 }),
      b({ time }), b({ time: time + 300_000 }), b(),
    ] }));
    expect(loadWork(p, now)).toEqual({
      data: { ...EMPTY_WORK, battements: [b()], anciens: { [dayKey(new Date(time))]: { ...totals, agents: {}, agentsLangages: {} } } },
      warning: null,
    });
  });
  it.each([null, [], "bad", 123])("ignores malformed collections: %j", (value) => {
    const p = path(); writeFileSync(p, JSON.stringify({ version: 1, battements: value, anciens: value, dependances: value }));
    expect(loadWork(p, now)).toEqual({ data: EMPTY_WORK, warning: null });
  });
  it("reads frozen agent totals and drops malformed keys", () => {
    const p = path();
    writeFileSync(p, JSON.stringify({ version: 1, battements: [], dependances: {}, anciens: {
      "2026-09-01": { ...totals, agents: { codex: 40, "Bad Tool": 5, "claude-code": -1 }, agentsLangages: { typescript: { codex: 40 }, "!!": { codex: 1 } } },
      "2026-09-02": totals,
    } }));
    const a = loadWork(p, now).data.anciens;
    expect(a["2026-09-01"]).toEqual({ ...totals, agents: { codex: 40 }, agentsLangages: { typescript: { codex: 40 } } });
    expect(a["2026-09-02"]).toEqual(totals); // an old day stays exactly as it was
  });
  it("caps frozen agent seconds at the day total and at their language, each one and their sum", () => {
    const p = path();
    writeFileSync(p, JSON.stringify({ version: 1, battements: [], dependances: {}, anciens: {
      "2026-09-01": { ...totals, agents: { codex: 1e9, "claude-code": 200 },
        agentsLangages: { typescript: { codex: 1e9, "claude-code": 200 }, python: { codex: 50 } } },
      "2026-09-02": { ...totals, agents: { codex: 100, "claude-code": 50 }, agentsLangages: { typescript: { codex: 100 } } },
    } }));
    const a = loadWork(p, now).data.anciens;
    // each clamped to 300 (codex 300, claude-code 200), then their sum 500 scaled down to the day's 300: 3/5 each
    expect(a["2026-09-01"]).toEqual({ ...totals, agents: { codex: 180, "claude-code": 120 },
      agentsLangages: { typescript: { codex: 180, "claude-code": 120 }, python: { codex: 0 } } });
    expect(a["2026-09-02"]).toEqual({ ...totals, agents: { codex: 100, "claude-code": 50 }, agentsLangages: { typescript: { codex: 100 } } }); // a valid day is untouched
  });
  it("rejects non-finite totals from JSON numeric overflow", () => {
    const p = path(); writeFileSync(p, '{"version":1,"anciens":{"2026-09-01":{"total":1e400}}}');
    expect(loadWork(p, now)).toEqual({ data: EMPTY_WORK, warning: null });
  });
  it("handles huge arrays without spreading them as arguments and caps raw beats", () => {
    const p = path();
    const beats = Array.from({ length: 130_000 }, (_, i) => b({ time: T0 - (130_000 - i) * 1000, file: `src/f${i}.ts` }));
    writeFileSync(p, JSON.stringify({ ...EMPTY_WORK, battements: beats }));
    const result = loadWork(p, now);
    expect(result.warning).toBeNull();
    expect(result.data.battements).toEqual(beats.slice(-30_000));
    expect(Object.values(result.data.anciens).reduce((s, d) => s + d.total, 0)).toBe(100_000);
  }, 30_000);
});

it("loads legacy frameworks and drops unknown ids", () => {
  const p = path();
  const legacy = { total: 300, langages: { typescript: 300 }, projets: { "/p": 300 } };
  writeFileSync(p, JSON.stringify({ ...EMPTY_WORK, anciens: {
    "2026-09-01": legacy, "2026-09-02": { ...totals, frameworks: { react: 20, unknown: 30 } },
  } }));
  expect(loadWork(p, now).data.anciens["2026-09-01"].frameworks).toEqual({});
  expect(loadWork(p, now).data.anciens["2026-09-02"].frameworks).toEqual({ react: 20 });
});
