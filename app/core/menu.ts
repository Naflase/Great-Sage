import type { Confirmation } from "../brain/settings.js";
import type { Line } from "./lines.js";
import type { Ability } from "./catalogue.js";
import { norm } from "./quick.js";

/** The ring menu (« Grand Sage, menu »): what can be chosen, by voice or by click. */
export type MenuPage = "main" | "confirmations" | "voix";
export type MenuKey = "croissance" | "confirmations" | "memoire" | "amelioration" | "intro" | "export" | "recharger" | "majour"
  | "toujours" | "risque" | "auto" | "retour" | "theme" | "voix" | "vitesse" | "intonation";

export const MENU_QUESTION: Line = { jp: "問。どれを開きますか？", fr: "Que veux-tu ouvrir ?" };
export const CONFIRMATION_QUESTION: Line = { jp: "問。確認の方法は？", fr: "Quel mode de confirmation ?" };

export const VOIX_QUESTION: Line = { jp: "問。声のどの設定ですか？", fr: "Quel réglage de la voix ?" };

/** Entries that exist only once the matching ability is owned (« Voix choisie »): hidden and unparsed otherwise. */
export const NEEDS: Partial<Record<MenuKey, Ability>> = { voix: "reglages-voix", vitesse: "reglages-voix", intonation: "reglages-voix" };

const WORDS: Record<MenuPage, Array<[MenuKey, RegExp]>> = {
  main: [
    ["croissance", /\bcroissance\b/], ["confirmations", /\bconfirmations?\b/], ["memoire", /\bmemoire\b/],
    ["amelioration", /\bameliorations?\b/], ["intro", /\bintro\b/], ["export", /\bexport(?:er)?\b/], ["recharger", /\brecharge[rz]?\b|\bredemarre[rz]?\b/], ["majour", /\b(?:mettre|mets|mise) a jour\b/],
    ["theme", /\btheme\b/],
    ["voix", /\bvoix\b|\breglages? de la voix\b|\bvitesse\b/],
  ],
  voix: [
    ["vitesse", /\bvitesse\b/], ["intonation", /\bintonation\b/], ["retour", /\bretour\b|\brevenir\b/],
  ],
  confirmations: [
    ["toujours", /\btoujours\b/], ["risque", /\brisquee?s?\b/], ["auto", /\bauto(?:matique)?\b/], ["retour", /\bretour\b|\brevenir\b/],
  ],
};

export const MENU_CLOSE = /^(?:stop|ferme(?: le menu)?|fermer|quitte[rz]?|annule[rz]?|rien)$/;

/** The option a phrase names on this page, or null; an entry that needs an ability only counts when `can` has it. */
export function menuKey(page: MenuPage, text: string, can: ReadonlySet<Ability> = new Set()): MenuKey | null {
  const n = norm(text);
  return WORDS[page].find(([key, re]) => (!NEEDS[key] || can.has(NEEDS[key]!)) && re.test(n))?.[0] ?? null;
}

export const CONFIRMATION_OF: Partial<Record<MenuKey, Confirmation>> = { toujours: "toujours", risque: "risque", auto: "auto" };

export const CONFIRMATION_LABELS: Record<Confirmation, string> = { toujours: "Toujours demander", risque: "Actions risquées", auto: "Automatique" };
