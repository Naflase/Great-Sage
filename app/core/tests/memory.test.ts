import { describe, expect, it } from "vitest";
import { MEMORISED, acquisitionLine, knowledgeLine, progressLine } from "../growthLines.js";
import { labelled, timeLine } from "../lines.js";
import { matchGrowthCommand } from "../memory.js";

describe("matchGrowthCommand", () => {
  it.each([
    ["retiens que je travaille en TypeScript.", { kind: "retiens", texte: "je travaille en TypeScript" }],
    ["Retiens qu'il faut utiliser pnpm", { kind: "retiens", texte: "il faut utiliser pnpm" }],
    ["souviens-toi que mes tests sont dans tests/", { kind: "retiens", texte: "mes tests sont dans tests/" }],
    ["oublie que je travaille en TypeScript", { kind: "oublie", texte: "je travaille en TypeScript" }],
    ["qu'est-ce que tu sais sur moi ?", { kind: "sais" }],
    ["Que sais-tu de moi", { kind: "sais" }],
    ["ajoute Spotify à mes raccourcis", { kind: "ajouteApp", name: "Spotify" }],
    ["ajoute l'application visual studio code dans mes raccourcis", { kind: "ajouteApp", name: "Visual studio code" }],
    ["ajoute le site Netflix à mes raccourcis.", { kind: "ajouteSite", name: "Netflix" }],
    ["où en est ta croissance ?", { kind: "croissance" }],
    ["montre ta croissance", { kind: "croissance" }],
    ["nouvelle conversation", { kind: "nouvelle" }],
    ["Nouvelle conversation.", { kind: "nouvelle" }],
    ["on change de sujet", { kind: "nouvelle" }],
    ["nouveau sujet", { kind: "nouvelle" }],
    ["recharge-toi", { kind: "recharge" }],
    ["Redémarre-toi.", { kind: "recharge" }],
    ["recharge", { kind: "recharge" }],
    ["quelle heure est-il ?", { kind: "heure" }],
    ["qu'as-tu vécu aujourd'hui ?", { kind: "vecu", periode: "aujourdhui" }],
    ["qu'est-ce que tu as vécu hier", { kind: "vecu", periode: "hier" }],
    ["raconte-moi ta semaine", { kind: "vecu", periode: "semaine" }],
    ["raconte ta journée", { kind: "vecu", periode: "aujourdhui" }],
    ["oublie ça", { kind: "oublieCa" }],
    ["Efface ça.", { kind: "oublieCa" }],
    ["qu'est-ce que tu as appris sur ce projet ?", { kind: "projetSais" }],
    ["que sais-tu de ce projet", { kind: "projetSais" }],
    ["Il est quelle heure", { kind: "heure" }],
    ["tu as l'heure ?", { kind: "heure" }],
  ])("%s", (command, expected) => {
    expect(matchGrowthCommand(command)).toEqual(expected);
  });

  it.each(["retiens", "analyse ce projet", "ajoute un test", "oublie", "lance YouTube", "ajoute Spotify", "",
    "résume la nouvelle conversation Discord", "recharge la page", "redémarre le serveur",
    "à quelle heure est la réunion dans le calendrier", "oublie ça dans le fichier"])(
    "%s is not a growth command", (command) => {
      expect(matchGrowthCommand(command)).toBeNull();
    });
});

