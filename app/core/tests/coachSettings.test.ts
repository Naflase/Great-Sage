import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadAppSettings, saveCoachActif, saveCoachFunction, saveCoachPersonnel, saveCoachPosition } from "../appSettings.js";
import { COACH_AVAILABLE, COACH_DEFAULTS, COACH_FUNCTIONS, WITHDRAWN, effective, listedFunctions, readCoach, type CoachFunction, type CoachSettings } from "../coach/settings.js";

function settingsPath(data?: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), "sage-coach-")), "settings.json");
  if (data !== undefined) writeFileSync(p, JSON.stringify(data));
  return p;
}
const all = Object.keys(COACH_FUNCTIONS) as CoachFunction[];
const on = (over: Partial<CoachSettings> = {}): CoachSettings => ({ ...COACH_DEFAULTS, actif: true, ...over });
/** The withdrawn set injected where a test is about a function that is itself withdrawn in the shipped app (profils). */
const NONE: ReadonlySet<CoachFunction> = new Set();

it("no file: the coach is off, the personal level is off, every function is on", () => {
  const c = loadAppSettings(settingsPath()).coach;
  expect(c).toEqual(COACH_DEFAULTS);
  expect(c.actif).toBe(false);
  expect(c.personnel).toBe(false);
  expect(all).toHaveLength(10);
  expect(all.every((k) => c.fonctions[k] === true)).toBe(true);
});

it("personnel without personnelAverti stays off; with both it is on", () => {
  expect(readCoach({ personnel: true }).personnel).toBe(false);
  expect(readCoach({ personnel: true, personnelAverti: false }).personnel).toBe(false);
  expect(readCoach({ personnelAverti: true }).personnel).toBe(false);
  expect(readCoach({ personnel: true, personnelAverti: true }).personnel).toBe(true);
});

it("saveCoachPersonnel(true) writes both flags, (false) clears both", () => {
  const p = settingsPath();
  saveCoachPersonnel(true, p);
  expect(JSON.parse(readFileSync(p, "utf8")).coach).toEqual({ personnel: true, personnelAverti: true });
  expect(loadAppSettings(p).coach.personnel).toBe(true);
  saveCoachPersonnel(false, p);
  expect(JSON.parse(readFileSync(p, "utf8")).coach).toEqual({ personnel: false, personnelAverti: false });
  expect(loadAppSettings(p).coach.personnel).toBe(false);
});

it("effective: off for all when the coach is off, courant on, personnel needs the level, a switched-off function is off", () => {
  for (const k of all) expect(effective(COACH_DEFAULTS, k)).toBe(false);
  expect(effective(on(), "objectifs")).toBe(true);
  expect(effective(on(), "pourcentage")).toBe(false);
  expect(effective(on({ personnel: true }), "pourcentage")).toBe(true);
  expect(effective(on({ personnel: true }), "surnombre")).toBe(true);
  expect(effective(on({ fonctions: { ...COACH_DEFAULTS.fonctions, objectifs: false } }), "objectifs")).toBe(false);
});

it("COACH_AVAILABLE lists the ten functions and ends with the two personal ones; only profils is withdrawn today", () => {
  expect([...COACH_AVAILABLE]).toEqual(["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie",
    "pourcentage", "surnombre"]);
  expect(COACH_AVAILABLE.slice(-2)).toEqual(["pourcentage", "surnombre"]);
  expect([...WITHDRAWN]).toEqual(["profils"]);
});

it("the three pre-game functions are « courant »: on with the coach, without the personal level", () => {
  for (const f of ["plan", "runes", "profils"] as const) {
    expect(COACH_FUNCTIONS[f]).toBe("courant");
    expect(effective(on(), f, NONE)).toBe(true);
    expect(effective(COACH_DEFAULTS, f, NONE)).toBe(false);
  }
  expect(effective(on(), "runes", new Set(["runes"]))).toBe(false);
  expect(effective(on(), "plan", new Set(["runes"]))).toBe(true);
});

it("apresPartie is « courant »: on with the coach, without the personal level or a model; withdrawn, it is neither listed nor on", () => {
  expect(COACH_FUNCTIONS.apresPartie).toBe("courant");
  expect(effective(on(), "apresPartie")).toBe(true);
  expect(effective(COACH_DEFAULTS, "apresPartie")).toBe(false);
  expect(effective(on({ fonctions: { ...COACH_DEFAULTS.fonctions, apresPartie: false } }), "apresPartie")).toBe(false);
  expect(listedFunctions(on(), { modelReady: false, withdrawn: NONE })).toEqual(["objectifs", "duel", "objets", "bilans", "plan", "runes",
    "profils", "apresPartie"]);
  expect(listedFunctions(on(), { modelReady: true, withdrawn: new Set(["apresPartie"]) })).not.toContain("apresPartie");
  expect(effective(on(), "apresPartie", new Set(["apresPartie"]))).toBe(false);
});

