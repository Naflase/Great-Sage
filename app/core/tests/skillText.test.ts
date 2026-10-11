import { afterEach, describe, expect, it } from "vitest";
import { CATALOGUE, MEASURE_LABELS, conditionText, displayName, obtentionText, skillById } from "../catalogue.js";
import { MESSAGES, setLanguage } from "../i18n.js";
import { findSkill } from "../skillKnowledge.js";
import { localizedSkillEffect, localizedSkillName, skillEffectIn, skillNameIn } from "../skillText.js";

afterEach(() => setLanguage("fr"));

/** English names legitimately equal to the French one (same word in both languages). */
const SAME = ["perception", "guide", "dialogue", "silence", "expert", "scribe", "clairvoyance", "raphael", "omniscience", "transmission", "naissance-contemplation"];

describe("skill names and effects, every catalogue id", () => {
  it("has a non-empty French and English name; effect when the catalogue has one", () => {
    for (const s of CATALOGUE) {
      const fr = skillNameIn(s.id, "fr"), en = skillNameIn(s.id, "en");
      expect(fr, s.id).toBeTruthy();
      expect(en, s.id).toBeTruthy();
      expect(fr, `${s.id} fr mirrors the catalogue`).toBe(s.nom);
      // a skill whose catalogue effect is empty has no key in either language (Croissance shows growth.title)
      expect(skillEffectIn(s.id, "fr") ?? "", s.id).toBe(s.effet.texte);
      if (s.effet.texte) expect(skillEffectIn(s.id, "en")?.trim(), s.id).toBeTruthy();
      else expect(skillEffectIn(s.id, "en"), s.id).toBeUndefined();
    }
  });
  it("English names are distinct from each other and differ from French for at least 80 % (identical ones are listed)", () => {
    const en = CATALOGUE.map((s) => skillNameIn(s.id, "en")!);
    expect(new Set(en.map((n) => n.toLowerCase())).size).toBe(en.length);
    const same = CATALOGUE.filter((s) => skillNameIn(s.id, "en") === s.nom).map((s) => s.id);
    expect(same.sort()).toEqual([...SAME].sort());
    expect(1 - same.length / CATALOGUE.length).toBeGreaterThanOrEqual(0.8);
  });
  it("every English effect is distinct from nothing and not a French leftover", () => {
    const french = /[àâçéèêëîïôùûüœ]|\b(?:le|la|les|des|une|plus|après)\b/i;
    for (const s of CATALOGUE) {
      const e = skillEffectIn(s.id, "en");
      if (e) expect(e, s.id).not.toMatch(french);
    }
  });
  it("English measure labels exist for all counters, plural and singular", () => {
    for (const m of Object.keys(MEASURE_LABELS)) {
      expect(MESSAGES.en[`skill.measure.${m}` as keyof typeof MESSAGES.en], m).toBeTruthy();
      expect(MESSAGES.en[`skill.measure1.${m}` as keyof typeof MESSAGES.en], m).toBeTruthy();
    }
  });
});

describe("display follows the active language", () => {
  it("names and effects", () => {
    expect(localizedSkillName("analyste")).toBe("Analyste");
    setLanguage("en");
    expect(localizedSkillName("analyste")).toBe("Analyst");
    expect(localizedSkillName("grand-sage")).toBe("Great Sage");
    expect(localizedSkillName("naissance-aube")).toBe("Born at Dawn");
    expect(localizedSkillName("em:3", "Mon nom")).toBe("Mon nom");
    expect(localizedSkillEffect("expert")).toBe("+10% growth points");
    expect(localizedSkillEffect("analyste")).toBe("");
    expect(displayName(skillById.get("resistance-reseau")!)).toBe("通信耐性 · Network Resistance");
    expect(displayName({ kanji: "熟練", nom: "Zone Foo" })).toBe("熟練 · Zone Foo");
  });
  it("conditions use localized names and counters", () => {
    setLanguage("en");
    expect(conditionText(skillById.get("analyse-rapide")!)).toBe("Analyst + 100 successful analyses");
    expect(conditionText(skillById.get("pensee-parallele")!)).toBe("Rapid Analysis + Precise Execution");
    expect(conditionText(skillById.get("reparateur")!)).toBe("1 improvement to its code accepted");
    expect(obtentionText({ type: "depart" })).toBe("from the start");
    expect(obtentionText({ type: "raphael" })).toBe("evolution of the Great Sage");
  });
  it("the voice finds a skill by its French or English name, whatever the language", () => {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      for (const s of CATALOGUE) {
        expect(findSkill(skillNameIn(s.id, "fr")!)?.id, `${lang} fr ${s.id}`).toBe(s.id);
        expect(findSkill(skillNameIn(s.id, "en")!)?.id, `${lang} en ${s.id}`).toBe(s.id);
      }
    }
  });
});