describe("labelled", () => {
  it.each([
    [{ jp: "告。成功しました。", fr: "3 tests corrigés." }, "Notice : 3 tests corrigés."],
    [{ jp: "解。二つです。", fr: "Il y en a deux." }, "Réponse : Il y en a deux."],
    [{ jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" }, "Question : Pouvez-vous répéter ?"],
    [{ jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." }, "Compris. Lancement de l'analyse."],
    [{ jp: "告。x", fr: "Notice : déjà là." }, "Notice : déjà là."],
    [{ jp: "Bonjour", fr: "Bonjour" }, "Bonjour"],
  ])("%o → %s", (line, fr) => {
    expect(labelled(line)).toEqual({ ...line, fr });
  });
});

describe("time line", () => {
  it("speaks the time in Japanese with a French subtitle", () => {
    expect(timeLine(new Date(2026, 8, 26, 23, 45))).toEqual({ jp: "告。現在、23時45分です。", fr: "Il est 23h45." });
    expect(timeLine(new Date(2026, 8, 26, 9, 5))).toEqual({ jp: "告。現在、9時5分です。", fr: "Il est 9h05." });
    expect(timeLine(new Date(2026, 8, 26, 14, 0))).toEqual({ jp: "告。現在、14時ちょうどです。", fr: "Il est 14h00." });
  });
});

describe("growth lines", () => {
  it("speak Japanese with French subtitles", () => {
    expect(MEMORISED("je travaille en TypeScript")).toEqual({ jp: "了。記憶しました。", fr: "Compris. Je retiens : « je travaille en TypeScript »." });
    expect(knowledgeLine([])).toEqual({ jp: "告。記憶はまだありません。", fr: "Je ne sais encore rien de toi." });
    expect(knowledgeLine(["a", "b"]).jp).toBe("告。記憶は2件です。");
    expect(progressLine({ points: 12480, objectif: 100000, ratio: 0.1248 } as never))
      .toEqual({ jp: "告。成長率は12パーセントです。", fr: "Croissance : 12 480 / 100 000 (12 %)." });
  });

  it("announces a skill by the way it was obtained, with its rank's word (spec compétences §2)", () => {
    const a = { id: "analyste", nom: "解析者 · Analyste", rang: "courante" as const, motif: "acquisition" as const, aVenir: false };
    expect(acquisitionLine(a)).toEqual({ jp: "獲得。解析者。", fr: "Compétence acquise : Analyste." });
    expect(acquisitionLine({ ...a, nom: "高速解析 · Analyse rapide", rang: "extraordinaire", motif: "evolution", aVenir: true }))
      .toEqual({ jp: "進化。高速解析。", fr: "Évolution : Analyse rapide. Effet à venir." });
    expect(acquisitionLine({ ...a, nom: "記憶之王 · Roi de la mémoire", rang: "ultime", motif: "fusion" }).jp).toBe("究極。記憶之王。");
    expect(acquisitionLine({ ...a, nom: "通信耐性 · Résistance réseau", rang: "resistance", motif: "resistance" }))
      .toEqual({ jp: "耐性獲得。通信耐性。", fr: "Résistance acquise : Résistance réseau." });
    expect(acquisitionLine({ ...a, nom: "開拓 · Éclaireur", emergente: true }).fr).toBe("Compétence acquise : Éclaireur. Compétence émergente.");
  });
});

describe("asking for the evolution", () => {
  it.each(["tu peux évoluer", "demande l'évolution", "évolue maintenant"])("recognises %s as an evolution request", (command) => {
    expect(matchGrowthCommand(command)).toEqual({ kind: "evolution" });
  });

  it("leaves ordinary questions about evolution to Claude", () => {
    expect(matchGrowthCommand("peux-tu expliquer l'évolution du code")).toBeNull();
  });

  it("« évolue » and its variants ask for it", () => {
    for (const c of ["évolue", "Évolue-toi", "je veux évoluer", "fais-moi évoluer", "lance l'évolution"]) {
      expect(matchGrowthCommand(c), c).toEqual({ kind: "evolution" });
    }
  });
});

describe("improving itself and the menu", () => {
  it("« améliore-toi » and « menu »", () => {
    for (const c of ["améliore-toi", "Améliore toi.", "améliore-toi s'il te plaît", "améliore la prochaine ligne"]) expect(matchGrowthCommand(c), c).toEqual({ kind: "ameliore" });
    for (const c of ["menu", "Menu.", "ouvre le menu", "montre le menu"]) expect(matchGrowthCommand(c), c).toEqual({ kind: "menu" });
  });
});

describe("skill questions (spec compétences §3 bis)", () => {
  it("hears « comment obtenir … », « conditions pour … » and « quelles compétences puis-je obtenir ? »", () => {
    expect(matchGrowthCommand("Comment obtenir Analyse rapide ?")).toEqual({ kind: "obtenir", texte: "analyse rapide" });
    expect(matchGrowthCommand("conditions pour la compétence Indomptable")).toEqual({ kind: "obtenir", texte: "la competence indomptable" });
    expect(matchGrowthCommand("Quelles sont les conditions pour Lecture")).toEqual({ kind: "obtenir", texte: "lecture" });
    expect(matchGrowthCommand("comment obtenir la compétence Pizza")).toEqual({ kind: "obtenir", texte: "la competence pizza" });
    expect(matchGrowthCommand("Quelles compétences puis-je obtenir ?")).toEqual({ kind: "obtenables" });
  });

  it.each(["avoir", "acquérir", "débloquer"])("hears comment %s for a known skill", (verb) => {
    expect(matchGrowthCommand(`comment ${verb} Analyse rapide ?`)).toEqual({ kind: "obtenir", texte: "analyse rapide" });
  });

  it("hears a skill question using its kanji name", () => {
    expect(matchGrowthCommand("comment obtenir 高速解析 ?")).toEqual({ kind: "obtenir", texte: "高速解析" });
  });

  it("hears qu'est-ce que je peux obtenir", () => {
    expect(matchGrowthCommand("qu'est-ce que je peux obtenir ?")).toEqual({ kind: "obtenables" });
  });

  it("leaves conditions d'utilisation to Claude", () => {
    expect(matchGrowthCommand("conditions d'utilisation")).toBeNull();
  });

  it("leaves ordinary requests to Claude", () => {
    for (const c of ["comment obtenir un token GitHub", "conditions pour déployer sur Vercel", "comment obtenir la liste des fichiers"]) {
      expect(matchGrowthCommand(c), c).toBeNull();
    }
  });
});

// CodeQL js/polynomial-redos: the plain `\s+(.+?)[\s.!]*$` was cubic on a long run of spaces.
describe("matchGrowthCommand on long runs of spaces", () => {
  const spaces = " ".repeat(2000);
  const tabs = "\t".repeat(2000);
  it.each([
    `remember:${spaces}a\nx`, `remember:a${tabs}x\n`, `retiens que${spaces}a\nx`, `oublie qu'${spaces}a\nx`, `oublie qu'a${tabs}x\n`,
    `please forget that${spaces}a\nx`, `ajoute ${spaces}x`, `ajoute a${spaces}x`, `ajoute le site${spaces}x`, `add ${spaces}x`, `add a${spaces}x`,
  ])("answers at once (%#)", (command) => {
    const start = performance.now();
    matchGrowthCommand(command);
    expect(performance.now() - start).toBeLessThan(100);
  });

  it("keeps its answers around long runs and blank texts", () => {
    expect(matchGrowthCommand(`retiens que${spaces}je code.${spaces}`)).toEqual({ kind: "retiens", texte: "je code" });
    expect(matchGrowthCommand(`oublie que${tabs}le café\n`)).toEqual({ kind: "oublie", texte: "le café" });
    expect(matchGrowthCommand(`ajoute le site${spaces}YouTube${spaces}à mes raccourcis`)).toEqual({ kind: "ajouteSite", name: "YouTube" });
    expect(matchGrowthCommand(`add the app${spaces}Discord to my shortcuts !`)).toEqual({ kind: "ajouteApp", name: "Discord" });
    // nothing after the words: the plain form still matched, with a blank text
    expect(matchGrowthCommand("remember:   ")).toEqual({ kind: "retiens", texte: "" });
    expect(matchGrowthCommand("ajoute   à mes raccourcis")).toEqual({ kind: "ajouteApp", name: "" });
    expect(matchGrowthCommand("remember:\n")).toBeNull();
    expect(matchGrowthCommand("remember: a\nb")).toBeNull();
  });
});
