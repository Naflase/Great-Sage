import { describe, expect, it } from "vitest";
import type { Beat } from "../beats.js";
import { dayKey } from "../journal.js";
import { creditTotals, keep, sumTotals } from "../workTime.js";
import { EMPTY_WORK, MAX_BEATS, addBeats, prune, setDependencies, type WorkData } from "../work.js";

const T0 = new Date(2026, 8, 29, 10, 0).getTime();
const now = new Date(T0 + 3_600_000);
const b = (minute: number, over: Partial<Beat> = {}): Beat => ({
  time: T0 + minute * 60_000, project: "/p", file: "src/a.ts", language: "typescript",
  branch: null, isWrite: false, editor: "vscode", ...over,
});
const data = (battements: Beat[]): WorkData => ({ ...structuredClone(EMPTY_WORK), battements });

describe("work", () => {
  it("throttle", () => {
    expect(addBeats(EMPTY_WORK, [b(0), b(1), b(2.5)], now)).toMatchObject({ kept: 2, data: { battements: [b(0), b(2.5)] } });
    expect(addBeats(data([b(0)]), [b(1, { isWrite: true })], now).kept).toBe(1);
    expect(addBeats(EMPTY_WORK, [b(0, { isWrite: true }), b(5 / 60, { isWrite: true })], now).kept).toBe(1);
    expect(addBeats(EMPTY_WORK, [b(0), b(0, { file: "src/b.ts" }), b(0, { project: "/q" })], now).kept).toBe(3);
    expect(addBeats(data([b(0)]), [b(2)], now).kept).toBe(1);
    expect(addBeats(data([b(0)]), [b(10 / 60, { isWrite: true })], now).kept).toBe(1);
  });
  it("a write is throttled only against earlier writes", () => {
    // An edit then Cmd+S 5 s later: the save is kept.
    expect(addBeats(EMPTY_WORK, [b(0), b(5 / 60, { isWrite: true })], now).kept).toBe(2);
    expect(addBeats(data([b(0)]), [b(5 / 60, { isWrite: true })], now).kept).toBe(1);
    // Two saves 5 s apart: only the first (the edit in between waits 2 min after it).
    expect(addBeats(EMPTY_WORK, [b(0, { isWrite: true }), b(2 / 60), b(5 / 60, { isWrite: true })], now))
      .toMatchObject({ kept: 1, data: { battements: [b(0, { isWrite: true })] } });
    // An edit still waits for 2 minutes after any beat, a write included.
    expect(addBeats(data([b(0, { isWrite: true })]), [b(1)], now).kept).toBe(0);
  });
  it("a resent batch changes nothing", () => {
    const batch = [b(0), b(1, { isWrite: true }), b(3)];
    const first = addBeats(EMPTY_WORK, batch, now);
    expect(addBeats(first.data, batch, now)).toEqual({ data: first.data, kept: 0 });
  });
  it("sorts beats and preserves its inputs", () => {
    const original = data([b(10)]);
    const batch = [b(6), b(0), b(3)];
    const before = structuredClone({ original, batch });
    expect(addBeats(original, batch, now).data.battements).toEqual([b(0), b(3), b(6), b(10)]);
    expect({ original, batch }).toEqual(before);
  });
  it("retention freezes old days, adds existing totals and is idempotent", () => {
    const old = [b(-16 * 1440), b(-16 * 1440 + 5), b(-15 * 1440), b(-15 * 1440 + 10)];
    const original = data([...old, b(0)]);
    const days = Object.fromEntries(Object.entries(creditTotals(old)).map(([k, v]) => [k, keep(v)]));
    const key = dayKey(new Date(old[0].time));
    original.anciens[key] = { total: 60, langages: { python: 60 }, projets: { "/q": 60 } };
    const before = structuredClone(original);
    const result = prune(original, now);
    expect(result.battements).toEqual([b(0)]);
    expect(result.anciens).toEqual({ ...days, [key]: sumTotals([days[key], original.anciens[key]]) });
    expect(prune(result, now)).toEqual(result);
    expect(original).toEqual(before);
  });
  it("retains the entire cutoff day", () => {
    const cutoff = new Date(now.getTime() - 14 * 86_400_000);
    cutoff.setHours(0, 0, 0, 0);
    const beat = b(0, { time: cutoff.getTime() });
    expect(prune(data([beat]), now).battements).toEqual([beat]);
  });
  it("cap", () => {
    const beats = Array.from({ length: 30_005 }, (_, i) => b(0, { time: T0 - (30_005 - i) * 20_000, file: `src/f${i}.ts` }));
    const result = prune(data(beats), now);
    expect(MAX_BEATS).toBe(30_000);
    expect(result.battements).toEqual(beats.slice(5));
    expect(result.anciens).toEqual(Object.fromEntries(Object.entries(creditTotals(beats.slice(0, 6))).map(([k, v]) => [k, keep(v)])));
    expect(sumTotals(Object.values(result.anciens)).total).toBe(100);
    expect(prune(result, now)).toEqual(result);
  }, 30_000);
  it("100 single adds at the cap keep all their time in anciens", () => {
    const beat = (i: number) => b(0, { time: T0 - (30_100 - i) * 10_000, file: `src/f${i}.ts` });
    let current = data(Array.from({ length: 30_000 }, (_, i) => beat(i)));
    for (let i = 30_000; i < 30_100; i++) {
      const result = addBeats(current, [beat(i)], now);
      expect(result.kept).toBe(1);
      current = result.data;
    }
    expect(current.battements).toHaveLength(30_000);
    expect(sumTotals(Object.values(current.anciens))).toEqual({
      total: 1000, langages: { typescript: 1000 }, projets: { "/p": 1000 }, frameworks: {}, agents: {}, agentsLangages: {},
    });
    expect(sumTotals([...Object.values(current.anciens), ...Object.values(creditTotals(current.battements))]).total).toBe(300_990);
  }, 30_000);
  it("keeps a gap crossing the retention cutoff with its earlier beat", () => {
    const cutoff = new Date(now.getTime() - 14 * 86_400_000);
    cutoff.setHours(0, 0, 0, 0);
    const old = b(0, { time: cutoff.getTime() - 60_000 });
    const kept = b(0, { time: cutoff.getTime(), language: "python", project: "/q" });
    const result = prune(data([old, kept, b(0, { time: cutoff.getTime() + 60_000 })]), now);
    expect(result.battements).toHaveLength(2);
    expect(result.anciens).toEqual({
      [dayKey(new Date(old.time))]: { total: 60, langages: { typescript: 60 }, projets: { "/p": 60 }, frameworks: {}, agents: {}, agentsLangages: {} },
    });
    expect(prune(result, now)).toEqual(result);
  });
  it("an unpadded ancient year cannot block timestamp retention", () => {
    const ancient = b(0, { time: Date.UTC(500, 0, 1) });
    const old = [b(-28 * 1440), b(-28 * 1440 + 5)];
    const result = prune(data([ancient, ...old, b(0)]), now);
    expect(result.battements).toEqual([b(0)]);
    expect(result.anciens).toEqual({
      [dayKey(new Date(old[0].time))]: { total: 300, langages: { typescript: 300 }, projets: { "/p": 300 }, frameworks: {}, agents: {}, agentsLangages: {} },
    });
  });
  it("freezes the agent seconds of pruned beats", () => {
    const now = new Date(2026, 8, 29, 10, 0);
    const old = now.getTime() - 20 * 86_400_000;
    const beat = (time: number, over: Partial<Beat> = {}): Beat => ({ time, project: "/p", file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "codex", acteur: "agent", ...over });
    const human: Beat = { ...beat(old + 300_000), editor: "vscode" };
    delete human.acteur;
    const d = prune({ ...EMPTY_WORK, battements: [beat(old), human] }, now);
    expect(d.battements).toEqual([]);
    expect(Object.values(d.anciens)[0]).toMatchObject({ total: 300, agents: { codex: 300 }, agentsLangages: { typescript: { codex: 300 } } });
  });
  it("sets and removes dependencies without changing input", () => {
    const result = setDependencies(EMPTY_WORK, { project: "/p", actif: true, noms: ["react"] }, now);
    expect(result.dependances["/p"]).toEqual({ noms: ["react"], date: now.toISOString() });
    expect(EMPTY_WORK.dependances).toEqual({});
    for (const dep of [{ project: "/p", actif: false, noms: ["react"] }, { project: "/p", actif: true, noms: [] }]) {
      expect(setDependencies(result, dep, now).dependances).toEqual({});
    }
    expect(result.dependances["/p"].noms).toEqual(["react"]);
  });
});

it("freezes dependency framework time with old beats", () => {
  const d = data([b(-16 * 1440), b(-16 * 1440 + 10)]);
  d.dependances = { "/p": { noms: ["react"], date: now.toISOString() } };
  expect(Object.values(prune(d, now).anciens)[0].frameworks).toEqual({ react: 600 });
});
