import { describe, expect, it } from "vitest";
import { skillById } from "../catalogue.js";
import { EMPTY_GROWTH, type GrowthData, settleNow } from "../growth.js";
import { metNow, owned } from "../obtention.js";
import { type Counters, EMPTY_COUNTERS } from "../skillTypes.js";

const NOW = "2026-09-28T12:00:00.000Z";
const OBJ = 1e9;
const seed = (p: Partial<GrowthData> = {}, c: Partial<Counters> = {}): GrowthData => ({ ...EMPTY_GROWTH, ...p, compteurs: { ...EMPTY_COUNTERS, ...c } });
const has = (...ids: string[]) => ids.map((id) => ({ id, date: NOW }));
const ids = (d: GrowthData) => settleNow(d, OBJ, NOW).unlocked.map((u) => u.id);

describe("obtention", () => {
  it("settles huge counters after evolution once, with unique grants matching new stored skills", () => {
    const counters = Object.fromEntries(Object.keys(EMPTY_COUNTERS).map((key) => [key, 1e9])) as Counters;
    const d = seed({ evolution: NOW, competences: has("analyste"), serie: { dernier: null, jours: 0, max: 1e9 } }, counters);
    const g = settleNow(d, OBJ, NOW);
    const unlocked = g.unlocked.map((u) => u.id);
    expect(unlocked).toContain("analyse-rapide");
    expect(unlocked).toContain("calcul-parallele");
    expect(new Set(unlocked).size).toBe(unlocked.length);
    const added = g.data.competences.filter((c) => !d.competences.some((old) => old.id === c.id));
    expect(unlocked).toEqual(added.map((c) => c.id));
    expect(g.data.competences.length - d.competences.length).toBe(unlocked.length);
    expect(settleNow(g.data, OBJ, NOW)).toEqual({ data: g.data, unlocked: [] });
  });

  it("does not grant Origine after evolution while one Ultime is missing", () => {
    const d = seed({ evolution: NOW, competences: has("calcul-parallele", "roi-memoire", "inalterable", "filet-celeste", "maitre-temps", "autocreation") });
    expect(owned(d).has("raphael")).toBe(true);
    expect(owned(d).has("empathie")).toBe(false);
    expect(ids(d)).not.toContain("origine");
  });

  it("an entry with an empty date is owned and is never granted again", () => {
    const d = seed({ competences: [{ id: "analyste", date: "" }] }, { analyses: 10 });
    expect(owned(d).has("analyste")).toBe(true);
    expect(settleNow(d, OBJ, NOW)).toEqual({ data: d, unlocked: [] });
  });

  it("a Courante comes with use, once, worth 100 points", () => {
    const g = settleNow(seed({}, { heure: 10 }), OBJ, NOW);
    expect(g.unlocked).toEqual([{ id: "horloge", nom: "時計 · Horloge", rang: "courante", motif: "acquisition", aVenir: false }]);
    expect(g.data.points).toBe(100);
    expect(settleNow(g.data, OBJ, NOW).unlocked).toEqual([]);
  });

  it("an evolution needs the lower skill and the threshold; it replaces it in the display, not in the history", () => {
    expect(ids(seed({ competences: has("analyste") }, { analyses: 99 }))).toEqual([]);
    const g = settleNow(seed({}, { analyses: 100 }), OBJ, NOW);
    expect(g.unlocked.map((u) => [u.id, u.motif, u.rang])).toEqual([["analyste", "acquisition", "courante"], ["analyse-rapide", "evolution", "extraordinaire"]]);
    expect(g.data.competences).toEqual([{ id: "analyste", date: NOW, remplacee: "analyse-rapide" }, { id: "analyse-rapide", date: NOW }]);
    expect(g.data.historique).toEqual([{ date: NOW, type: "evolution", de: ["analyste"], vers: "analyse-rapide" }]);
    expect(g.unlocked[1].aVenir).toBe(true); // « rapports plus directs » is not a number
  });

  it("a fusion absorbs its sources, which still count as owned", () => {
    const g = settleNow(seed({ competences: has("analyse-rapide", "execution-precise") }), OBJ, NOW);
    expect(g.unlocked.map((u) => [u.id, u.motif, u.rang, u.aVenir])).toEqual([["pensee-parallele", "fusion", "unique", false]]);
    expect(g.data.competences.filter((c) => c.remplacee).map((c) => [c.id, c.remplacee]))
      .toEqual([["analyse-rapide", "pensee-parallele"], ["execution-precise", "pensee-parallele"]]);
    const later = settleNow({ ...g.data, competences: [...g.data.competences, { id: "scribe", date: NOW }] }, OBJ, NOW);
    expect(later.unlocked.map((u) => u.id)).toEqual(["oeil-expert"]); // Analyse rapide was absorbed, it still fuses
    expect(later.data.competences.find((c) => c.id === "analyse-rapide")?.remplacee).toBe("pensee-parallele"); // absorbed once
  });

  it("an Ultime needs Raphael", () => {
    expect(ids(seed({ competences: has("palais-memoire") }))).toEqual([]);
    const g = settleNow(seed({ competences: has("palais-memoire"), evolution: NOW }), OBJ, NOW);
    expect(g.unlocked).toEqual([{ id: "roi-memoire", nom: "記憶之王 · Roi de la mémoire", rang: "ultime", motif: "fusion", aVenir: false }]);
  });

  it("Ultimes and the Origine wait for Raphael even when their condition is met (a rank rule, whatever the data)", () => {
    const early = { ...skillById.get("roi-memoire")!, obtention: { type: "usage" as const, mesure: "heure" as const, seuil: 1 } };
    const d = seed({}, { heure: 5 });
    expect(metNow(early, d, owned(d))).toBe(false);
    expect(metNow({ ...early, rang: "origine" }, d, owned(d))).toBe(false);
    expect(metNow({ ...early, rang: "unique" }, d, owned(d))).toBe(true);
    const evolved = { ...d, evolution: NOW };
    expect(metNow(early, evolved, owned(evolved))).toBe(true); // granted at the first check after the evolution
  });

  it("under Raphael an easier condition counts too: Indomptable from Ténacité and 15 days in a row, absorbing only Ténacité", () => {
    const d = seed({ competences: has("tenacite", "assiduite"), serie: { dernier: null, jours: 0, max: 15 } });
    expect(ids(d)).toEqual([]); // the Grand Sage needs Constance (30 days in a row)
    expect(ids({ ...d, serie: { ...d.serie, max: 14 }, evolution: NOW })).toEqual([]);
    const g = settleNow({ ...d, evolution: NOW }, OBJ, NOW);
    expect(g.unlocked).toEqual([{ id: "indomptable", nom: "不撓不屈 · Indomptable", rang: "unique", motif: "fusion", aVenir: false }]);
    expect(g.data.competences.find((c) => c.id === "tenacite")?.remplacee).toBe("indomptable");
    expect(g.data.historique).toEqual([{ date: NOW, type: "fusion", de: ["tenacite"], vers: "indomptable" }]);
  });

  it("a Résistance comes from failures, its Annulation from more of them", () => {
    const g = settleNow(seed({}, { echecsReseau: 50 }), OBJ, NOW);
    expect(g.unlocked.map((u) => [u.id, u.motif, u.rang])).toEqual([["resistance-reseau", "resistance", "resistance"], ["annulation-reseau", "annulation", "resistance"]]);
  });

  it("the Origine needs the 8 Ultimes", () => {
    const seven = has("calcul-parallele", "roi-memoire", "inalterable", "filet-celeste", "maitre-temps", "autocreation", "empathie");
    expect(ids(seed({ competences: seven }))).toEqual([]); // no Raphael yet
    expect(settleNow(seed({ competences: seven, evolution: NOW }), OBJ, NOW).unlocked).toEqual([
      { id: "origine", nom: "起源 · Origine", rang: "origine", motif: "fusion", aVenir: false }]);
  });

  it("the Intrinsèques and the Grand Sage are there from the start, never stored nor announced", () => {
    const o = owned(EMPTY_GROWTH);
    for (const id of ["pensee-acceleree", "analyse-expertise", "parole", "transmission", "perception", "grand-sage"]) expect(o.has(id), id).toBe(true);
    expect(o.has("raphael")).toBe(false);
    expect(owned({ ...EMPTY_GROWTH, evolution: NOW }).has("raphael")).toBe(true);
    const g = settleNow(EMPTY_GROWTH, OBJ, NOW);
    expect(g.unlocked).toEqual([]);
    expect(g.data).toBe(EMPTY_GROWTH);
  });
});
