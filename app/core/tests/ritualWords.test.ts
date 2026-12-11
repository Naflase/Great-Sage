import { describe, expect, it } from "vitest";
import { matchRitualCommand } from "../ritualWords.js";

describe("matchRitualCommand", () => {
  it.each([
    ["ajoute une tâche : Écrire le README", { kind: "ajouteTache", texte: "Écrire le README" }],
    ["ajoute une tâche:Écrire le README", { kind: "ajouteTache", texte: "Écrire le README" }],
    ["Ajoute la tâche Réparer l’API !", { kind: "ajouteTache", texte: "Réparer l’API" }],
    ["add a task: Fix TypeScript", { kind: "ajouteTache", texte: "Fix TypeScript" }],
    ["ajoute une tache Tester OAuth", { kind: "ajouteTache", texte: "Tester OAuth" }],
    ["c'est fait", { kind: "tacheFaite", texte: null }],
    ["C’est fait !", { kind: "tacheFaite", texte: null }],
    ["j'ai fini.", { kind: "tacheFaite", texte: null }],
    ["tâche faite", { kind: "tacheFaite", texte: null }],
    ["raye la tâche Réparer l’API", { kind: "tacheFaite", texte: "Réparer l’API" }],
    ["Écrire le README est fait.", { kind: "tacheFaite", texte: "Écrire le README" }],
    ["mark Fix OAuth done!", { kind: "tacheFaite", texte: "Fix OAuth" }],
    ["non elle n'est pas finie", { kind: "pasFinie" }],
    ["Non, elle n’est pas finie !", { kind: "pasFinie" }],
    ["elle n'est pas finie", { kind: "pasFinie" }],
    ["pas finie", { kind: "pasFinie" }],
    ["it's not done", { kind: "pasFinie" }],
    ["supprime la tâche Tester l’API", { kind: "supprimeTache", texte: "Tester l’API" }],
    ["remove the task Fix OAuth", { kind: "supprimeTache", texte: "Fix OAuth" }],
    ["où j'en étais ?", { kind: "ouJenEtais" }],
    ["où en étais-je", { kind: "ouJenEtais" }],
    ["on en était où", { kind: "ouJenEtais" }],
    ["where was I?", { kind: "ouJenEtais" }],
    ["liste des tâches", { kind: "listeTaches" }],
    ["quelles sont mes tâches ?", { kind: "listeTaches" }],
    ["mes tâches", { kind: "listeTaches" }],
    ["my tasks", { kind: "listeTaches" }],
    ["ma ville est Saint-Étienne.", { kind: "ville", texte: "Saint-Étienne" }],
    ["j’habite à L’Haÿ-les-Roses", { kind: "ville", texte: "L’Haÿ-les-Roses" }],
    ["my city is New York", { kind: "ville", texte: "New York" }],
    ["mes actus : Économie, IA et Cinéma", { kind: "actus", sujets: ["Économie", "IA", "Cinéma"] }],
    ["my news: AI, Space and Science", { kind: "actus", sujets: ["AI", "Space", "Science"] }],
    ["mes actus : A, B et C, D", { kind: "actus", sujets: ["A", "B", "C"] }],
    ["mes actus : , IA, , Cinéma", { kind: "actus", sujets: ["IA", "Cinéma"] }],
    ["arrête la météo", { kind: "arrete", quoi: "meteo" }],
    ["arrête les actus !", { kind: "arrete", quoi: "actus" }],
    ["arrête le bilan du soir", { kind: "arrete", quoi: "soir" }],
    ["stop the weather", { kind: "arrete", quoi: "meteo" }],
    ["stop the news", { kind: "arrete", quoi: "actus" }],
    ["stop the evening review", { kind: "arrete", quoi: "soir" }],
    ["donne-moi la météo le matin", { kind: "active", quoi: "meteo", moment: "matin" }],
    ["donne-moi la météo le soir", { kind: "active", quoi: "meteo", moment: "soir" }],
    ["donne-moi les actus le matin", { kind: "active", quoi: "actus" }],
    ["donne-moi le bilan du soir le soir", { kind: "active", quoi: "soir" }],
    ["give me the weather", { kind: "active", quoi: "meteo" }],
    ["give me the weather in the morning", { kind: "active", quoi: "meteo", moment: "matin" }],
    ["give me the weather in the evening", { kind: "active", quoi: "meteo", moment: "soir" }],
    ["give me the news", { kind: "active", quoi: "actus" }],
    ["give me the evening review", { kind: "active", quoi: "soir" }],
  ])("%s", (command, expected) => {
    expect(matchRitualCommand(command as string)).toEqual(expected);
  });

  it.each([
    "", "ajoute une tâche", "ajoute une tâche : ", "add a task:", "supprime la tâche",
    "ma ville est", "my city is", "mes actus :", "mes actus : , et ,",
    "où j'en étais dans le livre ?", "la météo à Paris ?", "c'est fait comment ?",
    "stop the weather tomorrow", "give me the news about Paris", "raye la tâche",
  ])("%s is not a ritual command", (command) => {
    expect(matchRitualCommand(command)).toBeNull();
  });
});

// CodeQL js/polynomial-redos: the plain `\s+(.+?)[\s.!]*$` was cubic on a long run of spaces.
describe("matchRitualCommand on long runs of spaces", () => {
  const spaces = " ".repeat(2000);
  const tabs = "\t".repeat(2000);
  it.each([
    `planifie${spaces}a\nx`, `planifie a${tabs}x\n`, `schedule :${spaces}a\nx`, `delete the routine ${spaces}a\nx`, `delete the routine a${tabs}x\n`,
    `${spaces}x`, `add a task:${spaces}a\nx`, `the task${spaces}x`, `mark${spaces}x`, `i live in${spaces}a\nx`,
    `la routine${spaces}x`, `the routine x${spaces}y`, `my news: a${" ".repeat(30_000)}b`,
  ])("answers at once (%#)", (command) => {
    const start = performance.now();
    matchRitualCommand(command);
    expect(performance.now() - start).toBeLessThan(100);
  });

  it("keeps its answers around long runs and blank texts", () => {
    expect(matchRitualCommand(`planifie :${spaces}le rapport chaque lundi à 9h`)).toMatchObject({ kind: "planifie", texte: "le rapport chaque lundi à 9h" });
    expect(matchRitualCommand(`delete the routine${tabs}morning.`)).toEqual({ kind: "supprimeRoutine", ref: "morning" });
    expect(matchRitualCommand(`the task${spaces}deploy${spaces}is done`)).toEqual({ kind: "tacheFaite", texte: "deploy" });
    expect(matchRitualCommand(`la routine${spaces}matin${spaces}peut modifier`)).toEqual({ kind: "routineExecution", ref: "matin", on: true });
    expect(matchRitualCommand(`my news: chess${spaces}and${spaces}rust`)).toEqual({ kind: "actus", sujets: ["chess", "rust"] });
    expect(matchRitualCommand("add a task:   ")).toBeNull();
  });
});
