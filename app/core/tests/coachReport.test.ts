import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n.js";
import { parseItems } from "../coach/lcuData.js";
import type { MatchPlan, PlannedItem } from "../coach/messages.js";
import type { Curve } from "../coach/curve.js";
import type { GameFacts } from "../coach/postgame.js";
import type { EogStats } from "../coach/lcuData.js";
import { CURVE_POINTS_MAX, REPORT_ROWS, REPORT_ROW_MAX, TIP_ROW_MAX, reportView, reportViewOf, type ReportInput } from "../coach/report.js";
import { FACTS_2001 } from "./coachFixture.js";
import { rawStatics } from "./coachLcuFixture.js";

// A tip whose cause kind is « REFUSE » reads « coach.cause.REFUSE… »: this stand-in makes the real cleaner refuse that one text
// (no real template gives a blank row), so the builder's drop of a refused tip row can be seen.
vi.mock("../untrusted.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../untrusted.js")>();
  return { ...real, cleanShort: (v: unknown, max: number) => (typeof v === "string" && v.includes("coach.cause.REFUSE") ? null : real.cleanShort(v, max)) };
});

afterEach(() => setLanguage("fr"));

const NAMES = parseItems(JSON.stringify(rawStatics().items));
const itemName = (id: number): string | null => (id === 6333 ? "Danse de la mort" : NAMES.get(id)?.name ?? null);
const planned = (id: number): PlannedItem => ({ id, name: itemName(id)!, price: NAMES.get(id)?.price ?? 3000, components: [] });
const PLAN: MatchPlan = { items: [planned(3078), planned(6631), planned(3053)], csPerMin: 7, champion: "Garen" };
const EOG: EogStats = { champion: 86, seconds: 1201, damage: 12000, teamDamage: 40000 };
const input = (over: Partial<ReportInput> = {}): ReportInput => ({ facts: FACTS_2001, plan: PLAN, curve: null, eog: EOG, itemName, ...over });
const rowsOf = (over: Partial<ReportInput> = {}): string[] | undefined => reportView(input(over), { curve: false })?.rows;
const withSeen = (seen: GameFacts["seen"]): GameFacts => ({ ...FACTS_2001, seen: [...seen] });

