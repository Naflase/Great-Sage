import type { Confirmation } from "../brain/settings.js";
import type { Line } from "./lines.js";
import type { AgentMenuKey } from "./agents.js";
import type { Ability } from "./catalogue.js";
import { norm } from "./quick.js";
import { type LanguageSetting, t } from "./i18n.js";

/** The ring menu (« Grand Sage, menu »): what can be chosen, by voice or by click. */
export type MenuPage = "main" | "confirmations" | "voix" | "langue" | "agents" | "projets";
export type MenuKey = "croissance" | "confirmations" | "memoire" | "amelioration" | "intro" | "export" | "recharger" | "majour"
  | "toujours" | "risque" | "auto" | "retour" | "theme" | "voix" | "vitesse" | "intonation"
  | "langue" | "langAuto" | "francais" | "english" | "agents" | "muet" | "aide" | "lecture" | "fournisseur" | AgentMenuKey | ProjectKey;

/** A recent project on the « projets » page, by its rank (at most RECENT_PROJECTS). */
export type ProjectKey = `projet:${0 | 1 | 2}`;
export const PROJECT_KEY = /^projet:([0-2])$/;

export const MENU_QUESTION: Line = { jp: "問。どれを開きますか？", get fr() { return t("menu.question"); } };
export const CONFIRMATION_QUESTION: Line = { jp: "問。確認の方法は？", get fr() { return t("menu.confirmationQuestion"); } };

export const VOIX_QUESTION: Line = { jp: "問。声のどの設定ですか？", get fr() { return t("menu.voiceQuestion"); } };

/** The « Langue / Language » page question; the subtitle follows the active language (read when asked). */
export const languageQuestion = (): Line => ({ jp: "問。言語は？", fr: t("menu.language.question") });

export const AGENTS_QUESTION: Line = { jp: "問。どのエージェントですか？", get fr() { return t("menu.agentsQuestion"); } };

/** Entries that exist only once the matching ability is owned (« Voix choisie »): hidden and unparsed otherwise. */
export const NEEDS: Partial<Record<MenuKey, Ability>> = { voix: "reglages-voix", vitesse: "reglages-voix", intonation: "reglages-voix" };

const WORDS: Record<MenuPage, Array<[MenuKey, RegExp]>> = {
  main: [
    ["croissance", /\b(?:croissance|growth|progress)\b/], ["confirmations", /\bconfirmations?\b/], ["memoire", /\b(?:memoire|memory)\b/],
    ["amelioration", /\b(?:ameliorations?|improvements?|self improve)\b/], ["intro", /\bintro\b/], ["export", /\bexport(?:er)?\b/], ["recharger", /\breload\b|\brecharge[rz]?\b|\bredemarre[rz]?\b/], ["majour", /\bupdate\b|\b(?:mettre|mets|mise) a jour\b/],
    ["theme", /\btheme\b/], ["muet", /\b(?:muet|mute)\b/], ["aide", /\b(?:aide au code|coding help|apprendre|learn)\b/],
    ["fournisseur", /^\s*(?:fournisseur|provider)\s*[.!]?\s*$/],
    ["lecture", /\b(?:lecture des fichiers|file reading)\b/],
    ["voix", /\b(?:voix|voice)\b|\breglages? de la voix\b|\b(?:vitesse|speed)\b/],
    ["langue", /\blangues?\b|\blanguages?\b/],
    ["agents", /\bagents?\b/],
  ],
  agents: [
    ["agentClaude", /\bclaude(?: code)?\b/], ["agentCodex", /\bcodex\b/], ["agentGenerique", /\bgeneri(?:que|c)\b|\bautre agent\b|\bother agent\b/],
    ["agentsPause", /\bpause\b/], ["surveillance", /\bsurveill\w*\b|\bwatch\w*\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
  ],
  // both languages always parse here, whatever is shown, so a wrong choice can be undone by voice
  langue: [
    ["langAuto", /\bauto(?:matique|matic)?\b|\bsysteme\b|\bsystem\b/], ["francais", /\bfrancais\b|\bfrench\b/],
    ["english", /\banglais\b|\benglish\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
  ],
  voix: [
    ["vitesse", /\b(?:vitesse|speed)\b/], ["intonation", /\bintonation\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
  ],
  projets: [], // the names change: see projectKey
  confirmations: [
    ["toujours", /\b(?:toujours|always)\b/], ["risque", /\brisquee?s?\b|\brisky\b/], ["auto", /\bauto(?:matique|matic)?\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
  ],
};

/** « utilise Claude » / « use Codex » (a normalized phrase): sets that provider; the orchestrator intercepts it everywhere. */
export const SPOKEN_PROVIDER = /^\s*(?:utilise|use)\s+(claude|codex)\s*[.!]?\s*$/i;

export const MENU_CLOSE = /^(?:stop|cancel|close|ferme(?: le menu)?|fermer|quitte[rz]?|annule[rz]?|rien)$/;

// a rank is the whole phrase (« deux », « 2 ») or an ordinal form (« le premier », « the second one »): never « ouvre un projet »
const RANK_PHRASE = (ordinal: string, cardinal: string) =>
  new RegExp(`^(?:(?:le |la |the )?(?:${ordinal})(?: (?:projet|project|one))?|${cardinal})$`);
const RANKS = [RANK_PHRASE("premier|premiere|first", "un|une|one|1"), RANK_PHRASE("deuxieme|second|seconde", "deux|two|2"),
  RANK_PHRASE("troisieme|third", "trois|three|3")];

/** A project of the « projets » page named by its rank or its shown name (compared without case, accents or punctuation). */
function projectKey(n: string, names: readonly string[]): ProjectKey | null {
  const named = names.findIndex((name) => norm(name) !== "" && norm(name) === n);
  const index = named >= 0 ? named : RANKS.findIndex((re) => re.test(n));
  return index >= 0 && index < Math.min(names.length, RANKS.length) ? `projet:${index as 0 | 1 | 2}` : null;
}

/** The option a phrase names on this page, or null; an entry that needs an ability only counts when `can` has it. */
export function menuKey(page: MenuPage, text: string, can: ReadonlySet<Ability> = new Set(), projects: readonly string[] = []): MenuKey | null {
  const n = norm(text);
  if (page === "projets") return projectKey(n, projects);
  return WORDS[page].find(([key, re]) => (!NEEDS[key] || can.has(NEEDS[key]!)) && re.test(n))?.[0] ?? null;
}

export const CONFIRMATION_OF: Partial<Record<MenuKey, Confirmation>> = { toujours: "toujours", risque: "risque", auto: "auto" };

export const CONFIRMATION_LABELS: Record<Confirmation, string> = { get toujours() { return t("menu.confirmAlways"); }, get risque() { return t("menu.confirmRisk"); }, get auto() { return t("menu.confirmAuto"); } };

export const LANGUAGE_OF: Partial<Record<MenuKey, LanguageSetting>> = { langAuto: "auto", francais: "fr", english: "en" };
