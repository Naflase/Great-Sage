import { t } from "./i18n.js";
export type Rank = "intrinseque" | "courante" | "extraordinaire" | "unique" | "ultime" | "origine" | "resistance";
/** How a skill was obtained: it decides the kanji and the spoken word of its announcement. */
export type Motif = "acquisition" | "evolution" | "fusion" | "resistance" | "annulation";

/** Order of the Croissance window (spec §6). */
export const RANK_ORDER: Rank[] = ["origine", "ultime", "unique", "extraordinaire", "courante", "resistance", "intrinseque"];

export const RANK_TITLES: Record<Rank, string> = {
  get origine() { return t("ranks.origin"); }, get ultime() { return t("ranks.ultimate"); }, get unique() { return t("ranks.unique"); }, get extraordinaire() { return t("ranks.extraordinary"); }, get courante() { return t("ranks.common"); },
  get resistance() { return t("ranks.resistances"); }, get intrinseque() { return t("ranks.intrinsic"); },
};

/** Ranks the Grand Sage can neither obtain nor analyse: they wait for the evolution into Raphael (spec §3, §3 bis). */
export const RAPHAEL_RANKS: ReadonlySet<Rank> = new Set<Rank>(["ultime", "origine"]);

/** How long the herald of an announcement lasts on screen (app/ui/heraldMotion.ts plays it; the name is readable at 1.6 s);
 *  the phase `annonce` lasts at least this. The long one is for an Ultime or the Origine. */
export const HERALD_MS = 3000;
export const HERALD_LONG_MS = 6400;
/** The suggestion herald (the question appears under it): same scene, a shorter hold. */
export const HERALD_SUGGESTION_MS = 2600;
/** `factor`: the `annonce` bonus (Éveil éclair 0.75), 1 without it. */
export const heraldMs = (rang?: Rank, factor = 1): number =>
  (rang !== undefined && RAPHAEL_RANKS.has(rang) ? HERALD_LONG_MS : HERALD_MS) * factor;

export interface Herald { l: string; r: string; mid: string; voix: string }

/** Kanji on both sides, middle word and spoken word of an announcement (spec §2). */
export function heraldOf(rang: Rank, motif: Motif): Herald {
  if (rang === "origine") return { l: "起", r: "源", mid: t("ranks.origin"), voix: "起源" };
  if (rang === "ultime") return { l: "究", r: "極", mid: t("ranks.heraldUltimate"), voix: "究極" };
  if (motif === "annulation") return { l: "無", r: "効", mid: t("ranks.heraldNullification"), voix: "無効獲得" };
  if (motif === "resistance") return { l: "耐", r: "性", mid: t("ranks.heraldResistance"), voix: "耐性獲得" };
  if (motif === "fusion") return { l: "統", r: "合", mid: t("ranks.heraldFusion"), voix: "統合" };
  if (motif === "evolution") return { l: "進", r: "化", mid: t("ranks.heraldEvolution"), voix: "進化" };
  if (rang === "intrinseque") return { l: "固", r: "有", mid: t("ranks.heraldIntrinsic"), voix: "固有" };
  return { l: "獲", r: "得", mid: t("ranks.heraldSkill"), voix: "獲得" };
}