describe("reportView rows", () => {
  it("with the plan and the end-of-game stats", () => {
    const v = reportView(input(), { curve: false });
    expect(v).toEqual({
      kind: "report", curve: null,
      rows: [
        "À retenir : sbires 4,0/min (objectif 7) · vision 0,4/min",
        "Sbires 4,0/min · plan : 7",
        "Plan : Trinité — · Briseur de foulées — · Gage de Sterak —",
        "Vision 8 · participation 83 % · 30 % des dégâts",
      ],
    });
  });
  it("shows the CS target with the card's one decimal", () => {
    const rows = rowsOf({ plan: { ...PLAN, csPerMin: 7.25 } })!;
    expect(rows[0]).toContain("(objectif 7,3)");
    expect(rows[1]).toBe("Sbires 4,0/min · plan : 7,3");
  });
  it("bought at 14 and off plan at 18", () => {
    const facts = withSeen([
      { id: 3078, price: 3333, minute: 14 }, { id: 6333, price: 3200, minute: 18 },
      { id: 1036, price: 1300, minute: 9 },     // 1300: never completed, never off plan
      { id: 9999, price: 3000, minute: 12 },    // no name: skipped
    ]);
    const rows = rowsOf({ facts, itemName: (id) => (id === 1036 ? "Épée longue" : itemName(id)) })!;
    // « Plan : Trinité 14 min · Briseur de foulées — · Gage de Sterak — » is 63 long: the third item goes, none is clipped.
    expect(rows).toContain("Plan : Trinité 14 min · Briseur de foulées —");
    expect(rows.some((r) => r.includes("Sterak"))).toBe(false);
    expect(rows).toContain("Hors plan : Danse de la mort 18 min");
    expect(rows.filter((r) => r.startsWith("Hors plan"))).toHaveLength(1);   // neither the 1300 item (named) nor the nameless one is in it
  });
  it("lists the off-plan items by minute, the one without a minute first, and drops the last while too long", () => {
    const facts = withSeen([
      { id: 6333, price: 3200, minute: 30 }, { id: 3053, price: 3200, minute: null }, { id: 6631, price: 3300, minute: 20 },
    ]);
    const plan: MatchPlan = { items: [planned(3078)], csPerMin: null, champion: "Garen" };
    const names = (id: number) => (id === 3053 ? "Gage de Sterak" : id === 6631 ? "Briseur de foulées" : id === 6333 ? "Danse de la mort" : null);
    expect(rowsOf({ facts, plan, itemName: names })).toContain("Hors plan : Gage de Sterak · Briseur de foulées 20 min");
    // all three would be 77 long: the last (30 min) is dropped, no name is clipped
  });
  it("leaves an off-plan item whose name is refused out, and cuts a long name to 40 and drops the item that does not fit", () => {
    const facts = withSeen([{ id: 6333, price: 3200, minute: null }]);
    expect(rowsOf({ facts, itemName: () => "\u202E" })!.some((r) => r.startsWith("Hors plan"))).toBe(false);
    expect(rowsOf({ facts, itemName: () => "x".repeat(200) })).toContain(`Hors plan : ${"x".repeat(40)}`);
    const two = withSeen([{ id: 6333, price: 3200, minute: null }, { id: 3053, price: 3200, minute: 18 }]);   // two 40-letter names do not fit: the last goes, none is clipped
    expect(rowsOf({ facts: two, itemName: (id) => (id === 6333 ? "x" : "y").repeat(40) })).toContain(`Hors plan : ${"x".repeat(40)}`);
  });
  it("an item the plan names never counts as off plan, whatever its minute", () => {
    const rows = rowsOf({ facts: withSeen([{ id: 6631, price: 3300, minute: 20 }]) })!;
    expect(rows.some((r) => r.startsWith("Hors plan"))).toBe(false);
  });
  it("leaves a planned item whose name is refused out of the row", () => {
    const plan: MatchPlan = { items: [planned(3078), { ...planned(6631), name: "‮" }, planned(3053)], csPerMin: 7, champion: "Garen" };
    expect(rowsOf({ plan })).toContain("Plan : Trinité — · Gage de Sterak —");
  });
  it("drops the last items rather than clipping a name", () => {
    const long = "x".repeat(40);
    const plan: MatchPlan = { items: [{ ...planned(3078), name: long }, planned(6631)], csPerMin: 7, champion: "Garen" };
    expect(rowsOf({ plan })).toContain(`Plan : ${long} —`);   // the second would make it 7 + 42 + 3 + 20 = 72
  });
  it("without a plan", () => {
    const rows = rowsOf({ plan: null, eog: null })!;
    expect(rows).toEqual(["À retenir : vision 0,4/min", "Sbires 4,0/min", "Vision 8 · participation 83 %"]);
  });
  it("a plan made for Darius gives the same rows (never compared to another champion's plan)", () => {
    const rows = rowsOf({ plan: { ...PLAN, champion: "Darius" }, eog: null });
    expect(rows).toEqual(rowsOf({ plan: null, eog: null }));
    expect(rows!.some((r) => r.includes("Trinité") || r.includes("plan"))).toBe(false);
  });
  it("shows the damage share only with the end-of-game stats and a team total", () => {
    expect(rowsOf({ eog: null })!.at(-1)).toBe("Vision 8 · participation 83 %");
    expect(rowsOf({ eog: { ...EOG, teamDamage: 0 } })!.at(-1)).toBe("Vision 8 · participation 83 %");
  });
  it("shows no participation when the team had no kill", () => {
    expect(rowsOf({ facts: { ...FACTS_2001, teamKills: 0 }, eog: null })!.at(-1)).toBe("Vision 8");
  });
  it("shows the lesson row only when there is a point", () => {
    const facts = { ...FACTS_2001, vision: 20 };
    const rows = rowsOf({ facts, plan: null, eog: null })!;
    expect(rows[0]).toBe("Sbires 4,0/min");
  });
  it("en", () => {
    setLanguage("en");
    const rows = rowsOf()!;
    expect(rows[1]).toBe("CS 4.0/min · plan: 7");
    expect(rows[0]).toBe("To work on: CS 4.0/min (target 7) · vision 0.4/min");
    expect(rows.at(-1)).toBe("Vision 8 · kill participation 83% · 30% of damage");
  });
  it("keeps at most REPORT_ROWS rows, each within REPORT_ROW_MAX", () => {
    const facts = { ...withSeen([{ id: 6333, price: 3200, minute: 18 }]), deathsEarly: 3, vision: 20 };
    const rows = rowsOf({ facts })!;
    expect(rows.length).toBeLessThanOrEqual(REPORT_ROWS);
    for (const r of rows) expect([...r].length).toBeLessThanOrEqual(REPORT_ROW_MAX);
    expect(rows[0]).toBe("À retenir : morts tôt · sbires");   // the long forms would make 64: the short labels keep both points (R21)
  });
  it("fr, early deaths and CS: the short labels keep both points", () => {
    expect(rowsOf({ facts: { ...FACTS_2001, deathsEarly: 3, vision: 20 } })![0]).toBe("À retenir : morts tôt · sbires");
  });
  it("three points to work on, in fr and en", () => {
    const facts = { ...FACTS_2001, deathsEarly: 3, kills: 1, assists: 1, teamKills: 20 };   // deaths, vision and kill participation; no plan, no CS point
    expect(rowsOf({ facts, plan: null })![0]).toBe("À retenir : morts tôt · vision · participation");
    expect(rowsOf({ facts })![0]).toBe("À retenir : morts tôt · sbires · vision");   // deaths, CS and vision: the fourth point is cut by LESSONS_MAX
    setLanguage("en");
    expect(rowsOf({ facts, plan: null })![0]).toBe("To work on: early deaths · vision · kill participation");
    expect(rowsOf({ facts })![0]).toBe("To work on: early deaths · CS · vision");
  });
  it("a pair whose long forms fit keeps them", () => {
    const facts = { ...FACTS_2001, kills: 1, assists: 1, teamKills: 20 };   // vision and kill participation
    expect(rowsOf({ facts, plan: null })![0]).toBe("À retenir : vision 0,4/min · participation 10 %");
    setLanguage("en");
    expect(rowsOf({ facts, plan: null })![0]).toBe("To work on: vision 0.4/min · kill participation 10%");
  });
  it("one point keeps its long form", () => {
    expect(rowsOf({ plan: null })![0]).toBe("À retenir : vision 0,4/min");
  });
});

