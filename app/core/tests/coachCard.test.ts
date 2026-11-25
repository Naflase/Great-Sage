import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { parseChampions, parseChampSelect, parseItems, parsePerks, parseStyles } from "../coach/lcuData.js";
import { planOf, type ClientLists, type PreGamePlan } from "../coach/matchPlan.js";
import { CARD_ROWS, CARD_ROW_MAX, PROFILE_ROW_MAX, TEAM_ROWS, cardViewOf, loadingCard, planCard, planRows } from "../coach/card.js";
import { rawChampSelect, rawStatics } from "./coachLcuFixture.js";
import { testBuilds } from "./coachBuildFixture.js";

const statics = rawStatics();
const lists = (): ClientLists => ({
  champions: parseChampions(JSON.stringify(statics.champions)), items: parseItems(JSON.stringify(statics.items)),
  perks: parsePerks(JSON.stringify(statics.perks)), styles: parseStyles(JSON.stringify(statics.styles)),
});
const fixture = (): PreGamePlan => planOf(parseChampSelect(JSON.stringify(rawChampSelect()))!, lists(), testBuilds())!;
const all = { plan: true, runes: true, offer: "open" as const };

afterEach(() => setLanguage("fr"));

describe("planRows", () => {
  it("builds the six rows of the fixture plan in French, in order", () => {
    setLanguage("fr");
    expect(planRows(fixture(), all)).toEqual([
      "Face à Darius : 46 % sur 52 parties",
      "Départ : Lame de Doran ou Bouclier de Doran",
      "Fort avant 25 min · faible après 35 min",
      "Objectif : 7 sbires/min",
      "Runes : Conquérant · Poigne de l'immortel",
      "« oui » importe Conquérant",
    ]);
  });
  it("speaks English when the language is English", () => {
    setLanguage("en");
    expect(planRows(fixture(), all)[0]).toBe("Against Darius: 46% over 52 games");
  });
  it("plan off: only the two rune rows", () => {
    expect(planRows(fixture(), { ...all, plan: false })).toEqual(["Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]);
  });
  it("runes off: no rune row", () => {
    const rows = planRows(fixture(), { ...all, runes: false });
    expect(rows).toHaveLength(4);
    expect(rows.some((r) => r.startsWith("Runes") || r.includes("oui"))).toBe(false);
  });
  it("one rune choice: no rune row and no offer", () => {
    const p = fixture(); p.runes = p.runes.slice(0, 1);
    const rows = planRows(p, all);
    expect(rows).toHaveLength(4);
    expect(rows.some((r) => r.startsWith("Runes") || r.includes("oui"))).toBe(false);
  });
  it("opponent not sure: probable", () => {
    const p = fixture(); p.opponent = { champion: "Sett", name: "Sett", sure: false }; p.matchup = null;
    expect(planRows(p, all)[0]).toBe("Face à Sett (probable)");
    p.matchup = { rate: 55, games: 40 };
    expect(planRows(p, all)[0]).toBe("Face à Sett (probable) : 55 % sur 40 parties");
  });
  it("no opponent: no opponent row", () => {
    const p = fixture(); p.opponent = null; p.matchup = null;
    expect(planRows(p, all)[0]).toBe("Départ : Lame de Doran ou Bouclier de Doran");
  });
  it("the opponent's champion key is used when the client gave no name", () => {
    const p = fixture(); p.opponent = { champion: "Darius", name: null, sure: true }; p.matchup = null;
    expect(planRows(p, all)[0]).toBe("Face à Darius");
  });
  it("one curve side only", () => {
    const p = fixture(); p.weak = null;
    expect(planRows(p, all)[2]).toBe("Fort avant 25 min");
    const q = fixture(); q.strong = null;
    expect(planRows(q, all)[2]).toBe("Faible après 35 min");
  });
  it("one start choice: no starts row; three choices read as a list", () => {
    const p = fixture(); p.starts = ["Lame de Doran"];
    expect(planRows(p, all).some((r) => r.startsWith("Départ"))).toBe(false);
    p.starts = ["Lame", "Bouclier", "Anneau"];
    expect(planRows(p, all)[1]).toBe("Départ : Lame, Bouclier ou Anneau");
  });
  it("a choice row that would pass 60 characters drops its last choice, a name is never clipped", () => {
    const p = fixture();
    p.starts = ["Épée de combat sombre", "Bouclier gardien ancien", "Anneau d'ébène"];
    const row = planRows(p, all)[1];
    expect(row).toBe("Départ : Épée de combat sombre ou Bouclier gardien ancien");
    expect(Array.from(row).length).toBeLessThanOrEqual(CARD_ROW_MAX);
    p.starts = ["Épée de combat sombre et d'ébène", "Bouclier du gardien ancien de la tour"];
    expect(planRows(p, all).some((r) => r.startsWith("Départ"))).toBe(false);
  });
  it("a rune row that would pass 60 characters drops its last keystone", () => {
    const p = fixture();
    const pick = (keystone: string) => ({ ...p.runes[0], keystone });
    p.runes = [pick("Conquérant ancien"), pick("Poigne de l'immortel"), pick("Aftershock")];
    const row = planRows(p, all).find((r) => r.startsWith("Runes"))!;
    expect(row).toBe("Runes : Conquérant ancien · Poigne de l'immortel");
    expect(Array.from(row).length).toBeLessThanOrEqual(CARD_ROW_MAX);
  });
  it("no CS target: no CS row; decimals at most one", () => {
    const p = fixture(); p.csPerMin = null;
    expect(planRows(p, all).some((r) => r.startsWith("Objectif"))).toBe(false);
    p.csPerMin = 7.25;
    expect(planRows(p, all)).toContain("Objectif : 7,3 sbires/min");
    setLanguage("en");
    p.csPerMin = 7.04;
    expect(planRows(p, all)).toContain("Target: 7 CS/min");
  });
  it("the offer rows: imported, noSlot, failed", () => {
    expect(planRows(fixture(), { ...all, offer: "imported" }).at(-1)).toBe("Runes importées : Conquérant");
    expect(planRows(fixture(), { ...all, offer: "noSlot" }).at(-1)).toBe("Aucune page de runes libre : le Sage n'en supprime aucune");
    expect(planRows(fixture(), { ...all, offer: "failed" }).at(-1)).toBe("Import des runes impossible");
  });
  it("no offer: the runes row only", () => {
    const rows = planRows(fixture(), { ...all, offer: null });
    expect(rows).toHaveLength(5);
    expect(rows.at(-1)).toBe("Runes : Conquérant · Poigne de l'immortel");
  });
  it("never more than six rows, each within 60 characters", () => {
    const rows = planRows(fixture(), all);
    expect(rows.length).toBeLessThanOrEqual(CARD_ROWS);
    for (const r of rows) expect(Array.from(r).length).toBeLessThanOrEqual(CARD_ROW_MAX);
    const p = fixture(); p.opponent = { champion: "X", name: "N".repeat(200), sure: true };
    expect(Array.from(planRows(p, all)[0]).length).toBe(CARD_ROW_MAX);
  });
  it("no row names Garen or TOP", () => {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      for (const r of planRows(fixture(), all)) { expect(r).not.toMatch(/Garen/); expect(r).not.toMatch(/\bTOP\b/); }
    }
  });
});

describe("planCard", () => {
  it("is null when no row, a plan card otherwise", () => {
    expect(planCard(null, all)).toBeNull();
    const p = fixture(); p.opponent = null; p.matchup = null; p.starts = []; p.strong = null; p.weak = null; p.csPerMin = null; p.runes = [];
    expect(planCard(p, all)).toBeNull();
    expect(planCard(fixture(), { plan: true, runes: false, offer: null })!.kind).toBe("plan");
    expect(planCard(fixture(), all)).toEqual({ kind: "plan", rows: planRows(fixture(), all), offer: 5 });
  });

  it("carries the index of the offer row, and of the import's outcome in its place (B-M6)", () => {
    expect(planCard(fixture(), all)!).toMatchObject({ offer: 5 });
    for (const offer of ["imported", "noSlot", "failed"] as const) {
      const v = planCard(fixture(), { ...all, offer })!;
      expect(v.kind === "plan" && v.offer).toBe(5);
    }
    expect(planCard(fixture(), { ...all, plan: false })).toEqual({ kind: "plan", rows: planRows(fixture(), { ...all, plan: false }), offer: 1 });
    expect(planCard(fixture(), { ...all, offer: null })).toMatchObject({ offer: null });
    expect(planCard(fixture(), { ...all, runes: false })).toMatchObject({ offer: null });
  });

  it("a plan whose only row is the « Face à » line, with nothing from the table, gives no card (B-M11)", () => {
    const bare = (): PreGamePlan => ({ ...fixture(), matchup: null, starts: [], strong: null, weak: null, csPerMin: null, runes: [] });
    expect(planRows(bare(), all)).toEqual(["Face à Darius"]);
    expect(planCard(bare(), all)).toBeNull();
    expect(planCard({ ...bare(), opponent: { ...bare().opponent!, sure: false } }, all)).toBeNull();
    // one row from the table is enough, whichever
    expect(planCard({ ...bare(), matchup: { rate: 46, games: 52 } }, all)).not.toBeNull();
    expect(planCard({ ...bare(), csPerMin: 7 }, all)).not.toBeNull();
    expect(planCard({ ...bare(), strong: "early" }, all)).not.toBeNull();
    expect(planCard({ ...bare(), starts: fixture().starts }, all)).not.toBeNull();
    expect(planCard({ ...bare(), runes: fixture().runes }, all)).not.toBeNull();
    // the table's rows switched off: the « Face à » line alone again
    expect(planCard({ ...bare(), runes: fixture().runes }, { ...all, runes: false })).toBeNull();
  });
});

describe("the reminder row (plan 24)", () => {
  const SIX = [
    "Face à Darius : 46 % sur 52 parties",
    "Départ : Lame de Doran ou Bouclier de Doran",
    "Objectif : 7 sbires/min",
    "À retenir : sbires · vision",
    "Runes : Conquérant · Poigne de l'immortel",
    "« oui » importe Conquérant",
  ];

  it("sits after the CS target and before the runes; the strong / weak row goes first so the offer row stays", () => {
    expect(planRows(fixture(), { ...all, lessons: ["cs", "vision"] })).toEqual(SIX);
    expect(planCard(fixture(), { ...all, lessons: ["cs", "vision"] })).toEqual({ kind: "plan", rows: SIX, offer: 5 });
  });

  it("a plan without a strong / weak row keeps every row", () => {
    const p = fixture(); p.strong = null; p.weak = null;
    expect(planRows(p, { ...all, lessons: ["cs", "vision"] })).toEqual(SIX);
    const q = fixture(); q.strong = null; q.weak = null; q.matchup = null; q.opponent = null;
    expect(planCard(q, { ...all, lessons: ["vision"] })).toEqual({
      kind: "plan", offer: 4,
      rows: ["Départ : Lame de Doran ou Bouclier de Doran", "Objectif : 7 sbires/min", "À retenir : vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"],
    });
  });

  it("the strong / weak row stays while the rows fit", () => {
    const p = fixture(); p.opponent = null; p.matchup = null;
    expect(planRows(p, { ...all, lessons: ["cs"] })).toEqual([
      "Départ : Lame de Doran ou Bouclier de Doran", "Fort avant 25 min · faible après 35 min", "Objectif : 7 sbires/min",
      "À retenir : sbires", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant",
    ]);
  });

  it("four kinds in French; two in English", () => {
    expect(planRows(fixture(), { ...all, lessons: ["deaths", "cs", "vision", "kp"] })[3]).toBe("À retenir : morts tôt · sbires · vision · participation");
    setLanguage("en");
    expect(planRows(fixture(), { ...all, lessons: ["cs", "vision"] })[3]).toBe("To work on: CS · vision");
  });

  it("no plan: the reminder alone, with no offer; no plan and no reminder: no card", () => {
    expect(planCard(null, { ...all, lessons: ["vision"] })).toEqual({ kind: "plan", rows: ["À retenir : vision"], offer: null });
    expect(planCard(null, { ...all, lessons: [] })).toBeNull();
  });

  it("no lessons: plan 23's rows, unchanged", () => {
    expect(planRows(fixture(), { ...all, lessons: [] })).toEqual(planRows(fixture(), all));
    expect(planCard(fixture(), { ...all, lessons: [] })).toEqual(planCard(fixture(), all));
    expect(planRows(fixture(), all)).toContain("Fort avant 25 min · faible après 35 min");
  });

  it("plan off: the reminder then the rune rows", () => {
    expect(planCard(fixture(), { ...all, plan: false, lessons: ["cs", "vision"] })).toEqual({
      kind: "plan", offer: 2, rows: ["À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"],
    });
  });

  it("a reminder is a reason to show the card: the bare « Face à » line with it is a card", () => {
    const bare: PreGamePlan = { ...fixture(), matchup: null, starts: [], strong: null, weak: null, csPerMin: null, runes: [] };
    expect(planCard(bare, all)).toBeNull();
    expect(planCard(bare, { ...all, lessons: ["kp"] })).toEqual({ kind: "plan", rows: ["Face à Darius", "À retenir : participation"], offer: null });
    expect(planCard(bare, { ...all, plan: false, runes: false, lessons: ["kp"] })).toEqual({ kind: "plan", rows: ["À retenir : participation"], offer: null });
  });
});

describe("loadingCard", () => {
  it("shows the first percentage alone", () => {
    expect(loadingCard(51, null)).toEqual({ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] });
    expect(loadingCard(null, null)).toBeNull();
    expect(loadingCard(null, { allies: [], enemies: [] })).toBeNull();
  });
  it("0 is a first percentage", () => {
    expect(loadingCard(0, null)).toMatchObject({ head: "Départ estimé : 0 %" });
  });
  it("cuts profile rows at PROFILE_ROW_MAX and keeps at most five a side", () => {
    expect(PROFILE_ROW_MAX).toBe(56);
    const v = loadingCard(null, { allies: ["a".repeat(100), "b", "c", "d", "e", "f"], enemies: ["x"] })!;
    expect(v.kind).toBe("loading");
    if (v.kind === "loading") {
      expect(v.head).toBeNull();
      expect(v.allies).toHaveLength(TEAM_ROWS);
      expect(Array.from(v.allies[0]).length).toBe(PROFILE_ROW_MAX);
      expect(v.enemies).toEqual(["x"]);
    }
  });
});