it("the stored shape is unchanged: the same ten switches, all on by default", () => {
  expect(Object.keys(COACH_DEFAULTS.fonctions)).toEqual(["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils",
    "apresPartie", "pourcentage", "surnombre"]);
});

it("effective: a withdrawn function is off even with the personal level on", () => {
  expect(effective(on({ personnel: true }), "pourcentage", new Set(["pourcentage"]))).toBe(false);
  expect(effective(on({ personnel: true }), "surnombre", new Set(["pourcentage"]))).toBe(true);
  expect(effective(on(), "objectifs", new Set(["objectifs"]))).toBe(false);
});

it("listedFunctions: courant always, personnel only with the level, pourcentage only with a model, nothing withdrawn", () => {
  const courant = ["objectifs", "duel", "objets", "bilans", "plan", "runes", "profils", "apresPartie"];
  expect(listedFunctions(on(), { modelReady: true, withdrawn: NONE })).toEqual(courant);
  expect(listedFunctions(on(), { modelReady: false, withdrawn: NONE })).toEqual(courant);
  expect(listedFunctions(on({ personnel: true }), { modelReady: true, withdrawn: NONE })).toEqual([...courant, "pourcentage", "surnombre"]);
  expect(listedFunctions(on({ personnel: true }), { modelReady: false, withdrawn: NONE })).toEqual([...courant, "surnombre"]);
  expect(listedFunctions(on({ personnel: true }), { modelReady: true, withdrawn: new Set(["surnombre"]) }))
    .toEqual([...courant, "pourcentage"]);
  expect(listedFunctions(on({ personnel: true }), { modelReady: true, withdrawn: new Set(["duel"]) }))
    .toEqual(["objectifs", "objets", "bilans", "plan", "runes", "profils", "apresPartie", "pourcentage", "surnombre"]);
  expect(listedFunctions(on(), { modelReady: true, withdrawn: new Set(["runes"]) }))
    .toEqual(["objectifs", "duel", "objets", "bilans", "plan", "profils", "apresPartie"]);
});

it("as shipped, profils is withdrawn: off with every setting on, never listed, whatever the level or the model (Riot: no development key in a public product)", () => {
  expect(WITHDRAWN.has("profils")).toBe(true);
  const everything = on({ personnel: true });
  expect(everything.fonctions.profils).toBe(true);
  expect(effective(everything, "profils")).toBe(false);
  for (const modelReady of [true, false]) for (const c of [on(), everything]) {
    expect(listedFunctions(c, { modelReady })).not.toContain("profils");
  }
  // every other function is still on and listed
  expect(listedFunctions(everything, { modelReady: true })).toEqual(COACH_AVAILABLE.filter((f) => f !== "profils"));
  for (const f of all.filter((k) => k !== "profils")) expect(effective(everything, f)).toBe(true);
});

it("hostile input gives the defaults", () => {
  expect(readCoach([])).toEqual(COACH_DEFAULTS);
  expect(readCoach("x")).toEqual(COACH_DEFAULTS);
  expect(readCoach(null)).toEqual(COACH_DEFAULTS);
  const c = readCoach(JSON.parse('{"fonctions":{"__proto__":true,"objectifs":"yes","duel":false}}'));
  expect(c.fonctions.objectifs).toBe(true);
  expect(c.fonctions.duel).toBe(false);
  expect(Object.keys(c.fonctions).sort()).toEqual([...all].sort());
  const q = readCoach({ position: { droite: 9, haut: NaN } });
  expect(q.position).toEqual({ droite: 0.5, haut: COACH_DEFAULTS.position.haut });
});

it("savers keep every other key of the file and of coach", () => {
  const data = { app: { theme: "nuit" }, coach: { actif: false, extra: 1, fonctions: { duel: false } }, other: { keep: 1 } };
  const p = settingsPath(data);
  saveCoachActif(true, p);
  saveCoachFunction("objets", false, p);
  saveCoachPosition({ droite: 0.1, haut: 0.2 }, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({
    app: { theme: "nuit" }, other: { keep: 1 },
    coach: { actif: true, extra: 1, fonctions: { duel: false, objets: false }, position: { droite: 0.1, haut: 0.2 } },
  });
  const c = loadAppSettings(p).coach;
  expect(c).toMatchObject({ actif: true, position: { droite: 0.1, haut: 0.2 } });
  expect(c.fonctions).toMatchObject({ duel: false, objets: false, objectifs: true });
});

it("saveCoachFunction refuses an unknown key and leaves the file byte-identical", () => {
  const p = settingsPath({ keep: true });
  const before = readFileSync(p, "utf8");
  expect(() => saveCoachFunction("triche" as any, true, p)).toThrow(RangeError);
  expect(() => saveCoachFunction("__proto__" as any, true, p)).toThrow(RangeError);
  expect(readFileSync(p, "utf8")).toBe(before);
});
