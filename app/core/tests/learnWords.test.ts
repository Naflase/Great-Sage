import { describe, expect, it } from "vitest";
import { BARE_ANSWERS } from "../habits.js";
import { norm } from "../quick.js";
import { matchLearnCommand, type LearnCommand } from "../learnWords.js";

const PHRASES: [string, string, LearnCommand][] = [
  ["explique ça", "explain this", { kind: "expliqueCa" }],
  ["pause une heure", "pause for an hour", { kind: "pauseHeure" }],
  ["pas pour ce projet", "not for this project", { kind: "pasCeProjet" }],
  ["plus tard", "later", { kind: "plusTard" }],
  ["je connais", "I know this", { kind: "jeConnais" }],
  ["lancer", "start", { kind: "lancer" }],
  ["rejoue", "replay", { kind: "rejoue" }],
  ["ralentis", "slower", { kind: "ralentis" }],
  ["passe", "skip", { kind: "passe" }],
  ["compris", "understood", { kind: "compris" }],
  ["à revoir", "review later", { kind: "aRevoir" }],
  ["plus de détails", "more details", { kind: "plusDeDetails" }],
  ["montre le code", "show me the code", { kind: "montreCode" }],
  ["zoome", "zoom in", { kind: "zoom", vers: "lignes" }],
  ["remonte", "go up", { kind: "zoom", vers: "remonter" }],
  ["montre la carte", "show the map", { kind: "zoom", vers: "carte" }],
  ["montre le trajet", "show the route", { kind: "zoom", vers: "trajet" }],
  ["niveau débutant", "beginner level", { kind: "niveau", niveau: "debutant" }],
  ["niveau intermédiaire", "intermediate level", { kind: "niveau", niveau: "intermediaire" }],
  ["ma feuille de route", "my roadmap", { kind: "feuille" }],
  ["ce que je sais", "what I know", { kind: "memoire" }],
  ["c'est bon", "looks good", { kind: "cestBon" }],
  ["ajoute une étape : écrire les tests", "add a step: écrire les tests", { kind: "ajouteEtape", titre: "écrire les tests" }],
  ["lance les tests sans demander pour ce projet", "run the tests without asking for this project", { kind: "testsAuto", on: true }],
  ["demande avant les tests", "ask before running tests", { kind: "testsAuto", on: false }],
  ["demande avant de lire mes fichiers", "ask before reading my files", { kind: "lireToutNon" }],
];

describe("learn words", () => {
  it.each(PHRASES)("%s / %s", (fr, en, expected) => {
    expect(matchLearnCommand(fr)).toEqual(expected);
    expect(matchLearnCommand(en)).toEqual(expected);
  });
  it("normalizes complete commands", () => {
    expect(matchLearnCommand("  PLUS DE DÉTAILS ! ")).toEqual({ kind: "plusDeDetails" });
  });
  it("keeps the original step title and caps it at 80 characters", () => {
    const titre = "Écrire les TESTS : ça marche !";
    expect(matchLearnCommand("ajoute une étape : " + titre)).toEqual({ kind: "ajouteEtape", titre });
    expect(matchLearnCommand("add a step: " + "é".repeat(100))).toEqual({ kind: "ajouteEtape", titre: "é".repeat(80) });
  });
  it("recognizes c'est bon even though it is already a bare confirmation", () => {
    expect(BARE_ANSWERS.has(norm("c'est bon"))).toBe(true);
    expect(matchLearnCommand("c'est bon")).toEqual({ kind: "cestBon" });
  });
  it.each(["", "explique-moi la météo", "mode direct", "apprends-moi", "ce n'est pas fini", "replay the weather", "ne lance les tests sans demander pour ce projet", "ajoute une étape : ", "add a step: !!!"])("rejects unrelated or incomplete phrase %s", phrase => {
    expect(matchLearnCommand(phrase)).toBeNull();
  });
});