describe("cardViewOf", () => {
  it("accepts the views the builders make", () => {
    const plan = planCard(fixture(), all)!;
    expect(cardViewOf(plan)).toEqual(plan);
    const loading = loadingCard(51, { allies: ["a"], enemies: ["b"] })!;
    expect(cardViewOf(loading)).toEqual(loading);
  });
  it("cuts a 200-character row", () => {
    const v = cardViewOf({ kind: "plan", rows: ["x".repeat(200)], offer: null });
    expect(v).toEqual({ kind: "plan", rows: ["x".repeat(CARD_ROW_MAX)], offer: null });
    const l = cardViewOf({ kind: "loading", head: null, allies: ["y".repeat(200)], enemies: [] });
    expect(l).toEqual({ kind: "loading", head: null, allies: ["y".repeat(PROFILE_ROW_MAX)], enemies: [] });
  });
  it("refuses what is not a card", () => {
    expect(cardViewOf({ kind: "plan", rows: Array(7).fill("x") })).toBeNull();
    expect(cardViewOf({ kind: "plan", rows: [] })).toBeNull();
    expect(cardViewOf({ kind: "x", rows: ["a"] })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: null, allies: Array(6).fill("a"), enemies: [] })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: null, allies: [], enemies: Array(6).fill("a") })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: null, allies: [], enemies: [] })).toBeNull();
    expect(cardViewOf({ kind: "plan", rows: [42] })).toBeNull();
    expect(cardViewOf({ kind: "plan", rows: ["  "] })).toBeNull();
    expect(cardViewOf({ kind: "plan", rows: "abc" })).toBeNull();
    expect(cardViewOf({ kind: "plan", rows: ["ok", 42] })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: "h", allies: ["a", 42], enemies: [] })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: 5, allies: ["a"], enemies: [] })).toBeNull();
    expect(cardViewOf({ kind: "loading", head: null, allies: "a", enemies: [] })).toBeNull();
    for (const bad of [null, undefined, 3, "plan", [], { rows: ["a"] }]) expect(cardViewOf(bad)).toBeNull();
  });
  it("the offer index is an integer inside the rows, or null (B-M6)", () => {
    expect(cardViewOf({ kind: "plan", rows: ["a", "b"], offer: 1 })).toEqual({ kind: "plan", rows: ["a", "b"], offer: 1 });
    expect(cardViewOf({ kind: "plan", rows: ["a", "b"], offer: 0 })).toEqual({ kind: "plan", rows: ["a", "b"], offer: 0 });
    expect(cardViewOf({ kind: "plan", rows: ["a", "b"], offer: null })).toEqual({ kind: "plan", rows: ["a", "b"], offer: null });
    for (const offer of [2, -1, 0.5, "1", true, undefined, NaN, [1]]) {
      expect(cardViewOf({ kind: "plan", rows: ["a", "b"], offer }), String(offer)).toBeNull();
    }
    expect(cardViewOf({ kind: "plan", rows: ["a", "b"] })).toBeNull();   // absent: not a card the builder made
  });
  it("removes U+202E", () => {
    expect(cardViewOf({ kind: "plan", rows: ["ab‮cd"], offer: null })).toEqual({ kind: "plan", rows: ["abcd"], offer: null });
  });
});
