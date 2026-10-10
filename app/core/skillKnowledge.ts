import { CATALOGUE, type Obtention, type SkillDef, conditionText, obtentionText, skillById } from "./catalogue.js";
import type { GrowthData } from "./growth.js";
import type { Line } from "./lines.js";
import { fmt } from "./numbers.js";
import { measure, owned } from "./obtention.js";
import { norm } from "./quick.js";
import { RAPHAEL_RANKS } from "./ranks.js";

/** Fixed Japanese lines (prepared at start-up); only the French subtitle carries the skill's data (catalogue data, never what was heard). */
export const HOW_JP = "解。獲得条件を示します。";
export const HINT_JP = "解。断片のみ解析できました。";
export const CANNOT_JP = "解析不能。";
export const OWNED_JP = "解。既に獲得しています。";
export const UNKNOWN_JP = "解。該当するスキルはありません。";
export const REACH_JP = "解。獲得に近いスキルを示します。";
export const NONE_JP = "解。獲得に近いスキルはありません。";
export const KNOWLEDGE_PHRASES = [HOW_JP, HINT_JP, CANNOT_JP, OWNED_JP, UNKNOWN_JP, REACH_JP, NONE_JP];

export const UNKNOWN_SKILL: Line = { jp: UNKNOWN_JP, fr: "Je ne connais aucune compétence de ce nom." };
export const CANNOT: Line = { jp: CANNOT_JP, fr: "Analyse impossible — mon niveau est insuffisant." };

/** How much the Sage may tell of a skill (spec §3 bis). */
export type Insight = "complet" | "indice" | "aucun";

/** Grand Sage: Courantes, Extraordinaires, Résistances whole; a Unique's sources only; nothing of an Ultime or the Origine. Raphael: all. */
export function insightOf(s: SkillDef, evolved: boolean): Insight {
  if (evolved) return "complet";
  if (RAPHAEL_RANKS.has(s.rang)) return "aucun";
  return s.rang === "unique" ? "indice" : "complet";
}

const bare = (t: string) => norm(t).replace(/^(?:(?:la|le|l) )?(?:competence )?(?:(?:de|d) )?(?:(?:la|le|l) )?/, "");
// the first skill of a name wins: « Persévérance » stays the catalogue's n° 29, not the birth skill of the same name
const BY_NAME = new Map([...CATALOGUE].reverse().map((s) => [bare(s.nom), s]));

/** The catalogue skill a spoken name designates, exactly (« la compétence Analyse rapide », « l'Analyste », « 高速解析 »), or null. */
export function findSkill(said: string): SkillDef | null {
  const k = bare(said);
  return (k && BY_NAME.get(k)) || CATALOGUE.find((s) => s.kanji === said.trim()) || null;
}

function progress(o: Obtention, d: GrowthData, has: Set<string>): string {
  if (o.type === "usage" || o.type === "resistance" || o.type === "evolution") {
    return ` (${fmt(Math.min(measure(d, o.mesure), o.seuil))} / ${fmt(o.seuil)})`;
  }
  return o.type === "fusion" ? ` (${o.sources.filter((id) => has.has(id)).length} / ${o.sources.length} possédées)` : "";
}

/** A Unique seen by the Grand Sage: the skills it comes from, nothing more. */
function hint(s: SkillDef): string {
  const o = s.obtention;
  return o.type === "fusion" ? `naît de ${o.sources.map((id) => skillById.get(id)?.nom ?? id).join(" et ")}` : "existe";
}

/** « comment obtenir <compétence> ? » — what the Sage can see at his level. */
export function howToObtain(s: SkillDef, d: GrowthData): Line {
  const has = owned(d), evolved = d.evolution !== null;
  if (has.has(s.id)) return { jp: OWNED_JP, fr: `Je possède déjà ${s.nom}.` };
  switch (insightOf(s, evolved)) {
    case "aucun": return CANNOT;
    case "indice": return { jp: HINT_JP, fr: `${s.nom} : je perçois seulement qu'elle ${hint(s)}. Le reste m'échappe.` };
    case "complet": {
      const alt = evolved && s.raphael ? ` Ou, depuis que je suis Raphael : ${obtentionText(s.raphael)}${progress(s.raphael, d, has)}.` : "";
      return { jp: HOW_JP, fr: `${s.nom} : ${conditionText(s)}${progress(s.obtention, d, has)}.${alt}` };
    }
  }
}

/** How close a way is: -1 when a prerequisite is missing (a fusion may miss one source), else the share done (0–1). */
function reach(o: Obtention, d: GrowthData, has: Set<string>): number {
  switch (o.type) {
    case "usage":
    case "resistance": return Math.min(1, measure(d, o.mesure) / o.seuil);
    case "evolution": return has.has(o.de) ? Math.min(1, measure(d, o.mesure) / o.seuil) : -1;
    case "fusion": {
      const n = o.sources.filter((id) => has.has(id)).length;
      return n >= o.sources.length - 1 ? n / o.sources.length : -1;
    }
    default: return -1;
  }
}

/** Up to `max` catalogue skills within reach, closest first (catalogue order on a tie); what the Sage cannot analyse is never named. */
export function closest(d: GrowthData, max = 3): Array<{ s: SkillDef; way: Obtention }> {
  const has = owned(d), evolved = d.evolution !== null;
  return CATALOGUE.flatMap((s) => {
    if (has.has(s.id) || insightOf(s, evolved) === "aucun") return [];
    const ways = [s.obtention, ...(evolved && s.raphael ? [s.raphael] : [])].map((way) => ({ way, p: reach(way, d, has) }));
    const best = ways.reduce((a, b) => (b.p > a.p ? b : a));
    return best.p >= 0 ? [{ s, way: best.way, p: best.p }] : [];
  }).sort((a, b) => b.p - a.p).slice(0, max).map(({ s, way }) => ({ s, way }));
}

/** « quelles compétences puis-je obtenir ? » — at most 3, closest first, in the Sage's words. */
export function reachableLine(d: GrowthData): Line {
  const near = closest(d);
  if (!near.length) return { jp: NONE_JP, fr: "Aucune compétence n'est à ma portée pour l'instant." };
  const has = owned(d), evolved = d.evolution !== null;
  const parts = near.map(({ s, way }) => (insightOf(s, evolved) === "complet"
    ? `${s.nom} — ${obtentionText(way)}${progress(way, d, has)}` : `${s.nom} — ${hint(s)}`));
  return { jp: REACH_JP, fr: `Les plus proches : ${parts.join(" ; ")}.` };
}
