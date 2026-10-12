import { describe, expect, it } from "vitest";
import type { Beat } from "../beats.js";
import { GAP_MS, creditTotals, dayRange, keep, sumTotals, timeSummary, languageFolders, testFolders, projectLanguages } from "../workTime.js";

const T0 = new Date(2026, 8, 29, 10, 0).getTime();
const DAY = "2026-09-29";
const b = (minute: number, over: Partial<Beat> = {}): Beat => ({
  time: T0 + minute * 60_000, project: "/p", file: "src/a.ts", language: "typescript",
  branch: null, isWrite: false, editor: "vscode", ...over,
});
const totals = (total: number) => ({ total, langages: { typescript: total }, projets: { "/p": total }, frameworks: {}, agents: {}, agentsLangages: {} });

describe("creditTotals", () => {
  it("credits consecutive gaps across all dimensions", () => {
    expect(GAP_MS).toBe(15 * 60_000);
    expect(creditTotals([b(0), b(5), b(10)])[DAY]).toEqual({ ...totals(600),
      dossiers: { "/p": { src: 600 } }, tranches: { nuit: 0, matin: 600, apresmidi: 0, soir: 0 } });
  });
  it("does not count a 20 minute gap", () => {
    expect(creditTotals([b(0), b(5), b(25)])[DAY].total).toBe(300);
  });
  it("treats exactly 15 minutes as a pause and rounds shorter gaps", () => {
    expect(creditTotals([b(0), b(15)])["2026-09-29"]).toBeUndefined();
    expect(creditTotals([b(0), b(14.99)])[DAY].total).toBe(899);
  });
  it("creates no empty days", () => {
    for (const beats of [[], [b(0)], [b(0), b(0)], [b(0), b(0, { time: T0 + 100 })]]) expect(creditTotals(beats)).toEqual({});
  });
  it("credits the earlier language and root folder", () => {
    const day = creditTotals([b(0, { language: "python", file: "x.py" }), b(10)])[DAY];
    expect(day.langages).toEqual({ python: 600 });
    expect(day.dossiers).toEqual({ "/p": { ".": 600 } });
  });
  it("credits interleaved projects", () => {
    expect(creditTotals([b(0), b(3, { project: "/q" }), b(6)])[DAY].projets).toEqual({ "/p": 180, "/q": 180 });
  });
  it("sorts without mutating input", () => {
    const beats = [b(10), b(0), b(5)];
    const before = structuredClone(beats);
    expect(creditTotals(beats)).toEqual(creditTotals([b(0), b(5), b(10)]));
    expect(beats).toEqual(before);
  });
  it("credits midnight crossings to the earlier local day", () => {
    const time = new Date(2026, 8, 29, 23, 55).getTime();
    const days = creditTotals([b(0, { time }), b(0, { time: time + 600_000 })]);
    expect(days[DAY].total).toBe(600);
    expect(days["2026-09-30"]).toBeUndefined();
  });
  it.each([[4, 59, "nuit"], [5, 0, "matin"], [12, 0, "apresmidi"], [18, 0, "soir"]] as const)(
    "assigns %i:%i to %s", (hour, minute, slot) => {
      const time = new Date(2026, 8, 29, hour, minute).getTime();
      expect(creditTotals([b(0, { time }), b(0, { time: time + 600_000 })])[DAY].tranches[slot]).toBe(600);
    });
  it("handles inherited names and a __proto__ folder as own entries", () => {
    const day = creditTotals([b(0, { language: "constructor", file: "__proto__/a.ts" }), b(10)])[DAY];
    expect(day.langages.constructor).toBe(600);
    expect(Object.hasOwn(day.dossiers["/p"], "__proto__")).toBe(true);
    expect(day.dossiers["/p"]["__proto__"]).toBe(600);
    expect(Object.getPrototypeOf(day.dossiers["/p"])).toBe(Object.prototype);
  });
});

