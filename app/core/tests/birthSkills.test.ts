import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE_BONUSES, bonuses } from "../bonuses.js";
import { BIRTH_IDS, CATALOGUE, birthCatalogueId, skillById } from "../catalogue.js";
import { EMPTY_GROWTH, type GrowthData, grantBirthSkills, settleNow } from "../growth.js";
import { loadGrowth } from "../growthStore.js";
import { BIRTH_SKILLS, type BirthSkillId } from "../onboarding.js";
import { meets, newlyMet, owned } from "../obtention.js";
import { HERALD_MS, heraldMs } from "../ranks.js";
import { findSkill } from "../skillKnowledge.js";
import { abilities, activeThemes, captionMs, checkTheme } from "../themes.js";
import { COUNTER_KEYS } from "../skillTypes.js";

const NOW = "2026-10-11T09:00:00.000Z";
const LATER = "2026-10-12T09:00:00.000Z";
const birth = (...ids: BirthSkillId[]): GrowthData => grantBirthSkills(EMPTY_GROWTH, ids, NOW);

describe("birth skills — catalogue", () => {
  it("adds the 11 birth skills as n° 101 to 111, intrinsèques, kanji and name of BIRTH_SKILLS", () => {
    const born = CATALOGUE.filter((s) => s.obtention.type === "naissance");
    expect(born.map((s) => s.n)).toEqual(Array.from({ length: 11 }, (_, i) => 101 + i));
    expect(BIRTH_IDS).toEqual(Object.keys(BIRTH_SKILLS));
    for (const id of BIRTH_IDS) {
      const s = skillById.get(birthCatalogueId(id))!;
      expect(s, id).toBeDefined();
      expect([s.kanji, s.nom, s.rang]).toEqual([BIRTH_SKILLS[id].kanji, BIRTH_SKILLS[id].nom, "intrinseque"]);
    }
  });

  it("keeps ids and numbers unique (the birth ids never shadow « aube » or « perseverance »)", () => {
    expect(new Set(CATALOGUE.map((s) => s.id)).size).toBe(CATALOGUE.length);
    expect(new Set(CATALOGUE.map((s) => s.n)).size).toBe(CATALOGUE.length);
    expect(skillById.get("aube")?.n).toBe(18);
    expect(skillById.get("perseverance")?.n).toBe(29);
    expect(findSkill("Persévérance")?.id).toBe("perseverance"); // the name keeps pointing at the catalogue's n° 29
  });

  it("no counter, total or skill set ever reaches a birth skill", () => {
    const maxed: GrowthData = { ...EMPTY_GROWTH, evolution: NOW, compteurs: Object.fromEntries(COUNTER_KEYS.map((k) => [k, 1e9])) as GrowthData["compteurs"],
      competences: CATALOGUE.filter((s) => s.obtention.type !== "naissance").map((s) => ({ id: s.id, date: NOW })) };
    for (const s of CATALOGUE.filter((x) => x.obtention.type === "naissance")) expect(meets(s.obtention, maxed, owned(maxed)), s.id).toBe(false);
    expect(newlyMet(maxed).some((s) => s.obtention.type === "naissance")).toBe(false);
    expect(settleNow(EMPTY_GROWTH, 1e9, NOW).data.competences).toEqual([]);
  });
});

