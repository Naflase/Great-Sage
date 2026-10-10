import { CATALOGUE, type Obtention, type SkillDef, displayName, effectToCome } from "./catalogue.js";
import type { GrowthData } from "./growth.js";
import { type Motif, RAPHAEL_RANKS, type Rank } from "./ranks.js";
import type { Measure } from "./skillTypes.js";

/** A skill just obtained, as it is announced. */
export interface Acquisition { id: string; nom: string; rang: Rank; motif: Motif; aVenir: boolean; emergente?: boolean }

const BORN_WITH = CATALOGUE.filter((s) => s.obtention.type === "depart").map((s) => s.id);

/** Every catalogue skill the Sage has; absorbed ones included (they still count for fusions and bonuses, spec §3). */
export function owned(d: GrowthData): Set<string> {
  const has = new Set([...BORN_WITH, ...d.competences.map((c) => c.id)]);
  if (d.evolution) has.add("raphael");
  return has;
}

export function measure(d: GrowthData, m: Measure): number {
  switch (m) {
    case "fichiers": return d.fichiers.length;
    case "faits": return d.preferences.length;
    case "projets": return d.projets.length;
    case "serie": return d.serie.max;
    default: return d.compteurs[m];
  }
}

export function meets(o: Obtention, d: GrowthData, has: Set<string>): boolean {
  switch (o.type) {
    case "depart":
    case "raphael":
    case "naissance": return false; // born with them / given by the evolution sequence / given once by the onboarding
    case "usage":
    case "resistance": return measure(d, o.mesure) >= o.seuil;
    case "evolution": return has.has(o.de) && measure(d, o.mesure) >= o.seuil;
    case "fusion": return o.sources.every((id) => has.has(id));
  }
}

/**
 * Acquisition by level (spec §3): an Ultime or the Origine is never granted before the evolution, even when its condition is met
 * (it comes at the first check after it); once evolved, a skill's easier `raphael` condition counts as well as its usual one.
 */
export function metNow(s: SkillDef, d: GrowthData, has: Set<string>): boolean {
  const evolved = d.evolution !== null;
  if (RAPHAEL_RANKS.has(s.rang) && !evolved) return false;
  return meets(s.obtention, d, has) || (evolved && s.raphael !== undefined && meets(s.raphael, d, has));
}

export function motifOf(s: SkillDef): Motif {
  const t = s.obtention.type;
  if (t === "evolution") return s.rang === "resistance" ? "annulation" : "evolution";
  if (t === "fusion") return "fusion";
  if (t === "resistance") return "resistance";
  return "acquisition";
}

export const acquisitionOf = (s: SkillDef): Acquisition =>
  ({ id: s.id, nom: displayName(s), rang: s.rang, motif: motifOf(s), aVenir: effectToCome(s.effet) });

/** Skills met now and not owned yet, in catalogue order; one pass (a grant can meet more on the next one). */
export function newlyMet(d: GrowthData): SkillDef[] {
  const has = owned(d);
  return CATALOGUE.filter((s) => !has.has(s.id) && metNow(s, d, has));
}

/** What an obtained skill absorbs: the lower skill of an evolution, the sources of a fusion. */
export function absorbed(s: SkillDef): string[] {
  const o = s.obtention;
  return o.type === "evolution" ? [o.de] : o.type === "fusion" ? o.sources : [];
}
