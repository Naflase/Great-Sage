import { isSafeBash } from "./policy.js";

/** Requests the local AI may answer (a proposal the owner confirms; see the plan 25 gate G1). */
export const SIMPLE_INTENTS = ["heure", "meteo", "wifi", "fichiers", "terminal"] as const;
export type SimpleIntent = (typeof SIMPLE_INTENTS)[number];
/** Everything else goes to the main provider. `code` is code or any modification (files, git, system). */
export const MAIN_KINDS = ["code", "design", "analyse", "autre"] as const;
export type MainKind = (typeof MAIN_KINDS)[number];
export type Intent = SimpleIntent | MainKind;

export const isSimpleIntent = (v: unknown): v is SimpleIntent => (SIMPLE_INTENTS as readonly unknown[]).includes(v);

export const ROUTE_MAX_CHARS = 160;
export const ROUTE_EXAMPLES_MIN = 20;

/** Intents answered by running a read-only command. */
export const COMMAND_INTENTS: ReadonlySet<SimpleIntent> = new Set<SimpleIntent>(["fichiers", "terminal"]);

/** A request is simple for an intent only if its normalized text contains one of these words (tested on norm(text)). */
export const ANCHORS: Readonly<Record<SimpleIntent, RegExp>> = {
  heure: /\b(?:heures?|time|date|jour|day|today|aujourd hui|clock)\b/,
  meteo: /\b(?:meteo|weather|temps|pleu\w*|pluie|rain\w*|neig\w*|snow\w*|soleil|sun\w*|temperature|degres|degrees|forecast|previsions?|parapluie|umbrella|vent|wind\w*|chaud|froid|hot|cold|orage|storm\w*)\b/,
  wifi: /\b(?:wi ?fi|wlan|ssid|reseaux?|networks?|hotspot|internet|connecte|connected|online|en ligne)\b/,
  fichiers: /\b(?:fichiers?|files?|dossiers?|folders?|directory|directories|repertoires?)\b/,
  terminal: /\b(?:git|branch(?:e|es)?|commits?|statut|status|diff|lignes?|lines?|taille|size|espace|space|versions?|chemin|path|cherche|search|find|contenu|content|readme|dossier courant|current (?:folder|directory)|where am i|ou suis je|quel dossier|ou se trouve|where is)\b/,
};

// Test runners pass isSafeBash() but run project code: not « read only ».
const RUNS_PROJECT_CODE = /^(?:(?:npm|pnpm|yarn|bun) (?:test|run)\b|pytest\b|python3? -m pytest\b|cargo (?:test|check)\b|go (?:test|vet)\b|make test\b)/;

/** v1 local command: a known safe shape that runs no project code. */
export function isLocalCommand(command: string): boolean {
  const c = command.trim();
  return isSafeBash(c) && !RUNS_PROJECT_CODE.test(c);
}
