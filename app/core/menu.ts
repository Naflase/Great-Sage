import type { Confirmation } from "../brain/settings.js";
import type { Line } from "./lines.js";
import type { AgentMenuKey } from "./agents.js";
import type { Ability } from "./catalogue.js";
import type { Grants } from "../brain/policy.js";
import { norm } from "./quick.js";
import { type LanguageSetting, t } from "./i18n.js";
import { COACH_AVAILABLE, type CoachAvailable } from "./coach/settings.js";

/** The ring menu (« Grand Sage, menu »): what can be chosen, by voice or by click. */
export type MenuPage = "main" | "confirmations" | "voix" | "langue" | "agents" | "projets" | "confiance" | "coach";
export type MenuKey = "croissance" | "confirmations" | "memoire" | "amelioration" | "intro" | "export" | "recharger" | "majour"
  | "toujours" | "risque" | "auto" | "retour" | "theme" | "voix" | "vitesse" | "intonation"
  | "langue" | "langAuto" | "francais" | "english" | "agents" | "muet" | "aide" | "affichage" | "lecture" | "fournisseur" | AgentMenuKey | ProjectKey
  | "confiance" | GrantKey | "coach" | CoachKey;

/** The switches of the « Coach League » page: the same ones as the tray's coach submenu. */
export type CoachKey = "coachActif" | "coachPersonnel" | `coach:${CoachAvailable}`;
/** Every switch the coach page can list (the orchestrator then refuses one its listed() leaves out): a forged key never reaches settings.json. */
export const COACH_KEYS: readonly CoachKey[] = ["coachActif", ...COACH_AVAILABLE.map((f) => `coach:${f}` as const), "coachPersonnel"];
export const isCoachKey = (k: unknown): k is CoachKey => (COACH_KEYS as readonly unknown[]).includes(k);

/** The three switches of the « Confiance » page (lot C), each the menu key of one brain.grants field. */
export type GrantKey = "rechercheLibre" | "lectureWebLibre" | "sousAgents";
export const GRANT_OF: Record<GrantKey, keyof Grants> = { rechercheLibre: "webSearch", lectureWebLibre: "webFetch", sousAgents: "subagents" };
export const GRANT_KEYS = Object.keys(GRANT_OF) as GrantKey[];

/** A recent project on the « projets » page, by its rank (at most RECENT_PROJECTS). */
export type ProjectKey = `projet:${0 | 1 | 2}`;
export const PROJECT_KEY = /^projet:([0-2])$/;

export const MENU_QUESTION: Line = { jp: "問。どれを開きますか？", get fr() { return t("menu.question"); } };
export const CONFIRMATION_QUESTION: Line = { jp: "問。確認の方法は？", get fr() { return t("menu.confirmationQuestion"); } };

export const VOIX_QUESTION: Line = { jp: "問。声のどの設定ですか？", get fr() { return t("menu.voiceQuestion"); } };

/** The « Langue / Language » page question; the subtitle follows the active language (read when asked). */
export const languageQuestion = (): Line => ({ jp: "問。言語は？", fr: t("menu.language.question") });

export const TRUST_QUESTION: Line = { jp: "問。どの信頼を設定しますか？", get fr() { return t("menu.trustQuestion"); } };

export const COACH_QUESTION: Line = { jp: "問。コーチのどの設定ですか？", get fr() { return t("menu.coachQuestion"); } };

export const AGENTS_QUESTION: Line = { jp: "問。どのエージェントですか？", get fr() { return t("menu.agentsQuestion"); } };

/**
 * Entries that exist only once the matching ability is owned (« Voix choisie », the trust switches): hidden and unparsed
 * otherwise. A list means any one of them (the « Confiance » page exists as soon as one of its switches does).
 */
export const NEEDS: Partial<Record<MenuKey, Ability | readonly Ability[]>> = {
  voix: "reglages-voix", vitesse: "reglages-voix", intonation: "reglages-voix",
  rechercheLibre: "recherche-libre", lectureWebLibre: "lecture-web-libre", sousAgents: "sous-agents",
  confiance: ["recherche-libre", "lecture-web-libre", "sous-agents"],
};

