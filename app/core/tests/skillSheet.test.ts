import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_GROWTH, type GrowthData, growthView } from "../growth.js";
import { setLanguage } from "../i18n.js";
import { CATALOGUE } from "../catalogue.js";
import type { SkillCard } from "../growth.js";

const NOW = "2026-10-01T10:00:00.000Z";
const all = (d: GrowthData): SkillCard[] => growthView(d, 1000).rangs.flatMap((g) => g.skills);
const card = (d: GrowthData, id: string) => all(d).find((s) => s.id === id)!;
const owning = (...ids: string[]): GrowthData => ({ ...EMPTY_GROWTH, competences: ids.map((id) => ({ id, date: NOW })) });

afterEach(() => setLanguage("fr"));

describe("skill sheet (the Croissance fiche)", () => {
  it("a title has no bonus: « Sans bonus », never an invented effect, with its number, obtention and progress", () => {
    const d = { ...owning("analyste"), compteurs: { ...EMPTY_GROWTH.compteurs, analyses: 132 } };
    expect(card(d, "analyste").fiche).toEqual({ n: 6, effet: null, designe: null, aVenir: false, obtention: "10 analyses réussies",
      progression: { count: 132, target: 10 }, demo: null });
    expect(card(d, "pensee-acceleree").fiche).toMatchObject({ n: 1, effet: null, designe: "l'analyse par Claude", obtention: "dès le départ", progression: null });
  });

  it("a measurable bonus gives its real effect and a demo whose values come from the catalogue and bonuses.ts", () => {
    const d = owning("memoire", "memoire-etendue");
    expect(card(d, "memoire-etendue").fiche).toMatchObject({ n: 39, effet: "Bonus permanent : 150 faits retenus (au lieu de 100).",
      obtention: "Mémoire + 25 faits appris", progression: { count: 0, target: 25 }, demo: { kind: "barres", mesure: "faits", base: 100, avec: 150 } });
    const birth = owning("naissance-eveil-eclair", "naissance-contemplation", "naissance-perseverance", "naissance-aube", "naissance-nom-recu");
    expect(card(birth, "naissance-eveil-eclair").fiche.demo).toEqual({ kind: "barres", mesure: "annonce", base: 3, avec: 2.25 });
    expect(card(birth, "naissance-eveil-eclair").fiche.obtention).toBe("reçue à l'éveil : configuration en moins de 90 s");
    expect(card(birth, "naissance-contemplation").fiche.demo).toEqual({ kind: "barres", mesure: "sousTitres", base: 1, avec: 1.3 });
    expect(card(birth, "naissance-perseverance").fiche.demo).toEqual({ kind: "tentatives", base: 3, avec: 4 });
    expect(card(birth, "naissance-aube").fiche).toMatchObject({ effet: "Débloque : thème Aube (rose et or).", demo: { kind: "theme", theme: "aube" } });
    expect(card(birth, "naissance-nom-recu").fiche).toMatchObject({ effet: "Aptitude : le Sage te répond par ton nom quand il se met à t'écouter (déjà actif).",
      demo: { kind: "nom" }, aVenir: false });
  });

  it("an effect still to come says so and has no demo; a wired one is live; fusions count their sources", () => {
    const d = owning("analyste", "executant", "analyse-rapide", "execution-precise", "pensee-parallele");
    expect(card(d, "analyse-rapide").fiche).toMatchObject({ effet: "Bonus permanent : rapports d'analyse plus directs.", aVenir: true, demo: null });
    expect(card(d, "pensee-parallele").fiche).toMatchObject({ obtention: "Analyse rapide + Exécution précise", progression: { count: 2, target: 2 }, aVenir: false }); // wired through its capacité: live
    expect(card(d, "execution-precise").fiche.demo).toEqual({ kind: "barres", mesure: "etapes", base: 1, avec: 1.25 });
  });

  it("emergent, portal and language skills have a sheet without a number nor a demo; names stay data", () => {
    const d: GrowthData = { ...EMPTY_GROWTH, competences: [{ id: "portail:<b>Tube</b>", date: NOW }],
      emergentes: [{ id: "em:1", rang: "courante", kanji: "熟練", nom: "<i>Routine</i>", description: "Travail répété dans app/core.", type: "zone",
        effets: ["memoire"], signatures: [], projet: "/p", date: NOW, fois: 3, usages: [] }] };
    expect(card(d, "em:1").fiche).toEqual({ n: null, effet: "Effet émergent : mémoire ciblée.", designe: null, aVenir: false,
      obtention: "Travail répété dans app/core.", progression: null, demo: null });
    expect(card(d, "portail:<b>Tube</b>").fiche).toMatchObject({ n: null, effet: "Effet : raccourci « <b>Tube</b> ».", obtention: "un raccourci ajouté à ta voix" });
  });

  it("is in English when English is active", () => {
    setLanguage("en");
    const d = owning("analyste", "naissance-contemplation");
    expect(card(d, "analyste").fiche.obtention).toBe("10 successful analyses");
    expect(card(d, "naissance-contemplation").fiche).toMatchObject({ effet: "Permanent bonus: subtitles shown 30% longer.",
      obtention: "received at the awakening: intro watched in full" });
  });

  it("only measurable catalogue bonuses get a bar or count demo, and every demo value is a real number", () => {
    for (const s of CATALOGUE) {
      const d = owning(s.id);
      const c = all(d).find((x) => x.id === s.id);
      if (!c) continue; // Ultime / Origine before the evolution: never shown
      const demo = c.fiche.demo;
      if (demo?.kind === "barres" || demo?.kind === "tentatives") {
        expect(s.effet.bonus, s.id).toBeDefined();
        expect(Number.isFinite(demo.base) && Number.isFinite(demo.avec) && demo.base !== demo.avec, s.id).toBe(true);
      }
      if (s.effet.type === "titre") expect(c.fiche.effet, s.id).toBeNull();
    }
  });

  it("never shows an Ultime or the Origine before the evolution, even owned in the data", () => {
    const v = growthView(owning("calcul-parallele", "origine"), 1000);
    expect(v.rangs.map((g) => g.rang)).not.toContain("ultime");
    expect(v.rangs.map((g) => g.rang)).not.toContain("origine");
  });
});