describe("grantBirthSkills", () => {
  it("records each skill with its date, without points nor journal", () => {
    const d = birth("eveil-mesure", "aube", "contemplation");
    expect(d.competences).toEqual(["eveil-mesure", "aube", "contemplation"].map((id) => ({ id: `naissance-${id}`, date: NOW })));
    expect([d.points, d.journal]).toEqual([0, []]);
  });

  it("is idempotent and never overwrites a date", () => {
    const d = birth("eveil-mesure", "aube");
    expect(grantBirthSkills(d, ["eveil-mesure", "aube"], LATER)).toBe(d);
    expect(grantBirthSkills(d, ["contemplation"], LATER).competences.map((c) => c.date)).toEqual([NOW, NOW, LATER]);
  });

  it("ignores unknown ids, catalogue ids that are not birth ones, and prototype keys", () => {
    const d = grantBirthSkills(EMPTY_GROWTH, ["raphael", "naissance-aube", "__proto__", "constructor", 42, null, "aube"] as never, NOW);
    expect(d.competences.map((c) => c.id)).toEqual(["naissance-aube"]);
    expect(grantBirthSkills(EMPTY_GROWTH, "aube" as never, NOW)).toBe(EMPTY_GROWTH);
  });

  it("accepts the 11 birth ids (a sixth earned skill is never lost), one per duration and moment group", () => {
    const all = Object.keys(BIRTH_SKILLS) as BirthSkillId[];
    expect(all).toHaveLength(11);
    const d = grantBirthSkills(EMPTY_GROWTH, all, NOW);
    expect(d.competences.map((c) => c.id)).toEqual(
      ["eveil-eclair", "aube", "voix-choisie", "nom-recu", "perseverance", "contemplation"].map((id) => `naissance-${id}`));
  });

  it("keeps one duration and one moment at most, the first one owned", () => {
    const d = grantBirthSkills(EMPTY_GROWTH, ["eveil-eclair", "eveil-patient", "aube", "nuit", "nom-recu"], NOW);
    expect(d.competences.map((c) => c.id)).toEqual(["naissance-eveil-eclair", "naissance-aube", "naissance-nom-recu"]);
    expect(grantBirthSkills(d, ["eveil-mesure", "crepuscule"], LATER)).toBe(d);
  });

  it("keeps everything else of the progression unchanged", () => {
    const before: GrowthData = { ...EMPTY_GROWTH, points: 420, evolution: NOW, competences: [{ id: "analyste", date: "2026-01-01" }] };
    const d = grantBirthSkills(before, ["perseverance"], NOW);
    expect({ ...d, competences: before.competences }).toEqual(before);
    expect(d.competences).toEqual([{ id: "analyste", date: "2026-01-01" }, { id: "naissance-perseverance", date: NOW }]);
  });

  it("an older croissance.json loads unchanged, and a granted one round-trips", () => {
    const path = join(mkdtempSync(join(tmpdir(), "birth-")), "croissance.json");
    const old = { version: 1, points: 7, journal: [], compteurs: {}, fichiers: [], competences: [{ id: "analyste", date: NOW }], preferences: [], raccourcis: {} };
    writeFileSync(path, JSON.stringify(old));
    const { data, warning } = loadGrowth(path);
    expect([warning, data.points, data.competences]).toEqual([null, 7, [{ id: "analyste", date: NOW }]]);
    writeFileSync(path, JSON.stringify(grantBirthSkills(data, ["nuit"], NOW)));
    expect(owned(loadGrowth(path).data).has("naissance-nuit")).toBe(true);
  });
});

describe("birth skills — effects, only when owned", () => {
  it("Éveil mesuré / patient raise the « continuer ? » delay; Nouvel essai gives 4 attempts", () => {
    expect(bonuses(EMPTY_GROWTH)).toEqual(BASE_BONUSES);
    expect(bonuses(birth("eveil-mesure")).continuer).toBe(1.25);
    expect(bonuses(birth("eveil-patient")).continuer).toBe(1.5);
    expect(bonuses(birth("perseverance")).tentatives).toBe(4);
    expect(bonuses(birth("aube")).tentatives).toBe(3);
  });

  it("Éveil éclair shortens the herald by 25 %", () => {
    expect(bonuses(EMPTY_GROWTH).annonce).toBe(1);
    expect(bonuses(birth("eveil-eclair")).annonce).toBe(0.75);
    expect(heraldMs("courante", bonuses(EMPTY_GROWTH).annonce)).toBe(HERALD_MS);
    expect(heraldMs("courante", bonuses(birth("eveil-eclair")).annonce)).toBe(HERALD_MS * 0.75);
  });

  it("Contemplation keeps a subtitle 30 % longer", () => {
    const fr = "x".repeat(100); // 6 000 ms of reading
    expect(captionMs(fr, bonuses(EMPTY_GROWTH).sousTitres)).toBe(6000);
    expect(captionMs(fr, bonuses(birth("contemplation")).sousTitres)).toBe(7800);
    expect(captionMs("court", 1)).toBe(2500);
  });

  it("each moment unlocks its theme; Voix choisie and Nom reçu are abilities", () => {
    expect(activeThemes(owned(EMPTY_GROWTH))).toEqual([]);
    expect(activeThemes(owned(birth("crepuscule")))).toEqual(["crepuscule"]);
    expect(activeThemes(owned(grantBirthSkills(birth("aube"), ["nuit"], NOW)))).toEqual(["aube"]); // one moment only
    expect(activeThemes(new Set(BIRTH_IDS.map(birthCatalogueId)))).toEqual(["aube", "plein-jour", "crepuscule", "nuit"]);
    expect([...abilities(owned(EMPTY_GROWTH))]).toEqual([]);
    expect([...abilities(owned(birth("voix-choisie", "nom-recu")))].sort()).toEqual(["nom-dit", "reglages-voix"]);
  });

  it("refuses a theme that is not unlocked; the default one is always allowed", () => {
    const has = owned(birth("nuit"));
    expect(checkTheme("nuit", has)).toBe("nuit");
    expect(checkTheme("defaut", has)).toBe("defaut");
    expect(checkTheme("aube", has)).toBeNull();
    expect(checkTheme("nuit", owned(EMPTY_GROWTH))).toBeNull();
    for (const bad of ["or", "__proto__", "", 3, null, undefined]) expect(checkTheme(bad, has)).toBeNull();
  });
});