/** The abilities whose menu entries can work here: « Voix choisie » needs the voice port, the trust switches the grants port. */
export function menuAbilities(can: ReadonlySet<Ability>, ports: { voice: boolean; grants: boolean }): ReadonlySet<Ability> {
  const trust = NEEDS.confiance as readonly Ability[];
  return new Set([...can].filter((a) => (a === "reglages-voix" ? ports.voice : trust.includes(a) ? ports.grants : true)));
}

/** The entry exists with these abilities (no need, or one of the abilities it needs is owned). */
export function allowed(key: MenuKey, can: ReadonlySet<Ability> | undefined): boolean {
  const need = NEEDS[key];
  if (!need) return true;
  return typeof need === "string" ? !!can?.has(need) : need.some((a) => !!can?.has(a));
}

const WORDS: Record<MenuPage, Array<[MenuKey, RegExp]>> = {
  main: [
    ["croissance", /\b(?:croissance|growth|progress)\b/], ["confirmations", /\bconfirmations?\b/], ["memoire", /\b(?:memoire|memory)\b/],
    ["amelioration", /\b(?:ameliorations?|improvements?|self improve)\b/], ["intro", /\bintro\b/], ["export", /\bexport(?:er)?\b/], ["recharger", /\breload\b|\brecharge[rz]?\b|\bredemarre[rz]?\b/], ["majour", /\bupdate\b|\b(?:mettre|mets|mise) a jour\b/],
    ["theme", /\btheme\b/], ["affichage", /\b(?:affichage|display)\b/], ["muet", /\b(?:muet|mute)\b/], ["aide", /\b(?:aide au code|coding help|apprendre|learn)\b/],
    ["fournisseur", /^\s*(?:fournisseur|provider)\s*[.!]?\s*$/],
    ["lecture", /\b(?:lecture des fichiers|file reading)\b/],
    ["voix", /\b(?:voix|voice)\b|\breglages? de la voix\b|\b(?:vitesse|speed)\b/],
    ["langue", /\blangues?\b|\blanguages?\b/],
    ["agents", /\bagents?\b/],
    ["confiance", /\b(?:confiance|trust)\b/],
    ["coach", /\b(?:coach|league)\b/],
  ],
  coach: [["retour", /\bretour\b|\brevenir\b|\bback\b/]], // the switches, said, are set by coachPageSpoken (never toggled)
  confiance: [
    ["rechercheLibre", /\b(?:recherche|search)\b/], ["lectureWebLibre", /\b(?:lecture|reading|pages?)\b/],
    ["sousAgents", /\bsous ?agents?\b|\bsub ?agents?\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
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

// `\s*(?:[.!]\s*)?$`, not `\s*[.!]?\s*$`: same phrases, without two runs of spaces competing (CodeQL js/polynomial-redos).
/** « utilise Claude » / « use Codex » (a normalized phrase): sets that provider; the orchestrator intercepts it everywhere. */
export const SPOKEN_PROVIDER = /^\s*(?:utilise|use)\s+(claude|codex)\s*(?:[.!]\s*)?$/i;

// « active la recherche libre » / « coupe la recherche libre » / « disable free search »: the whole phrase only, a verb then the switch's name
const ON_VERBS = "activer?|actives|allumer?|allumes|enable|turn on|switch on";
const OFF_VERBS = "desactiver?|desactives|couper?|coupes|arreter?|arretes|enlever?|enleves|retirer?|retires|eteins|eteindre|disable|turn off|switch off|stop";
/** A negative word anywhere in a phrase: on the « Confiance » page it never toggles a switch (it could turn one on). */
export const NEGATIVE = new RegExp(`\\b(?:${OFF_VERBS}|non|pas|plus|no|not|off)\\b`);
const SPOKEN_GRANT = new RegExp(`^(${ON_VERBS}|${OFF_VERBS}) (?:(?:la|le|les|l|the) )?(recherche libre|free search|lecture web libre|lecture libre|free web reading|free page reading|sous ?agents?|sub ?agents?)$`);
const OFF = new RegExp(`^(?:${OFF_VERBS})$`);
const GRANT_NAMES: Array<[RegExp, GrantKey]> = [[/search|recherche/, "rechercheLibre"], [/lecture|reading/, "lectureWebLibre"], [/agent/, "sousAgents"]];

/** A spoken trust switch, only when its skill is owned (otherwise the phrase is an ordinary request). */
export function spokenGrant(text: string, can: ReadonlySet<Ability>): { key: keyof Grants; on: boolean } | null {
  const m = SPOKEN_GRANT.exec(norm(text));
  if (!m) return null;
  const menu = GRANT_NAMES.find(([re]) => re.test(m[2]!))![1];
  if (!allowed(menu, can)) return null;
  return { key: GRANT_OF[menu], on: !OFF.test(m[1]!) };
}

// « active le coach » / "turn off the coach": the whole phrase only. No « arrête » / "stop": those are the stop word.
const COACH_ON = "activer?|actives|allumer?|allumes|enable|turn on|switch on";
const COACH_OFF = "desactiver?|desactives|couper?|coupes|eteins|eteindre|disable|turn off|switch off";
const SPOKEN_COACH = new RegExp(`^(${COACH_ON}|${COACH_OFF}) (?:(?:le|the) )?(?:coach(?: (?:de )?league)?|league coach)$`);
const COACH_OFF_RE = new RegExp(`^(?:${COACH_OFF})$`);

/** The coach's on / off a whole phrase says, or null (« active le coach vocal de mon jeu » is an ordinary request). */
export function spokenCoach(text: string): boolean | null {
  const m = SPOKEN_COACH.exec(norm(text));
  return m ? !COACH_OFF_RE.test(m[1]!) : null;
}

const COACH_WORDS: Array<[CoachKey, RegExp]> = [
  ["coach:objectifs", /\bobjecti(?:fs?|ves?)\b/], ["coach:duel", /\b(?:duel|adversaire|opponent)\b/],
  ["coach:objets", /\b(?:objets?|items?)\b/],
  ["coach:apresPartie", /\b(?:apres partie|post game|report)\b/], // before « bilans »: « le bilan d'après-partie » holds « bilan »
  ["coach:bilans", /\b(?:bilans?|checks?)\b/],
  ["coach:plan", /\bplan\b/], ["coach:runes", /\brunes?\b/], ["coach:profils", /\b(?:profils?|profiles?)\b/],
  ["coachPersonnel", /\b(?:personnel|personal)\b/], // before « advantage »: « personal advantage » is the personal switch
  ["coach:pourcentage", /\b(?:pourcentage|percentage)\b/], ["coach:surnombre", /\b(?:surnombre|outnumber(?:ed)?|advantage)\b/],
  ["coachActif", /^(?:(?:des)?active|on|off|enabled?|disable)$/],
];

/** A switch said on the « Coach League » page: a negative phrase sets it off, any other sets it on (only a click toggles). */
export function coachPageSpoken(text: string): { key: CoachKey; on: boolean } | null {
  const n = norm(text);
  const key = COACH_WORDS.find(([k, re]) => isCoachKey(k) && re.test(n))?.[0];
  return key ? { key, on: !NEGATIVE.test(n) } : null;
}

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
  // a negative phrase that is not an exact switch command (spokenGrant) must never toggle: only « retour » may still count
  if ((page === "confiance" || page === "coach") && NEGATIVE.test(n)) return /\bretour\b|\brevenir\b|\bback\b/.test(n) ? "retour" : null;
  return WORDS[page].find(([key, re]) => allowed(key, can) && re.test(n))?.[0] ?? null;
}

export const CONFIRMATION_OF: Partial<Record<MenuKey, Confirmation>> = { toujours: "toujours", risque: "risque", auto: "auto" };

export const CONFIRMATION_LABELS: Record<Confirmation, string> = { get toujours() { return t("menu.confirmAlways"); }, get risque() { return t("menu.confirmRisk"); }, get auto() { return t("menu.confirmAuto"); } };

export const LANGUAGE_OF: Partial<Record<MenuKey, LanguageSetting>> = { langAuto: "auto", francais: "fr", english: "en" };
