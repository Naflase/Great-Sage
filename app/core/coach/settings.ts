import { DEFAULT_POSITION } from "./placement.js";

export type CoachLevel = "courant" | "personnel";
export const COACH_FUNCTIONS = {
  objectifs: "courant", duel: "courant", objets: "courant", bilans: "courant",       // messages 1 · 6 · 5 and 7 · 8
  plan: "courant", runes: "courant", profils: "courant", apresPartie: "courant",     // plans 23 and 24
  pourcentage: "personnel", surnombre: "personnel",                                  // plan 22: chip, messages 2 and 3 · message 4
} as const;
export type CoachFunction = keyof typeof COACH_FUNCTIONS;
/** What the menu lists; later plans append. */
export const COACH_AVAILABLE = ["objectifs", "duel", "objets", "bilans"] as const satisfies readonly CoachFunction[];
export type CoachAvailable = (typeof COACH_AVAILABLE)[number];
/** Offsets from the screen's top-right corner, fractions 0..0.5. */
export interface CoachPosition { droite: number; haut: number }
export interface CoachSettings { actif: boolean; personnel: boolean; fonctions: Record<CoachFunction, boolean>; position: CoachPosition }

const KEYS = Object.keys(COACH_FUNCTIONS) as CoachFunction[];
export const isCoachFunction = (k: unknown): k is CoachFunction => typeof k === "string" && Object.hasOwn(COACH_FUNCTIONS, k);

export const COACH_DEFAULTS: CoachSettings = {
  actif: false,
  personnel: false,
  fonctions: Object.fromEntries(KEYS.map((k) => [k, true])) as Record<CoachFunction, boolean>,
  position: DEFAULT_POSITION,
};

const plain = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

const offset = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(0.5, Math.max(0, v)) : fallback;

/** Reads the `coach` section of settings.json; never throws. The personal level needs the warning dialog's flag too. */
export function readCoach(raw: unknown): CoachSettings {
  const c = plain(raw);
  const fonctions = { ...COACH_DEFAULTS.fonctions };
  const f = plain(c.fonctions);
  for (const k of KEYS) if (Object.hasOwn(f, k) && typeof f[k] === "boolean") fonctions[k] = f[k] as boolean;
  const p = plain(c.position);
  return {
    actif: c.actif === true,
    personnel: c.personnel === true && c.personnelAverti === true,
    fonctions,
    position: { droite: offset(p.droite, DEFAULT_POSITION.droite), haut: offset(p.haut, DEFAULT_POSITION.haut) },
  };
}

export function effective(c: CoachSettings, f: CoachFunction): boolean {
  return c.actif && c.fonctions[f] && (COACH_FUNCTIONS[f] === "courant" || c.personnel);
}
