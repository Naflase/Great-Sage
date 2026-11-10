import { norm } from "./quick.js";
import { parseSchedule, type ParsedSchedule } from "./schedules.js";

export type RitualCommand =
  | { kind: "ajouteTache"; texte: string } | { kind: "tacheFaite"; texte: string | null } | { kind: "pasFinie" }
  | { kind: "supprimeTache"; texte: string } | { kind: "ouJenEtais" } | { kind: "listeTaches" }
  | { kind: "ville"; texte: string } | { kind: "actus"; sujets: string[] }
  | { kind: "planifie"; texte: string; routine: ParsedSchedule | null } | { kind: "listeRoutines" } | { kind: "supprimeRoutine"; ref: string }
  | { kind: "routineExecution"; ref: string; on: boolean }
  | { kind: "arrete"; quoi: "meteo" | "actus" | "soir" } | { kind: "active"; quoi: "meteo" | "actus" | "soir" };

const TOPICS_MAX = 3;

export type RoutineCommand = Extract<RitualCommand, { kind: "planifie" | "listeRoutines" | "supprimeRoutine" | "routineExecution" }>;
const ROUTINE_KINDS: ReadonlySet<RitualCommand["kind"]> = new Set(["planifie", "listeRoutines", "supprimeRoutine", "routineExecution"]);
/** A Maître du temps phrase: recognised only when « routines » is owned (otherwise an ordinary request). */
export const isRoutineCommand = (c: RitualCommand): c is RoutineCommand => ROUTINE_KINDS.has(c.kind);

const EXECUTION: [RegExp, boolean][] = [
  [/^\s*la\s+routine\s+(.+?)\s+peut\s+modifier[\s.!]*$/i, true],
  [/^\s*la\s+routine\s+(.+?)\s+(?:reste\s+en\s+analyse|ne\s+modifie\s+plus)[\s.!]*$/i, false],
  [/^\s*(?:the\s+)?routine\s+(.+?)\s+may\s+edit[\s.!]*$/i, true],
  [/^\s*(?:the\s+)?routine\s+(.+?)\s+(?:is\s+)?read[\s-]only[\s.!]*$/i, false],
];

