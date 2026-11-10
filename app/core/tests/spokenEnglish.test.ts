import { describe, expect, it } from "vitest";
import { matchQuick } from "../quick.js";
import { matchRitualCommand } from "../ritualWords.js";
import { matchGrowthCommand } from "../memory.js";
import { matchLearnCommand } from "../learnWords.js";
import { modeOf } from "../modeWords.js";
import { menuKey, spokenGrant, SPOKEN_PROVIDER, MENU_CLOSE } from "../menu.js";
import { typedHeard } from "../typed.js";
import { norm, isPanelClose } from "../quick.js";

const shortcuts = { YouTube: "https://www.youtube.com", Discord: "app:Discord" };

describe("spoken English, by family", () => {
  it.each([["open YouTube"], ["launch the Discord app"], ["start my YouTube"], ["open the site YouTube"]])("quick open: %s", (p) => {
    expect(matchQuick(p, shortcuts)).not.toBeNull();
  });
  it("quick open ignores an unknown name", () => expect(matchQuick("open the file", shortcuts)).toBeNull());

  it.each([
    ["add a task: write the tests", { kind: "ajouteTache", texte: "write the tests" }],
    ["add to my to-do list: call Sam", { kind: "ajouteTache", texte: "call Sam" }],
    ["cross off the task write the tests", { kind: "tacheFaite", texte: "write the tests" }],
    ["write the tests is done", { kind: "tacheFaite", texte: "write the tests" }],
    ["it's done", { kind: "tacheFaite", texte: null }],
    ["that's done", { kind: "tacheFaite", texte: null }],
    ["it's not finished", { kind: "pasFinie" }],
    ["delete the task write the tests", { kind: "supprimeTache", texte: "write the tests" }],
    ["where did I leave off", { kind: "ouJenEtais" }],
    ["what are my tasks", { kind: "listeTaches" }],
    ["I live in Lyon", { kind: "ville", texte: "Lyon" }],
    ["my news: AI and space", { kind: "actus", sujets: ["AI", "space"] }],
    ["what are my routines", { kind: "listeRoutines" }],
    ["stop the weather", { kind: "arrete", quoi: "meteo" }],
    ["no more news", { kind: "arrete", quoi: "actus" }],
    ["give me the evening review", { kind: "active", quoi: "soir" }],
    ["turn on the weather", { kind: "active", quoi: "meteo" }],
    ["the routine backup may edit", { kind: "routineExecution", ref: "backup", on: true }],
  ])("rituals: %s", (p, expected) => expect(matchRitualCommand(p)).toMatchObject(expected));
  it.each(["I'm done", "I'm finished", "I live in Paris and I need a good restaurant", "I live in a small flat, any tips?", "I live in Lyon, what's the weather?",
    "tell me when the build is done"])("not a ritual, goes to the brain: %s", (p) => expect(matchRitualCommand(p)).toBeNull());
  it("a routine schedule in English", () => {
    expect(matchRitualCommand("schedule: every Monday at 9am, open my mail")).toMatchObject({ kind: "planifie", routine: { jours: [1], heure: 9 } });
  });

  it.each([
    ["what skills can I unlock", { kind: "obtenables" }],
    ["how do I unlock the skill analyst", { kind: "obtenir", texte: "analyst" }],
  ])("skills: %s", (p, expected) => expect(matchGrowthCommand(p)).toMatchObject(expected));
  it("a general « how do I get » stays a request", () => expect(matchGrowthCommand("how do I get a GitHub token")).toBeNull());

  it.each([["mute", "mute"], ["you can speak", "unmute"], ["teach me", "learn"], ["direct mode", "direct"], ["learning mode", "learn"]])("mode words: %s", (p, m) => expect(modeOf(p)).toBe(m));

  it.each([
    ["explain this", "expliqueCa"], ["pause for an hour", "pauseHeure"], ["not for this project", "pasCeProjet"], ["later", "plusTard"],
    ["skip", "passe"], ["more details", "plusDeDetails"], ["show me the code", "montreCode"], ["looks good", "cestBon"], ["add a step: write tests", "ajouteEtape"],
  ])("learn: %s", (p, kind) => expect(matchLearnCommand(p)?.kind).toBe(kind));

  const can = new Set(["recherche-libre", "lecture-web-libre", "sous-agents", "reglages-voix"] as const);
  it.each([["enable free search", true], ["turn off free web reading", false], ["disable the subagents", false]])("trust: %s", (p, on) => {
    expect(spokenGrant(p, can as never)?.on).toBe(on);
  });
  it.each([
    ["main", "growth", "croissance"], ["main", "memory", "memoire"], ["main", "language", "langue"], ["main", "trust", "confiance"], ["main", "provider", "fournisseur"],
    ["langue", "English", "english"], ["langue", "French", "francais"], ["confirmations", "always", "toujours"], ["confirmations", "risky", "risque"],
    ["confirmations", "back", "retour"], ["voix", "speed", "vitesse"],
  ] as const)("menu %s: %s", (page, p, key) => expect(menuKey(page, p, can as never)).toBe(key));
  it("menu close, provider and panel close", () => {
    for (const w of ["stop", "cancel", "close"]) expect(MENU_CLOSE.test(norm(w))).toBe(true);
    expect(SPOKEN_PROVIDER.exec(norm("use Codex"))?.[1]).toBe("codex");
    expect(isPanelClose("close the panel")).toBe(true);
  });

  it.each([["yes", "yes"], ["yeah", "yes"], ["no", "no"], ["nope", "no"], ["yes to all", "all"], ["allow all", "all"], ["go", "yes"], ["cancel", "no"]])("answers: %s", (p, c) => {
    expect(typedHeard(p)?.confirm).toBe(c);
  });
  it("stop", () => expect(typedHeard("stop")?.stop).toBe(true));
});