describe("reportView curve", () => {
  const curve = (over: Partial<Curve> = {}): Curve => ({
    points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 41 }, { minute: 20, pct: 40 }],
    tips: [{ minute: 19, from: 58, to: 41, causes: [{ kind: "baron", ours: false }] }], result: "Win", joinedAt: 18, ...over,
  });
  it("carries the points and the tips with their cause", () => {
    const v = reportView(input({ curve: curve() }), { curve: true })!;
    expect(v.curve!.points).toEqual(curve().points);
    expect(v.curve!.tips).toEqual([{ minute: 19, row: "19 min · 58 → 41 % · Baron adverse" }]);
  });
  it("a tip without a cause has the bare row", () => {
    const v = reportView(input({ curve: curve({ tips: [{ minute: 19, from: 58, to: 41, causes: [] }] }) }), { curve: true })!;
    expect(v.curve!.tips).toEqual([{ minute: 19, row: "19 min · 58 → 41 %" }]);
  });
  it("a tip row the cleaner refuses is dropped, the other tips stay", () => {
    const tips = [
      { minute: 18, from: 50, to: 58, causes: [{ kind: "REFUSE" as never, ours: true }] },
      { minute: 19, from: 58, to: 41, causes: [] },
    ];
    const v = reportView(input({ curve: curve({ tips }) }), { curve: true })!;
    expect(v.curve!.tips).toEqual([{ minute: 19, row: "19 min · 58 → 41 %" }]);
  });
  it("a tip row that is too long is cut to TIP_ROW_MAX", () => {
    const v = reportView(input({ curve: curve({ tips: [{ minute: 19, from: 1e30, to: 41, causes: [] }] }) }), { curve: true })!;
    expect([...v.curve!.tips[0].row]).toHaveLength(TIP_ROW_MAX);
  });
  it("no curve when the level is off", () => {
    expect(reportView(input({ curve: curve() }), { curve: false })!.curve).toBeNull();
  });
  it("no curve with one point or none", () => {
    expect(reportView(input({ curve: curve({ points: [{ minute: 18, pct: 58 }], tips: [] }) }), { curve: true })!.curve).toBeNull();
    expect(reportView(input({ curve: null }), { curve: true })!.curve).toBeNull();
  });
  it("no curve without a tipping point (R26): none in the game, none left after the cut, none whose row survives", () => {
    const flat = reportView(input({ curve: curve({ points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 58 }], tips: [] }) }), { curve: true })!;
    expect(flat.curve).toBeNull();
    expect(flat.rows).toEqual(reportView(input({ curve: null }), { curve: true })!.rows);   // the rows are the same
    const points = Array.from({ length: 300 }, (_, i) => ({ minute: i, pct: 50 }));
    const cut = reportView(input({ curve: curve({ points: points.slice(0, 241), tips: [{ minute: 0, from: 50, to: 40, causes: [] }] }) }), { curve: true })!;
    expect(cut.curve).toBeNull();
    const refused = reportView(input({ curve: curve({ tips: [{ minute: 19, from: 58, to: 41, causes: [{ kind: "REFUSE" as never, ours: true }] }] }) }), { curve: true })!;
    expect(refused.curve).toBeNull();
  });
  it("keeps the last CURVE_POINTS_MAX points and the tips that still have a point", () => {
    const points = Array.from({ length: 300 }, (_, i) => ({ minute: i, pct: 50 }));
    const tips = [{ minute: 0, from: 50, to: 40, causes: [] }, { minute: 200, from: 50, to: 40, causes: [] }];
    const w = reportView(input({ curve: curve({ points: points.slice(0, 241), tips }) }), { curve: true })!;
    expect(w.curve!.points).toHaveLength(CURVE_POINTS_MAX);
    expect(w.curve!.points[0].minute).toBe(1);
    expect(w.curve!.tips.map((x) => x.minute)).toEqual([200]);
    expect(reportViewOf(w)).not.toBeNull();
  });
  it("a tip row stays within TIP_ROW_MAX", () => {
    const v = reportView(input({ curve: curve() }), { curve: true })!;
    for (const tip of v.curve!.tips) expect([...tip.row].length).toBeLessThanOrEqual(TIP_ROW_MAX);
  });
  it("the report exists without a curve, and the CS row is always there", () => {
    const facts = { ...FACTS_2001, vision: 30, teamKills: 0 };
    expect(reportView(input({ facts, plan: null, eog: null }), { curve: true })).not.toBeNull();
    expect(reportView(input({ facts, plan: null, eog: null, itemName: () => null }), { curve: false })).not.toBeNull();   // the CS row is always there
  });
});

