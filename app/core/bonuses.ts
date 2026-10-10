import { type Bonus, CATALOGUE } from "./catalogue.js";
import type { GrowthData } from "./growth.js";
import { owned } from "./obtention.js";

export type Bonuses = Required<Bonus>;

export const BASE_BONUSES: Bonuses = { faits: 100, lecons: 50, tentatives: 3, etapes: 1, continuer: 1, conversation: 1, points: 1, variantes: 3, reprisesReseau: 0,
  annonce: 1, sousTitres: 1 };

/** Parameters where a lower value is the stronger one. */
const LOWER_IS_STRONGER: ReadonlySet<keyof Bonuses> = new Set(["variantes", "annonce"]);

/** The only values a skill may change: numbers, none of them about confirmations or the dangerous-action policy. */
export const BONUS_KEYS = Object.keys(BASE_BONUSES) as Array<keyof Bonuses>;

/** The strongest bonus of each parameter among the skills owned (absorbed ones included); never a sum (spec §4). */
export function bonuses(d: GrowthData): Bonuses {
  const has = owned(d);
  const b = { ...BASE_BONUSES };
  for (const s of CATALOGUE) {
    const v = s.effet.bonus;
    if (!v || !has.has(s.id)) continue;
    for (const k of BONUS_KEYS) {
      const x = v[k];
      if (x === undefined) continue;
      b[k] = LOWER_IS_STRONGER.has(k) ? Math.min(b[k], x) : Math.max(b[k], x); // fewer hearings, a shorter herald is stronger
    }
  }
  return b;
}
