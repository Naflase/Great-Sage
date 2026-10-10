import { describe, expect, it } from "vitest";
import { BASE_BONUSES, BONUS_KEYS, bonuses } from "../bonuses.js";
import { CATALOGUE } from "../catalogue.js";
import { EMPTY_GROWTH, type GrowthData, record } from "../growth.js";

const NOW = "2026-09-28T12:00:00.000Z";
const having = (...ids: string[]): GrowthData => ({ ...EMPTY_GROWTH, competences: ids.map((id) => ({ id, date: NOW })) });

describe("bonuses (spec §4)", () => {
  it("are the base values when no skill raises them", () => {
    expect(bonuses(EMPTY_GROWTH)).toEqual({ faits: 100, lecons: 50, tentatives: 3, etapes: 1, continuer: 1, conversation: 1, points: 1,
      variantes: 3, reprisesReseau: 0, annonce: 1, sousTitres: 1 });
  });

  it("take the strongest value of each parameter, never the sum", () => {
    expect(bonuses(having("memoire-etendue", "palais-memoire"))).toMatchObject({ faits: 250, lecons: 200 });
    expect(bonuses(having("indomptable", "annulation-echec")).tentatives).toBe(4);
    expect(bonuses(having("indomptable", "inalterable")).tentatives).toBe(5);
    expect(bonuses(having("resistance-delais", "concentration")).continuer).toBe(2);
    expect(bonuses(having("expert", "volonte-acier")).points).toBe(1.25);
    expect(bonuses(having("ecoute-parfaite", "resistance-confusion")).variantes).toBe(2);
    expect(bonuses(having("resistance-reseau", "annulation-reseau")).reprisesReseau).toBe(2);
  });

  it("an absorbed skill still gives its bonus (its effects are included in the new one)", () => {
    expect(bonuses({ ...EMPTY_GROWTH, competences: [{ id: "expert", date: NOW, remplacee: "volonte-acier" }] }).points).toBe(1.1);
  });

  it("raise growth points", () => {
    const task = { type: "task" as const, mode: "analyse" as const, success: true, files: [] };
    expect(record(having("expert"), task, 1e9, NOW).data.points).toBe(11);
    expect(record(EMPTY_GROWTH, task, 1e9, NOW).data.points).toBe(10);
  });

  it("are a closed list of numbers: no skill can touch the confirmation policy", () => {
    expect([...BONUS_KEYS].sort()).toEqual(["annonce", "continuer", "conversation", "etapes", "faits", "lecons", "points", "reprisesReseau", "sousTitres",
      "tentatives", "variantes"]);
    for (const s of CATALOGUE) for (const k of Object.keys(s.effet.bonus ?? {})) expect(BONUS_KEYS, `${s.id}.${k}`).toContain(k);
    const b = bonuses(having(...CATALOGUE.map((s) => s.id)));
    expect(Object.keys(b).sort()).toEqual([...BONUS_KEYS].sort());
    expect(Object.values(b).every((v) => typeof v === "number" && Number.isFinite(v))).toBe(true);
    expect(BASE_BONUSES.tentatives).toBe(3);
  });
});
