import { describe, expect, it } from "vitest";
import { en } from "../locales/en.js";
import { fr } from "../locales/fr.js";

const learnKeys = (dict: Record<string, string>) => Object.keys(dict).filter((k) => k.startsWith("learn.") || k.startsWith("brain.learn."));
const paramsOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("learn texts", () => {
  it("has learn keys in both languages, with the same keys and params", () => {
    expect(learnKeys(fr).length).toBeGreaterThan(60);
    expect(learnKeys(en).sort()).toEqual(learnKeys(fr).sort());
    for (const key of learnKeys(fr)) expect(paramsOf((en as Record<string, string>)[key]!), key).toEqual(paramsOf((fr as Record<string, string>)[key]!));
  });

  it("learn texts use tu, never vous", () => {
    for (const key of learnKeys(fr)) expect((fr as Record<string, string>)[key], key).not.toMatch(/\bvous\b|\bvotre\b|\bvos\b/i);
  });

  it("no quiz wording anywhere", () => {
    for (const dict of [fr, en] as Array<Record<string, string>>) {
      for (const key of learnKeys(dict)) {
        expect(`${key} ${dict[key]}`, key).not.toMatch(/quiz|devine|indice|guess|hint/i);
      }
    }
  });

  it("keeps the reference French wording", () => {
    expect(fr["learn.masked"]).toBe("ligne masquée");
    expect(fr["learn.lens"]).toBe("▶ Expliquer avec le Sage");
    expect(fr["learn.goal.ask"]).toBe("Que veux-tu construire ?");
  });
});
