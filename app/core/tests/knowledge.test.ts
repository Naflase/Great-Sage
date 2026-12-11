import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { recordHabit } from "../habits.js";
import { MAX_LECONS, forgetAll, forgetClosest, forgetItem, forgetLesson, learnFrom, memoryContext, memoryView, undoLearning } from "../knowledge.js";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";

const NOW = "2026-09-27T10:00:00.000Z";
const P = "/Users/me/projet";
const learned = (over: object = {}) => ({ faits: [], projet: null, lecon: null, ...over });

describe("learnFrom", () => {
  it("keeps as many facts and lessons as the skills allow", () => {
    const prefs = Array.from({ length: 150 }, (_, i) => ({ texte: `fait automatique ${i} unique${i}`, date: "0", origine: "auto" as const }));
    const growth: GrowthData = { ...EMPTY_GROWTH, preferences: prefs };
    const mem: MemoryData = { ...EMPTY_MEMORY, lecons: Array.from({ length: 50 }, (_, i) => ({ texte: `leçon ${i} unique${i}`, projet: P, date: "0" })) };
    const raw = learned({ faits: ["tu aimes le Rust"], lecon: "tester avant de pousser" });
    const base = learnFrom(mem, growth, raw, P, 1e9, NOW);
    expect([base.gain.data.preferences.length, base.memory.lecons.length]).toEqual([100, 50]);
    const more = learnFrom(mem, growth, raw, P, 1e9, NOW, { faits: 150, lecons: 200 });
    expect([more.gain.data.preferences.length, more.memory.lecons.length]).toEqual([150, 51]);
  });

  it("retains a dictated project preference's slot for newly learned facts", () => {
    const dictated = Array.from({ length: 110 }, (_, i) => ({ texte: `préférence ${i}`, date: "0" }));
    const r = learnFrom(EMPTY_MEMORY, { ...EMPTY_GROWTH, preferences: dictated },
      learned({ faits: ["tu aimes Rust"] }), P, 100_000, NOW);
    expect(r.record?.faits).toEqual(["tu aimes Rust"]);
    expect(r.gain.data.preferences).toHaveLength(111);
    expect(r.gain.data.preferences.at(-1)).toMatchObject({ texte: "tu aimes Rust", origine: "auto" });
  });

  it("keeps dictated preferences even when the lowered facts limit is smaller than their count", () => {
    const dictated = [{ texte: "je préfère les réponses courtes", date: "0" }, { texte: "mes tests utilisent vitest", date: "1" }];
    const growth: GrowthData = { ...EMPTY_GROWTH, preferences: [dictated[0], { texte: "tu utilises Rust", date: "0", origine: "auto" }, dictated[1]] };
    const r = learnFrom(EMPTY_MEMORY, growth, learned({ faits: ["tu aimes Python"] }), P, 1e9, NOW, { faits: 1, lecons: 50 });
    expect(r.record?.faits).toEqual(["tu aimes Python"]);
    expect(r.gain.data.preferences).toEqual([...dictated, { texte: "tu aimes Python", date: NOW, origine: "auto" }]);
    expect(growth.preferences).toHaveLength(3);
  });

  it("keeps facts, lesson and project summary, earning points for facts and lessons", () => {
    const r = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" }), P, 100_000, NOW);
    expect(r.gain.data.preferences).toEqual([{ texte: "tu travailles en TypeScript", date: NOW, origine: "auto" }]);
    expect(r.gain.data.points).toBe(40);
    expect(r.memory.lecons).toEqual([{ texte: "utiliser pnpm test", projet: P, date: NOW }]);
    expect(r.memory.projets[P]).toEqual({ resume: "Projet Node.", maj: NOW });
    expect(r.record).toEqual({ faits: ["tu travailles en TypeScript"], lecon: "utiliser pnpm test", projet: { dir: P, before: null } });
  });

  it("learns nothing from an empty or filtered-out section", () => {
    const r = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ faits: ["le mot de passe est hunter2"] }), P, 100_000, NOW);
    expect(r.record).toBeNull();
    expect(r.gain.data).toBe(EMPTY_GROWTH);
    expect(r.memory).toBe(EMPTY_MEMORY);
  });

  it("keeps at most 50 lessons and 100 auto facts, dropping the oldest auto facts first", () => {
    let mem: MemoryData = EMPTY_MEMORY;
    let growth: GrowthData = { ...EMPTY_GROWTH, preferences: [{ texte: "dicté", date: "0" }] };
    for (let i = 0; i < 120; i++) {
      const r = learnFrom(mem, growth, learned({ faits: [`fait numero ${i} unique${i}`], lecon: `lecon numero ${i} unique${i}` }), P, 1e9, NOW);
      mem = r.memory;
      growth = r.gain.data;
    }
    expect(mem.lecons).toHaveLength(MAX_LECONS);
    expect(growth.preferences).toHaveLength(101);
    expect(growth.preferences[0].texte).toBe("dicté"); // dictated preferences are kept
  });
});