describe("agent time", () => {
  const a = (minute: number, over: Partial<Beat> = {}): Beat => b(minute, { acteur: "agent", editor: "claude-code", isWrite: true, ...over });
  it("credits an interval opened by an agent beat to the total and to that agent", () => {
    const day = creditTotals([a(0), a(5), b(10)])[DAY];
    expect(day.total).toBe(600);
    expect(day.agents).toEqual({ "claude-code": 600 });
    expect(day.agentsLangages).toEqual({ typescript: { "claude-code": 600 } });
  });
  it("gives an interval opened by a human beat to nobody else", () => {
    const day = creditTotals([b(0), a(5), b(10)])[DAY];
    expect(day.total).toBe(600);
    expect(day.agents).toEqual({ "claude-code": 300 });
  });
  it("never counts the same wall time twice when the human and two agents beat together", () => {
    const day = creditTotals([b(0), a(0), a(0, { editor: "codex", time: T0 + 1 }), b(5), a(5), a(10, { editor: "codex" })])[DAY];
    expect(day.total).toBe(600);
    expect(day.langages).toEqual({ typescript: 600 });
    expect(day.agents).toEqual({ codex: 300, "claude-code": 300 });
  });
  it("keeps a language named constructor as an own key", () => {
    const day = creditTotals([a(0, { language: "constructor" }), a(5)])[DAY];
    expect(Object.hasOwn(day.agentsLangages, "constructor")).toBe(true);
    expect(day.agentsLangages.constructor).toEqual({ "claude-code": 300 });
  });
  it("keeps (deep copy) and sums agent seconds", () => {
    const day = creditTotals([a(0), a(5)])[DAY];
    const kept = keep(day);
    expect(kept.agents).toEqual({ "claude-code": 300 });
    kept.agentsLangages!.typescript["claude-code"] = 1;
    expect(day.agentsLangages.typescript["claude-code"]).toBe(300);
    const sum = sumTotals([keep(day), keep(day), { total: 5, langages: {}, projets: {} }]);
    expect(sum.agents).toEqual({ "claude-code": 600 });
    expect(sum.agentsLangages).toEqual({ typescript: { "claude-code": 600 } });
  });
});

describe("retained totals", () => {
  it("keeps only totals with independent maps", () => {
    const day = creditTotals([b(0), b(10)])[DAY];
    const kept = keep(day);
    expect(kept).toEqual(totals(600));
    kept.langages.typescript = 1;
    kept.projets["/p"] = 1;
    expect(day.langages.typescript).toBe(600);
    expect(day.projets["/p"]).toBe(600);
  });
  it("sums totals without changing inputs", () => {
    const days = [totals(600), { total: 300, langages: { python: 300 }, projets: { "/q": 300 } }, totals(60)];
    const before = structuredClone(days);
    expect(sumTotals(days)).toEqual({ total: 960, langages: { typescript: 660, python: 300 }, projets: { "/p": 660, "/q": 300 }, frameworks: {}, agents: {}, agentsLangages: {} });
    expect(days).toEqual(before);
    expect(sumTotals([])).toEqual({ total: 0, langages: {}, projets: {}, frameworks: {}, agents: {}, agentsLangages: {} });
  });
  it("includes both dayRange endpoints", () => {
    const days = { "2026-09-27": totals(1), "2026-09-28": totals(2), [DAY]: totals(4), "2026-09-30": totals(8) };
    expect(dayRange("2026-09-28", DAY, days)).toEqual(totals(6));
    expect(dayRange(DAY, DAY, days)).toEqual(totals(4));
    expect(dayRange("2026-10-01", "2026-10-02", days)).toEqual({ total: 0, langages: {}, projets: {}, frameworks: {}, agents: {}, agentsLangages: {} });
  });
});

