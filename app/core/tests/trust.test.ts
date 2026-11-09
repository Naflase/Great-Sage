import { describe, expect, it } from "vitest";
import { asksUsualTask, detectTrust, effectiveGrants, repeatedTask } from "../trust.js";
import { EMPTY_JOURNAL, MASKED_COMMAND, addEntry } from "../journal.js";
import { EMPTY_SUGGESTIONS, observe } from "../suggestions.js";
import type { Ability } from "../catalogue.js";

const at = (day: number, h = 10) => new Date(2026, 8, day, h);
const none = new Set<Ability>();
const obsOf = (answers: Array<[number, boolean]>) => {
  let o = EMPTY_SUGGESTIONS;
  for (const [d, ok] of answers) o = observe(o, { confirmation: ok }, at(d));
  return o.observations;
};
const refusals = (n: number) => obsOf(Array.from({ length: n }, (_, i) => [20 + (i % 2), false] as [number, boolean]));

describe("detectTrust: Discernement", () => {
  const can = new Set<Ability>(["discernement"]);
  it("proposes the level below after 5 refusals", () => {
    const f = detectTrust(refusals(5), at(22), { confirmation: "auto" }, can);
    expect(f).toEqual([expect.objectContaining({ famille: "reglage", action: { type: "confirmation", niveau: "risque" } })]);
    expect(f[0].cle).toMatch(/^confirmation:risque:\d{4}-W\d{2}$/);
    const g = detectTrust(refusals(5), at(22), { confirmation: "risque" }, can);
    expect(g[0].action).toEqual({ type: "confirmation", niveau: "toujours" });
  });
  it("does nothing with 4 refusals, at level toujours, or without the skill", () => {
    expect(detectTrust(refusals(4), at(22), { confirmation: "auto" }, can)).toEqual([]);
    expect(detectTrust(refusals(5), at(22), { confirmation: "toujours" }, can)).toEqual([]);
    expect(detectTrust(refusals(5), at(22), { confirmation: "auto" }, none)).toEqual([]);
  });
  it("ignores refusals older than 14 days", () => {
    expect(detectTrust(refusals(5), new Date(2026, 9, 10), { confirmation: "auto" }, can)).toEqual([]);
  });
  it("key changes with the ISO week", () => {
    const a = detectTrust(refusals(5), at(22), { confirmation: "auto" }, can)[0].cle;
    const b = detectTrust(refusals(5), at(30), { confirmation: "auto" }, can);
    expect(a).not.toBe(b[0]?.cle);
  });
});

describe("detectTrust: Proposer auto", () => {
  const can = new Set<Ability>(["proposer-auto"]);
  const oks = (n: number) => obsOf(Array.from({ length: n }, (_, i) => [15 + (i % 7), true] as [number, boolean]));
  it("proposes auto after 50 oks and no refusal at level risque", () => {
    expect(detectTrust(oks(50), at(22), { confirmation: "risque" }, can)).toEqual([
      expect.objectContaining({ cle: "confirmation:auto", action: { type: "confirmation", niveau: "auto" } })]);
  });
  it("not with 49 oks, a refusal, another level, or without the skill", () => {
    expect(detectTrust(oks(49), at(22), { confirmation: "risque" }, can)).toEqual([]);
    const withRefusal = obsOf([...Array.from({ length: 50 }, () => [20, true] as [number, boolean]), [21, false]]);
    expect(detectTrust(withRefusal, at(22), { confirmation: "risque" }, can)).toEqual([]);
    expect(detectTrust(oks(50), at(22), { confirmation: "toujours" }, can)).toEqual([]);
    expect(detectTrust(oks(50), at(22), { confirmation: "risque" }, none)).toEqual([]);
  });
});

describe("effectiveGrants", () => {
  const all = { webSearch: true, webFetch: true, subagents: true };
  it("everything off without the skills", () => {
    expect(effectiveGrants(all, new Set())).toEqual({ webSearch: false, webFetch: false, subagents: false });
  });
  it("each skill opens its own grant, and settings still gate", () => {
    expect(effectiveGrants(all, new Set<Ability>(["recherche-libre"]))).toEqual({ webSearch: true, webFetch: false, subagents: false });
    expect(effectiveGrants(all, new Set<Ability>(["lecture-web-libre"])).webFetch).toBe(true);
    expect(effectiveGrants(all, new Set<Ability>(["sous-agents"])).subagents).toBe(true);
    expect(effectiveGrants({ webSearch: false, webFetch: false, subagents: false }, new Set<Ability>(["recherche-libre"])).webSearch).toBe(false);
  });
});

describe("repeatedTask", () => {
  const task = (j: typeof EMPTY_JOURNAL, texte: string, d: number, extra: object = {}) =>
    addEntry(j, { type: "tache", texte, issue: "reussie", toutAccepte: true, ...extra }, at(d));
  it("true after 3 successful all-accepted runs in 14 days, case/accents-insensitive", () => {
    let j = EMPTY_JOURNAL;
    j = task(j, "Range le dossier", 20); j = task(j, "range le dossier", 21);
    expect(repeatedTask(j, "range le dossier", at(22))).toBe(false);
    j = task(j, "RANGE le dossier", 22);
    expect(repeatedTask(j, "Range le dossier", at(23))).toBe(true);
    expect(repeatedTask(j, "autre chose", at(23))).toBe(false);
  });
  it("needs toutAccepte, success and the window", () => {
    let j = EMPTY_JOURNAL;
    j = task(j, "a b c", 20, { toutAccepte: undefined }); j = task(j, "a b c", 21, { issue: "echouee" }); j = task(j, "a b c", 22);
    expect(repeatedTask(j, "a b c", at(23))).toBe(false);
    let k = EMPTY_JOURNAL;
    for (const d of [1, 2, 3]) k = task(k, "vieux", d);
    expect(repeatedTask(k, "vieux", at(25))).toBe(false);
  });
  it("a masked command is never repeated", () => {
    let j = EMPTY_JOURNAL;
    for (const d of [20, 21, 22]) j = task(j, "mot de passe: hunter2 secret", d);
    expect(repeatedTask(j, MASKED_COMMAND, at(23))).toBe(false);
    expect(repeatedTask(j, "mot de passe: hunter2 secret", at(23))).toBe(false);
  });
});

describe("asksUsualTask (Lien de confiance)", () => {
  const ordinary = { auto: true };
  it("asks before the first ordinary question of a usual task", () => {
    expect(asksUsualTask(ordinary, { acceptAll: false, usual: "due" }, false)).toBe(true);
  });
  it("never for a dangerous question, after « tout accepter », for a task that is not usual, or once answered", () => {
    expect(asksUsualTask({ auto: false }, { acceptAll: false, usual: "due" }, false)).toBe(false);
    expect(asksUsualTask({}, { acceptAll: false, usual: "due" }, false)).toBe(false);
    expect(asksUsualTask(ordinary, { acceptAll: true, usual: "due" }, false)).toBe(false);
    expect(asksUsualTask(ordinary, { acceptAll: false }, false)).toBe(false);
    expect(asksUsualTask(ordinary, { acceptAll: false, usual: "answered" }, false)).toBe(false);
  });
  it("asks again only when the earlier question is no longer shown (a video put it aside unanswered)", () => {
    expect(asksUsualTask(ordinary, { acceptAll: false, usual: "asked" }, true)).toBe(false);
    expect(asksUsualTask(ordinary, { acceptAll: false, usual: "asked" }, false)).toBe(true);
  });
});
