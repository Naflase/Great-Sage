import { describe, expect, it } from "vitest";
import { awardBirthSkills, BIRTH_SKILLS, cleanName, type OnboardingParams } from "../onboarding.js";

const base: OnboardingParams = { durationMs: 100000, tranche: "matin", voiceFound: false, nameGiven: false, refreshes: 0, introSkipped: true };
const p = (o: Partial<OnboardingParams>): OnboardingParams => ({ ...base, ...o });

describe("awardBirthSkills", () => {
  const cases: [string, Partial<OnboardingParams>, string[]][] = [
    ["minimum is duration plus moment", {}, ["eveil-mesure", "aube"]],
    ["89 999 ms is eclair", { durationMs: 89999 }, ["eveil-eclair", "aube"]],
    ["90 000 ms is mesure", { durationMs: 90000 }, ["eveil-mesure", "aube"]],
    ["239 999 ms is mesure", { durationMs: 239999 }, ["eveil-mesure", "aube"]],
    ["240 000 ms is still mesure (plus de 4 min)", { durationMs: 240000 }, ["eveil-mesure", "aube"]],
    ["240 001 ms is patient", { durationMs: 240001 }, ["eveil-patient", "aube"]],
    ["apresmidi", { tranche: "apresmidi" }, ["eveil-mesure", "plein-jour"]],
    ["soir", { tranche: "soir" }, ["eveil-mesure", "crepuscule"]],
    ["nuit", { tranche: "nuit" }, ["eveil-mesure", "nuit"]],
    ["voice only when found", { voiceFound: true }, ["eveil-mesure", "aube", "voix-choisie"]],
    ["name only when given", { nameGiven: true }, ["eveil-mesure", "aube", "nom-recu"]],
    ["one refresh gives nothing", { refreshes: 1 }, ["eveil-mesure", "aube"]],
    ["two refreshes give perseverance", { refreshes: 2 }, ["eveil-mesure", "aube", "perseverance"]],
    ["intro watched gives contemplation", { introSkipped: false }, ["eveil-mesure", "aube", "contemplation"]],
    ["every earned skill is returned, none truncated (6)", { voiceFound: true, nameGiven: true, refreshes: 3, introSkipped: false }, ["eveil-mesure", "aube", "voix-choisie", "nom-recu", "perseverance", "contemplation"]],
    ["max with everything stays in priority order", { durationMs: 1000, tranche: "nuit", voiceFound: true, nameGiven: true, refreshes: 5, introSkipped: false }, ["eveil-eclair", "nuit", "voix-choisie", "nom-recu", "perseverance", "contemplation"]],
  ];
  it.each(cases)("%s", (_n, o, expected) => {
    expect(awardBirthSkills(p(o))).toEqual(expected);
  });
  it("is deterministic", () => {
    const params = p({ voiceFound: true, refreshes: 2 });
    expect(awardBirthSkills(params)).toEqual(awardBirthSkills({ ...params }));
  });
  it("always returns 2 to 6 skills known to the table", () => {
    for (const d of [0, 90000, 300000]) for (const t of ["nuit", "matin", "apresmidi", "soir"] as const) for (const b of [false, true]) {
      const r = awardBirthSkills({ durationMs: d, tranche: t, voiceFound: b, nameGiven: b, refreshes: b ? 2 : 0, introSkipped: !b });
      expect(r.length).toBeGreaterThanOrEqual(2);
      expect(r.length).toBeLessThanOrEqual(6);
      for (const id of r) expect(BIRTH_SKILLS[id].kanji).toBeTruthy();
    }
  });
});

describe("BIRTH_SKILLS", () => {
  it("has the 11 awarded skills with kanji and names", () => {
    expect(Object.keys(BIRTH_SKILLS)).toHaveLength(11);
    expect(BIRTH_SKILLS["eveil-eclair"]).toMatchObject({ kanji: "電光覚醒", nom: "Éveil éclair" });
    expect(BIRTH_SKILLS["contemplation"]).toMatchObject({ kanji: "観照", nom: "Contemplation" });
  });
});

describe("cleanName", () => {
  it("rejects non-strings", () => {
    for (const v of [null, undefined, 42, {}, ["a"]]) expect(cleanName(v)).toBeNull();
  });
  it("rejects empty or blank", () => {
    expect(cleanName("")).toBeNull();
    expect(cleanName("   \t ")).toBeNull();
  });
  it("trims and collapses inner whitespace", () => {
    expect(cleanName("  Jean   Luc \n ")).toBe("Jean Luc");
  });
  it("strips C0 and C1 control characters", () => {
    expect(cleanName("A\u0000B\u0007C\u007fD\u0085E\u009fF")).toBe("ABCDEF");
    expect(cleanName("\u0001\u0002")).toBeNull();
  });
  it("strips bidi and line separators", () => {
    expect(cleanName("a\u200eb\u200fc\u2028d\u2029e\u202af\u202eg\u2066h\u2069i")).toBe("abcdefghi");
  });
  it("truncates to 40 characters", () => {
    expect(cleanName("x".repeat(41))).toBe("x".repeat(40));
  });
  it("keeps accents and Japanese", () => {
    expect(cleanName("Éloïse 賢者")).toBe("Éloïse 賢者");
  });
});