describe("undo, forget and context", () => {
  it("undoLearning removes what was just learned and restores the previous project summary", () => {
    const first = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ projet: "Ancien résumé." }), P, 100_000, NOW);
    const second = learnFrom(first.memory, first.gain.data, learned({ faits: ["tu aimes Rust"], projet: "Nouveau résumé.", lecon: "tester avant" }), P, 100_000, NOW);
    const back = undoLearning(second.memory, second.gain.data, second.record!);
    expect(back.growth.preferences).toEqual([]);
    expect(back.memory.lecons).toEqual([]);
    expect(back.memory.projets[P].resume).toBe("Ancien résumé.");
    const none = undoLearning(first.memory, first.gain.data, first.record!);
    expect(none.memory.projets[P]).toBeUndefined();
  });

  it("undoLearning restores a project's original modification date after it was forgotten", () => {
    const earlier = { resume: "Ancien résumé.", maj: "2026-09-20T10:00:00.000Z" };
    const mem = { ...EMPTY_MEMORY, projets: { [P]: earlier } };
    const learnedProject = learnFrom(mem, EMPTY_GROWTH, learned({ projet: "Nouveau résumé." }), P, 100_000, NOW);
    const forgotten = forgetItem(learnedProject.memory, learnedProject.gain.data, "projet", P);
    const restored = undoLearning(forgotten.memory, forgotten.growth, learnedProject.record!);
    expect(restored.memory.projets[P]).toEqual(earlier);
  });

  it("« oublie ça » also takes back a fact that ended with a period", () => {
    const r = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ faits: ["L'utilisateur préfère pnpm."] }), P, 100_000, NOW);
    expect(r.record!.faits).toEqual(["L'utilisateur préfère pnpm"]);
    expect(undoLearning(r.memory, r.gain.data, r.record!).growth.preferences).toEqual([]);
  });

  it("forgetClosest picks the best match among facts and lessons, and needs a real match", () => {
    const growth: GrowthData = { ...EMPTY_GROWTH, preferences: [{ texte: "L'utilisateur lance les tests avec vitest", date: "d", origine: "auto" }] };
    const mem = { ...EMPTY_MEMORY, lecons: [{ texte: "lancer les tests avant de pousser", projet: null, date: "d" }] };
    const r = forgetClosest(mem, growth, "il faut lancer les tests avant de pousser");
    expect(r.removed).toBe("lancer les tests avant de pousser");
    expect(r.growth.preferences).toHaveLength(1); // the fact sharing only "tests" stays
    expect(r.memory.lecons).toEqual([]);
    const none = forgetClosest(mem, growth, "les tests");
    expect(none.removed).toBeNull();
  });

  it("forgetLesson removes the closest lesson", () => {
    const mem = { ...EMPTY_MEMORY, lecons: [{ texte: "utiliser pnpm pour les tests", projet: null, date: "d" }, { texte: "ne pas modifier .env", projet: null, date: "d" }] };
    const r = forgetLesson(mem, "que les tests se lancent avec pnpm");
    expect(r.removed).toBe("utiliser pnpm pour les tests");
    expect(r.memory.lecons.map((l) => l.texte)).toEqual(["ne pas modifier .env"]);
    expect(forgetLesson(mem, "rien à voir").removed).toBeNull();
  });

  it("gives Claude the current project's summary, its lessons first, and the strongest habits", () => {
    let habitudes = {};
    for (const d of [21, 22, 23]) habitudes = recordHabit(habitudes, "app:Discord", "Discord", new Date(2026, 8, d, 9));
    const mem: MemoryData = {
      version: 1, projets: { [P]: { resume: "Projet Node.", maj: "d" }, "/autre": { resume: "Autre.", maj: "d" } },
      lecons: [{ texte: "générale", projet: null, date: "1" }, { texte: "autre projet", projet: "/autre", date: "2" }, { texte: "d'ici", projet: P, date: "3" }],
      habitudes,
    };
    expect(memoryContext(mem, P, new Date(2026, 8, 23, 12))).toEqual({
      projet: "Projet Node.", lecons: ["d'ici", "générale"], habitudes: ["Discord · le matin · en semaine (3 fois en 14 jours)"],
    });
    expect(memoryContext(EMPTY_MEMORY, P, new Date())).toEqual({ lecons: [], habitudes: [] });
  });
});

