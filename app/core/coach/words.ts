// « Grand Sage, cache » / « montre »: the voice switch of the coach's overlay. Whole phrases only, so that
// « cache le fichier secret » or "show your growth" still reach the brain or their own command.
import { norm } from "../quick.js";

export type CoachWord = "hide" | "show";

const WORDS: ReadonlyMap<string, CoachWord> = new Map([
  ...["cache", "cache toi", "cache le coach", "masque le coach", "hide", "hide the coach"].map((p) => [p, "hide"] as const),
  ...["montre", "montre toi", "montre le coach", "affiche le coach", "show", "show the coach"].map((p) => [p, "show"] as const),
]);

/** The coach word the whole phrase is, or null. */
export function coachWord(text: string): CoachWord | null {
  return WORDS.get(norm(text)) ?? null;
}

/** The answers to the card's rune offer, as whole phrases: « oui oui » or "yes please do it" are not one of them. */
const YES: ReadonlySet<string> = new Set(["oui", "ouais", "yes", "importe les runes", "import the runes"]);

/** Whether the whole phrase accepts the rune offer. The orchestrator takes it only while the offer is on the card. */
export function coachYes(text: string): boolean {
  return YES.has(norm(text));
}