// Free text keeps the user's wording, as in memory.ts.
const TEXTE: [RegExp, "ajouteTache" | "tacheFaite" | "supprimeTache" | "ville" | "actus"][] = [
  [/^\s*(?:ajoute\s+(?:une|la)\s+t[âa]che|add\s+(?:a|the)\s+task|add\s+to\s+my\s+(?:to-?do|task)s?(?:\s+list)?)\s*:?\s+(.+?)[\s.!]*$/i, "ajouteTache"],
  [/^\s*(?:raye\s+la\s+t[âa]che|cross\s+off(?:\s+the\s+task)?|check\s+off(?:\s+the\s+task)?)\s+(.+?)[\s.!]*$/i, "tacheFaite"],
  [/^\s*(?:(?:the\s+)?task\s+)?(.+?)\s+is\s+(?:done|finished|complete|completed)[\s.!]*$/i, "tacheFaite"],
  [/^\s*(.+?)\s+est\s+fait[\s.!]*$/i, "tacheFaite"],
  [/^\s*mark\s+(.+?)\s+done[\s.!]*$/i, "tacheFaite"],
  [/^\s*(?:supprime\s+la\s+t[âa]che|remove\s+the\s+task|delete\s+the\s+task)\s+(.+?)[\s.!]*$/i, "supprimeTache"],
  [/^\s*(?:ma\s+ville\s+est|j['’]\s*habite\s+[àa]|my\s+city\s+is|i\s+live\s+in)\s+(.+?)[\s.!]*$/i, "ville"],
  [/^\s*(?:mes\s+actus|my\s+news)\s*:\s*(.+?)[\s.!]*$/i, "actus"],
];

/** A whole ritual phrase handled locally, or null. */
export function matchRitualCommand(command: string): RitualCommand | null {
  for (const [pattern, kind] of TEXTE) {
    const m = pattern.exec(command);
    if (!m) continue;
    const texte = m[1].trim();
    if (!norm(texte)) return null;
    // « I live in … » is a city only when it is the whole, short answer: « I live in Paris and I need a restaurant » is a request
    // « tell me when the build is done »: an English « X is done » is a task name, never a sentence about waiting
    if (kind === "tacheFaite" && /\bis\s+(?:done|finished|complete|completed)[\s.!]*$/i.test(command) && !/^\s*(?:the\s+)?task\b/i.test(command)
      && (/^(?:tell|let|ask|remind|notify|wait|please|when|if|can|could|what|how|is|are|do|did)\b/i.test(texte) || /[?]/.test(texte))) return null;
    if (kind === "ville" && /^\s*i\s+live\s+in\b/i.test(command) && (/[?]|\band\b|,/i.test(texte) || texte.split(/\s+/).length > 3)) return null;
    if (kind === "actus") {
      const sujets = texte.split(/,|(?:^|\s+)(?:et|and)(?=\s+|$)/i).map(s => s.trim()).filter(s => norm(s)).slice(0, TOPICS_MAX);
      return sujets.length ? { kind, sujets } : null;
    }
    return { kind, texte };
  }
  const plan = /^\s*(?:planifie|planifier|schedule)\s*:?\s+(.+?)[\s.!]*$/i.exec(command);
  if (plan && norm(plan[1])) return { kind: "planifie", texte: plan[1].trim(), routine: parseSchedule(plan[1]) };
  const del = /^\s*(?:(?:supprime|supprimer|efface|effacer)\s+la\s+routine|delete\s+the\s+routine)\s+(.+?)[\s.!]*$/i.exec(command);
  if (del && norm(del[1])) return { kind: "supprimeRoutine", ref: del[1].trim() };
  for (const [pattern, on] of EXECUTION) {
    const m = pattern.exec(command);
    if (m && norm(m[1])) return { kind: "routineExecution", ref: m[1].trim(), on };
  }
  const n = norm(command);
  if (/^(?:liste mes routines|liste de mes routines|quelles sont mes routines|list my routines|what are my routines|show my routines)$/.test(n)) return { kind: "listeRoutines" };
  if (/^(?:c est fait|j ai fini|tache faite|(?:it s|that s|task) (?:done|finished))$/.test(n)) return { kind: "tacheFaite", texte: null };
  if (/^(?:(?:non )?elle n est pas finie|pas finie|it s not (?:done|finished)|not (?:done|finished)|not finished yet|it isn t (?:done|finished))$/.test(n)) return { kind: "pasFinie" };
  if (/^(?:ou j en etais|ou en etais je|on en etait ou|where was i|where did i leave off|where did we leave off)$/.test(n)) return { kind: "ouJenEtais" };
  if (/^(?:liste des taches|quelles sont mes taches|mes taches|my tasks|list my tasks|what are my tasks|show my tasks|what s on my to do list|my to do list)$/.test(n)) return { kind: "listeTaches" };
  const arrete = /^(?:arrete (la meteo|les actus|le bilan du soir)|(?:stop|no more) (?:the )?(weather|news|evening review)(?: report)?)$/.exec(n);
  const active = /^(?:donne moi (la meteo|les actus|le bilan du soir)(?: le matin| le soir)?|give me the (weather|news|evening review)(?: in the (?:morning|evening))?|(?:turn on|enable) the (weather|news|evening review))$/.exec(n);
  const preference = arrete ?? active;
  if (preference) {
    const quoi = preference[1] ?? preference[2] ?? preference[3];
    return { kind: arrete ? "arrete" : "active", quoi: /meteo|weather/.test(quoi) ? "meteo" : /actus|news/.test(quoi) ? "actus" : "soir" };
  }
  return null;
}
