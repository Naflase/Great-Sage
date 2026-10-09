/** Counters of what the Sage lived (spec compétences §3); each one only grows. */
export const COUNTER_KEYS = [
  "analyses", "executions", "confirmations", "taches",
  "lectures", "recherchesCode", "fichiersModifies", "commandes", "pagesWeb", "recherchesWeb",
  "tachesAube", "tachesNuit", "raccourcisAjoutes", "raccourcisOuverts", "dialogues", "oublis", "recits",
  "ameliorations", "suggestions", "reprisesReussies", "toutAccepter", "demandesClavier", "demandesVoix",
  "notices", "heure", "menu", "echecsReseau", "delais", "echecs", "refus", "testsRougesVerts", "repetitions",
  "sessionsLongues", "sauvegardes",
] as const;

export type CounterKey = (typeof COUNTER_KEYS)[number];
export type Counters = Record<CounterKey, number>;
export const EMPTY_COUNTERS: Counters = Object.fromEntries(COUNTER_KEYS.map((k) => [k, 0])) as Counters;

/** What a condition measures: a counter, or a total kept elsewhere in the progression. */
export type Measure = CounterKey | "fichiers" | "faits" | "projets" | "serie";

/** One tool call of a task, as the brain reported it. */
export interface ToolUse { tool: string; target?: string; detail?: string }

export type SignatureType = "action" | "zone" | "moment" | "resistance" | "alternance";
/** `rappel`: a Résistance's reminder to Claude, written by the app from a fixed template (never a note of the data block). */
export type EmergentEffect = "raccourci" | "memoire" | "conseil" | "rappel";
export type Tranche = "nuit" | "matin" | "apresmidi" | "soir";

/** The only checks a Résistance may name (spec §5): a closed list — never a file name, a failure text nor the user's words. */
export const CHECK_TOOLS = ["tsc", "eslint", "vitest", "jest", "pytest", "mypy", "ruff", "npm test", "npm run build", "npm run lint",
  "cargo test", "go vet"] as const;
export type CheckTool = (typeof CHECK_TOOLS)[number];
export const isCheckTool = (x: unknown): x is CheckTool => typeof x === "string" && (CHECK_TOOLS as readonly string[]).includes(x);

/** A pattern seen in successful tasks (spec §5), kept 14 days. */
export interface SignatureData {
  type: SignatureType;
  projet: string;
  /** ISO dates of the tasks that showed it, within the last 14 days */
  dates: string[];
  libelle: string;
  commande?: string;
  fichiers?: string[];
  commandes?: string[];
  motsCles?: string[];
  tranche?: Tranche;
  weekend?: boolean;
  outil?: CheckTool;
  dossier?: string;
  testsDans?: string[];
  battus?: string[];
}

/** A skill the Sage invented from what the user does (spec §5); Claude only named it. */
export interface EmergentSkill {
  id: string;
  rang: "courante" | "extraordinaire" | "unique" | "resistance";
  kanji: string;
  nom: string;
  description: string;
  type: SignatureType;
  effets: EmergentEffect[];
  /** signature keys it owns (two after a fusion) */
  signatures: string[];
  projet: string;
  date: string;
  /** tasks that matched it since it was obtained */
  fois: number;
  /** ISO dates of those tasks, last 14 days */
  usages: string[];
  sources?: string[];
  /** id of the skill that absorbed it (evolution or fusion) */
  remplacee?: string;
  phrase?: string;
  commande?: string;
  memoire?: string;
  motsCles?: string[];
  conseil?: string;
  /** the check a Résistance reminds Claude of (effect `rappel`) */
  outil?: CheckTool;
  tranche?: Tranche;
  weekend?: boolean;
}

export interface CodeSkill {
  id: string; sujet: "langage" | "framework" | "fusion"; cle: string; rang: "courante" | "extraordinaire" | "unique"; niveau: number;
  kanji: string; nom: string; description: string; date: string;
  sources?: string[]; remplacee?: string; outil?: CheckTool; memoire?: string;
}