describe("memory window", () => {
  const growth: GrowthData = { ...EMPTY_GROWTH, preferences: [{ texte: "dicté", date: "d" }, { texte: "appris", date: "d", origine: "auto" }] };
  const mem: MemoryData = { ...EMPTY_MEMORY, projets: { [P]: { resume: "R", maj: "d" } }, lecons: [{ texte: "L", projet: P, date: "d" }] };

  it("lists facts (auto marked), projects, lessons and habits", () => {
    expect(memoryView(mem, growth, new Date())).toEqual({
      faits: [{ id: "dicté", texte: "dicté", auto: false }, { id: "appris", texte: "appris", auto: true }],
      projets: [{ id: P, resume: "R" }], lecons: [{ id: "L", texte: "L", projet: P }], habitudes: [],
    });
  });

  it("forgets one item or everything", () => {
    expect(forgetItem(mem, growth, "fait", "appris").growth.preferences.map((p) => p.texte)).toEqual(["dicté"]);
    expect(forgetItem(mem, growth, "projet", P).memory.projets).toEqual({});
    expect(forgetItem(mem, growth, "lecon", "L").memory.lecons).toEqual([]);
    expect(forgetItem(mem, growth, "lecon", "absent").memory).toBe(mem);
    const all = forgetAll(mem, growth);
    expect(all.memory).toEqual(EMPTY_MEMORY);
    expect(all.growth.preferences).toEqual([]);
    expect(all.growth.points).toBe(growth.points); // knowledge earned stays
  });
});

describe("contradictions", () => {
  const NOW = "2026-09-28T10:00:00.000Z";
  const raw = (faits: string[]) => ({ faits, projet: null, lecon: null });
  const withFacts = (prefs: GrowthData["preferences"]): GrowthData => ({ ...EMPTY_GROWTH, preferences: prefs });

  it("a fact noticed as the opposite of an older noticed fact replaces it", () => {
    const g = withFacts([{ texte: "utilise pnpm", date: "d", origine: "auto" }]);
    const r = learnFrom(EMPTY_MEMORY, g, raw(["n'utilise plus pnpm"]), "/p", 100_000, NOW);
    expect(r.gain.data.preferences.map((p) => p.texte)).toEqual(["n'utilise plus pnpm"]);
  });

  it("what the user dictated wins over an opposite fact Claude noticed", () => {
    const g = withFacts([{ texte: "utilise pnpm", date: "d" }]);
    const r = learnFrom(EMPTY_MEMORY, g, raw(["n'utilise plus pnpm"]), "/p", 100_000, NOW);
    expect(r.gain.data.preferences.map((p) => p.texte)).toEqual(["utilise pnpm"]);
  });

  it("« oublie que je n'utilise plus pnpm » forgets that fact, not its opposite", () => {
    const g = withFacts([{ texte: "utilise pnpm", date: "d" }, { texte: "n'utilise plus pnpm", date: "d2" }]);
    const r = forgetClosest(EMPTY_MEMORY, g, "je n'utilise plus pnpm");
    expect(r.removed).toBe("n'utilise plus pnpm");
    expect(r.growth.preferences.map((p) => p.texte)).toEqual(["utilise pnpm"]);
  });
});