describe("timeSummary", () => {
  it("reports agent seconds per language and per tool, old days included", () => {
    const s = timeSummary({ "2026-09-01": { total: 100, langages: { python: 100 }, projets: {}, agents: { codex: 40 }, agentsLangages: { python: { codex: 40 } } } },
      [b(0, { acteur: "agent", editor: "claude-code" }), b(5)], new Date(T0 + 3_600_000));
    expect(s.agents).toEqual({ codex: 40, "claude-code": 300 });
    expect(s.langages.typescript).toEqual({ total: 300, semaine: 300, agents: { "claude-code": 300 } });
    expect(s.langages.python).toEqual({ total: 100, semaine: 0, agents: { codex: 40 } });
  });
  it("combines old and raw time", () => {
    expect(timeSummary({ "2026-09-01": totals(3600) }, [b(0), b(10)], new Date(T0 + 3_600_000))).toEqual({
      total: 4200, semaine: 600, frameworks: {}, agents: {}, langages: { typescript: { total: 4200, semaine: 600, agents: {} } } });
  });
  it("counts a pair eight days ago only in total", () => {
    expect(timeSummary({}, [b(-8 * 1440), b(-8 * 1440 + 10)], new Date(T0))).toEqual({
      total: 600, semaine: 0, frameworks: {}, agents: {}, langages: { typescript: { total: 600, semaine: 0, agents: {} } } });
  });
  it("uses seven local calendar days across DST and excludes future days from semaine", () => {
    const now = new Date(2026, 2, 31, 0, 30);
    const old = { "2026-03-24": totals(1), "2026-03-25": totals(2), "2026-03-31": totals(4), "2026-04-01": totals(8) };
    expect(timeSummary(old, [], now)).toEqual({ total: 15, semaine: 6, frameworks: {}, agents: {}, langages: { typescript: { total: 15, semaine: 6, agents: {} } } });
    expect(now).toEqual(new Date(2026, 2, 31, 0, 30));
  });
  it("adds retained and raw credits on the same day and preserves inputs", () => {
    const old = { [DAY]: totals(60) };
    const beats = [b(0, { language: "python" }), b(10)];
    const before = structuredClone({ old, beats });
    expect(timeSummary(old, beats, new Date(T0))).toEqual({ total: 660, semaine: 660,
      frameworks: {}, agents: {}, langages: { typescript: { total: 60, semaine: 60, agents: {} }, python: { total: 600, semaine: 600, agents: {} } } });
    expect({ old, beats }).toEqual(before);
    expect(timeSummary({}, [], new Date(T0))).toEqual({ total: 0, semaine: 0, frameworks: {}, agents: {}, langages: {} });
  });
});

describe("framework and family activity", () => {
  const deps = { "/p": { noms: ["react", "vitest"] } };
  it("credits only frameworks supporting the earlier project language", () => {
    expect(creditTotals([b(0), b(10)])[DAY].frameworks).toEqual({});
    expect(creditTotals([b(0), b(10)], deps)[DAY].frameworks).toEqual({ react: 600, vitest: 600 });
    expect(creditTotals([b(0, { language: "python" }), b(10)], deps)[DAY].frameworks).toEqual({});
    expect(creditTotals([b(0, { project: "/q" }), b(10)], deps)[DAY].frameworks).toEqual({});
  });
  it("summarizes retained and current framework time", () => {
    const old = { "2026-09-01": { ...totals(100), frameworks: { react: 100 } } };
    expect(timeSummary(old, [b(0), b(10)], new Date(T0), deps).frameworks.react).toEqual({ total: 700, semaine: 600 });
  });
  it("groups family folder credits and excludes other languages", () => {
    const beats = [b(0, { file: "src/core/a.ts" }), b(10, { file: "src/core/b.ts" }),
      b(20, { file: "src/ui/a.ts" }), b(25, { file: "scripts/a.py", language: "python" }), b(30)];
    expect(languageFolders(beats, "/p", "typescript")).toEqual([{ dir: "src/core", s: 1200 }, { dir: "src/ui", s: 300 }]);
  });
  it("ranks test folders by matching beats", () => {
    const beats = [b(0, { file: "app/core/tests/a.test.ts" }), b(5, { file: "app/core/tests/b.test.ts" }), b(10, { file: "app/core/a.ts" })];
    expect(testFolders(beats, "/p", "typescript")).toEqual(["app/core/tests"]);
  });
  it("groups React editor ids and filters projects and time", () => {
    const beats = [b(-10), b(0, { language: "typescriptreact" }), b(10, { language: "python" }), b(15, { project: "/q" }), b(20)];
    expect(projectLanguages(beats, "/p", T0)).toEqual([{ family: "typescript", s: 600 }, { family: "python", s: 300 }]);
  });
});
