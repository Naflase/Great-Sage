import { describe, expect, it } from "vitest";
import { SPOKEN_PROVIDER, menuKey, spokenGrant } from "../menu.js";

describe("provider menu words", () => {
  it.each([
    ["fournisseur", "fournisseur"],
    ["provider", "fournisseur"],
    ["Fournisseur.", "fournisseur"],
  ])("recognizes %s", (phrase, key) => {
    expect(menuKey("main", phrase)).toBe(key);
  });

  // « utilise X » / « use X » sets X: the orchestrator intercepts it before the menu (a menu key would toggle instead)
  it.each(["utilise Claude", "utilise Codex", "use Codex", "use Claude"])(
    "leaves the named provider phrase to the orchestrator: %s",
    (phrase) => expect(menuKey("main", phrase)).toBeNull(),
  );

  it("one spoken provider pattern, named provider captured", () => {
    expect(SPOKEN_PROVIDER.exec("utilise codex")?.[1]).toBe("codex");
    expect(SPOKEN_PROVIDER.exec("use claude")?.[1]).toBe("claude");
    expect(SPOKEN_PROVIDER.exec("use claude !  ")?.[1]).toBe("claude");
    expect(SPOKEN_PROVIDER.exec("use claude ! x")).toBeNull();
    expect(SPOKEN_PROVIDER.test("utilise codex pour corriger ce bug")).toBe(false);
  });

  it("answers at once on a long run of spaces (CodeQL js/polynomial-redos)", () => {
    const start = performance.now();
    expect(SPOKEN_PROVIDER.exec(`use codex${" ".repeat(50_000)}x`)).toBeNull();
    expect(performance.now() - start).toBeLessThan(100);
  });

  it.each(["utilise Codex pour corriger ce bug", "use Claude to explain this"])(
    "does not treat a task request as the provider menu command: %s",
    (phrase) => expect(menuKey("main", phrase)).toBeNull(),
  );
});

describe("trust page (plan 20, lot C)", () => {
  const search = new Set(["recherche-libre"] as const);
  const all = new Set(["recherche-libre", "lecture-web-libre", "sous-agents"] as const);

  it("no « confiance » entry without one of the three skills", () => {
    expect(menuKey("main", "confiance")).toBeNull();
    expect(menuKey("main", "trust", new Set(["discernement"]))).toBeNull();
  });

  it.each([["recherche-libre"], ["lecture-web-libre"], ["sous-agents"]] as const)("the entry exists with %s alone", (ability) => {
    expect(menuKey("main", "confiance", new Set([ability]))).toBe("confiance");
    expect(menuKey("main", "trust", new Set([ability]))).toBe("confiance");
  });

  it("each switch needs its own skill", () => {
    expect(menuKey("confiance", "recherche libre", search)).toBe("rechercheLibre");
    expect(menuKey("confiance", "free search", search)).toBe("rechercheLibre");
    expect(menuKey("confiance", "lecture web", search)).toBeNull();
    expect(menuKey("confiance", "sous-agents", search)).toBeNull();
    expect(menuKey("confiance", "lecture web libre", all)).toBe("lectureWebLibre");
    expect(menuKey("confiance", "page reading", all)).toBe("lectureWebLibre");
    expect(menuKey("confiance", "sous-agents", all)).toBe("sousAgents");
    expect(menuKey("confiance", "subagents", all)).toBe("sousAgents");
    expect(menuKey("confiance", "retour", all)).toBe("retour");
  });

  it.each([
    ["active la recherche libre", "webSearch", true], ["Désactive la recherche libre.", "webSearch", false],
    ["enable free search", "webSearch", true], ["disable free search", "webSearch", false],
    ["active la lecture web libre", "webFetch", true], ["turn off free web reading", "webFetch", false],
    ["active les sous-agents", "subagents", true], ["désactive les sous agents", "subagents", false], ["enable subagents", "subagents", true],
  ] as const)("%s → %s %s", (phrase, key, on) => {
    expect(spokenGrant(phrase, all)).toEqual({ key, on });
  });

  it.each([
    "coupe la recherche libre", "couper la recherche libre", "arrête la recherche libre", "arreter la recherche libre",
    "enlève la recherche libre", "retire la recherche libre", "éteins la recherche libre",
    "switch off free search", "stop free search", "turn off free search", "disable free search",
  ])("« %s » turns the switch off", (phrase) => {
    expect(spokenGrant(phrase, all)).toEqual({ key: "webSearch", on: false });
  });

  it.each(["switch on free search", "allume la recherche libre"])("« %s » turns the switch on", (phrase) => {
    expect(spokenGrant(phrase, all)).toEqual({ key: "webSearch", on: true });
  });

  it.each(["coupe la recherche libre s'il te plaît", "arrête la recherche", "stop the search please", "non pas la recherche",
    "désactive les sous-agents maintenant", "turn off page reading now"])(
    "a negative phrase on the page never toggles a switch: %s", (phrase) => {
      expect(menuKey("confiance", phrase, all)).toBeNull();
    });

  it("a switch phrase counts only with its skill and as the whole phrase", () => {
    expect(spokenGrant("active la recherche libre", new Set())).toBeNull();
    expect(spokenGrant("active les sous-agents", search)).toBeNull();
    expect(spokenGrant("active la recherche libre sur les chats", all)).toBeNull();
    expect(spokenGrant("cherche des chats", all)).toBeNull();
  });
});