describe("reportViewOf", () => {
  const good = () => ({
    kind: "report",
    curve: { points: [{ minute: 18, pct: 50 }, { minute: 19, pct: 58 }], tips: [{ minute: 19, row: "19 min · 50 → 58 %" }] },
    rows: ["Sbires 4,0/min"],
  });
  it("accepts what reportView builds", () => {
    const v = reportView(input({ curve: { points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 41 }], tips: [{ minute: 19, from: 58, to: 41, causes: [] }], result: "Win", joinedAt: 18 } }), { curve: true });
    expect(reportViewOf(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(reportViewOf(good())).toEqual(good());
  });
  it("accepts a null curve", () => {
    expect(reportViewOf({ ...good(), curve: null })).toEqual({ ...good(), curve: null });
  });
  it("cuts a long row to REPORT_ROW_MAX and strips the right-to-left override", () => {
    const v = reportViewOf({ ...good(), rows: ["x".repeat(200), "a‮b"] })!;
    expect([...v.rows[0]]).toHaveLength(REPORT_ROW_MAX);
    expect(v.rows[1]).toBe("ab");
  });
  it("cuts a long tip row to TIP_ROW_MAX", () => {
    const g = good(); g.curve.tips[0].row = "y".repeat(100);
    expect([...reportViewOf(g)!.curve!.tips[0].row]).toHaveLength(TIP_ROW_MAX);
  });
  it.each<[string, (g: any) => unknown]>([
    ["not an object", () => "report"],
    ["null", () => null],
    ["an array", () => []],
    ["kind card", (g) => ({ ...g, kind: "card" })],
    ["no rows", (g) => ({ ...g, rows: [] })],
    ["six rows", (g) => ({ ...g, rows: ["a", "b", "c", "d", "e", "f"] })],
    ["rows not an array", (g) => ({ ...g, rows: "a" })],
    ["a number as row", (g) => ({ ...g, rows: [1] })],
    ["a refused row", (g) => ({ ...g, rows: ["a", "‮"] })],
    ["a point at 241", (g) => { g.curve.points[1].minute = 241; return g; }],
    ["a negative minute", (g) => { g.curve.points[0].minute = -1; return g; }],
    ["a fractional minute", (g) => { g.curve.points[0].minute = 1.5; return g; }],
    ["pct 101", (g) => { g.curve.points[1].pct = 101; return g; }],
    ["pct -1", (g) => { g.curve.points[1].pct = -1; return g; }],
    ["a fractional pct", (g) => { g.curve.points[1].pct = 50.5; return g; }],
    ["a string pct", (g) => { g.curve.points[1].pct = "50"; return g; }],
    ["one point", (g) => { g.curve.points = [g.curve.points[0]]; g.curve.tips = []; return g; }],
    ["minutes 19 then 18", (g) => { g.curve.points = [{ minute: 19, pct: 50 }, { minute: 18, pct: 50 }]; g.curve.tips = []; return g; }],
    ["the same minute twice", (g) => { g.curve.points = [{ minute: 19, pct: 50 }, { minute: 19, pct: 50 }]; g.curve.tips = []; return g; }],
    ["too many points", (g) => { g.curve.points = Array.from({ length: CURVE_POINTS_MAX + 1 }, (_, i) => ({ minute: i, pct: 50 })); g.curve.tips = []; return g; }],
    ["a tip at a minute without a point", (g) => { g.curve.tips[0].minute = 30; return g; }],
    ["four tips", (g) => { g.curve.tips = Array.from({ length: 4 }, () => ({ minute: 19, row: "a" })); return g; }],
    ["tips not an array", (g) => { g.curve.tips = "a"; return g; }],
    ["a refused tip row", (g) => { g.curve.tips[0].row = " "; return g; }],
    ["curve undefined", (g) => { delete g.curve; return g; }],
    ["curve a string", (g) => ({ ...g, curve: "x" })],
  ])("refuses %s", (_name, make) => {
    expect(reportViewOf(make(good()))).toBeNull();
  });
  it("an extra key does not survive", () => {
    const g: any = good();
    g.onclick = "x"; g.curve.onclick = "x"; g.curve.points[0].onclick = "x"; g.curve.tips[0].onclick = "x";
    const v = reportViewOf(g)!;
    expect(Object.keys(v).sort()).toEqual(["curve", "kind", "rows"]);
    expect(Object.keys(v.curve!).sort()).toEqual(["points", "tips"]);
    expect(Object.keys(v.curve!.points[0]).sort()).toEqual(["minute", "pct"]);
    expect(Object.keys(v.curve!.tips[0]).sort()).toEqual(["minute", "row"]);
  });
});

describe("what a row may say", () => {
  const ORDER = /\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i;
  const everything = (): string[] => {
    const facts = { ...withSeen([{ id: 3078, price: 3333, minute: 14 }, { id: 6333, price: 3200, minute: 18 }]), deathsEarly: 4, kills: 1, assists: 1, teamKills: 20, vision: 2 };
    const curve: Curve = { points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 41 }], tips: [{ minute: 19, from: 58, to: 41, causes: [{ kind: "baron", ours: false }] }], result: "Lose", joinedAt: 18 };
    const v = reportView(input({ facts, curve }), { curve: true })!;
    return [...v.rows, ...v.curve!.tips.map((x) => x.row), ...rowsOf()!];
  };
  it("no row is an order, in both languages", () => {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      for (const row of everything()) expect(row, `${lang} ${row}`).not.toMatch(ORDER);
    }
  });
  it("no row names Joueur or #", () => {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      for (const row of everything()) { expect(row).not.toContain("Joueur"); expect(row).not.toContain("#"); }
    }
  });
});
