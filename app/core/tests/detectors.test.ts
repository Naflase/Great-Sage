import { describe, expect, it } from "vitest";
import { detectCode, detectFailures, detectSelf, variantFrom } from "../detectors.js";
import { EMPTY_JOURNAL, addEntry } from "../journal.js";
import { EMPTY_SUGGESTIONS, observe } from "../suggestions.js";

const at = (day: number, h = 10) => new Date(2026, 8, day, h);
const current = { silenceMs: 700, confirmation: "toujours" as const, variants: [] as string[] };

describe("variantFrom", () => {
  it("keeps the words said before the command that was then repeated with the right name", () => {
    expect(variantFrom("De Vansage, lance YouTube.", "lance YouTube")).toBe("de vansage");
    expect(variantFrom("lance YouTube", "lance YouTube")).toBeNull(); // nothing before
    expect(variantFrom("le lance YouTube", "lance YouTube")).toBeNull(); // too short
    expect(variantFrom("stop sage lance YouTube", "lance YouTube")).toBeNull(); // never « stop »
    expect(variantFrom("un deux trois quatre cinq lance YouTube", "lance YouTube")).toBeNull(); // too long
    expect(variantFrom("ouvre Discord", "lance YouTube")).toBeNull();
  });
});

describe("detectSelf", () => {
  it("a skill lowers the hearings needed before a variant is proposed", () => {
    let o = EMPTY_SUGGESTIONS;
    for (const d of [21, 22]) o = observe(o, { variante: "de vansage" }, at(d));
    expect(detectSelf(o.observations, at(22), current)).toEqual([]);
    expect(detectSelf(o.observations, at(22), { ...current, seuilVariante: 2 })).toEqual([expect.objectContaining({ cle: "variante:de vansage" })]);
  });

  it("a mis-hearing seen 3 times becomes a variant suggestion", () => {
    let o = EMPTY_SUGGESTIONS;
    for (const d of [20, 21, 22]) o = observe(o, { variante: "de vansage" }, at(d));
    const found = detectSelf(o.observations, at(22), current);
    expect(found).toEqual([expect.objectContaining({ cle: "variante:de vansage", famille: "reglage", action: { type: "variante", texte: "de vansage" } })]);
    expect(detectSelf(o.observations, at(22), { ...current, variants: ["de vansage"] })).toEqual([]);
  });

  it("3 cut sentences in 7 days suggest a longer silence, up to 1.2 s", () => {
    let o = EMPTY_SUGGESTIONS;
    for (const d of [24, 25, 26]) o = observe(o, { coupure: true }, at(d));
    expect(detectSelf(o.observations, at(26), current)).toEqual([expect.objectContaining({ cle: "silence:850", action: { type: "silence", ms: 850 } })]);
    expect(detectSelf(o.observations, at(26), { ...current, silenceMs: 1200 })).toEqual([]);
  });

  it("20 accepted file edits and no refusal suggest confirming only risky actions", () => {
    let o = EMPTY_SUGGESTIONS;
    for (let i = 0; i < 20; i++) o = observe(o, { confirmation: true }, at(20 + (i % 5)));
    expect(detectSelf(o.observations, at(25), current).map((x) => x.cle)).toEqual(["confirmation:risque"]);
    expect(detectSelf(observe(o, { confirmation: false }, at(25)).observations, at(25), current)).toEqual([]);
    expect(detectSelf(o.observations, at(25), { ...current, confirmation: "risque" })).toEqual([]);
  });
});

describe("detectFailures", () => {
  it("the same request failing 3 times over 2 days suggests looking for the cause", () => {
    let j = EMPTY_JOURNAL;
    for (const [d, h] of [[25, 9], [25, 15], [26, 10]]) j = addEntry(j, { type: "tache", texte: "Lance les tests.", issue: "echouee" }, at(d, h));
    expect(detectFailures(j, at(26, 12))).toEqual([expect.objectContaining({ cle: "cause:lance les tests", famille: "projet",
      action: { type: "cause", commande: "Lance les tests." } })]);
    let sameDay = EMPTY_JOURNAL;
    for (const h of [9, 10, 11]) sameDay = addEntry(sameDay, { type: "tache", texte: "x", issue: "echouee" }, at(26, h));
    expect(detectFailures(sameDay, at(26, 12))).toEqual([]);
  });
});

describe("detectCode", () => {
  it("open backlog lines and errors repeated 3 times become code ideas", () => {
    const backlog = "# Améliorations\n- [ ] La remarque « échecs » ignore les commandes longues\n- [x] déjà fait\n";
    const log = ["[voice] prêt", "Error: ENOENT data/x.json", "Error: ENOENT data/x.json", "Error: ENOENT data/x.json", "Error: autre"].join("\n");
    const found = detectCode(backlog, log);
    expect(found.map((f) => [f.cle, f.action])).toEqual([
      ["code:backlog:la remarque echecs ignore les commandes longues", { type: "code", source: "backlog", ligne: "La remarque « échecs » ignore les commandes longues" }],
      ["code:log:error enoent data x json", { type: "code", source: "log", ligne: "Error: ENOENT data/x.json" }],
    ]);
    expect(detectCode(null, null)).toEqual([]);
  });
});

describe("variant review fix", () => {
  it("common filler words never become a variant of the name", () => {
    for (const p of ["bon", "alors", "donc voila", "oui merci", "euh bon"]) expect(variantFrom(`${p} lance YouTube`, "lance YouTube"), p).toBeNull();
    expect(variantFrom("de Vansage lance YouTube", "lance YouTube")).toBe("de vansage");
  });
});


it("skips masked failures including hand-edited secrets", () => {
  let j = structuredClone(EMPTY_JOURNAL);
  for (const [d, texte] of [[25, "mot de passe alpha2"], [25, "(commande masquée)"], [26, "mot de passe hunter2"]] as const) j = addEntry(j, { type: "tache", issue: "echouee", texte }, at(d));
  const found = detectFailures(j, at(26));
  expect(found).toEqual([]);
  expect(JSON.stringify(found)).not.toContain("hunter2");
});

it.each([
  ["dé vansage", "de vansage"], ["Dé-Vansage", "de vansage"],
  ["DEVANSAGE", "devansage"], ["  Dé -- Vansage  ", "de vansage"],
  ["De\u0301 Vansage", "de vansage"],
  ["Gréat-Sâge", "great sage"], ["Gre\u0301at Sage", "great sage"],
])("normalizes the shared voice sample %s", (variant, expected) => {
  expect(variantFrom(`${variant}, crée ÉTÉ — déjà !`, "crée ÉTÉ — déjà !")).toBe(expected);
});
