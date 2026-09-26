import type { Effect, Heard, SageState } from "./types.js";

/** One line of the Debug ▸ Log voix window. Shown only while that window is open, never written to disk. */
export interface HeardLogEntry {
  at: number;
  /** Whisper's raw transcription. */
  text: string;
  /** What the voice service made of it. */
  understood: string;
  /** What the Sage did with it. */
  outcome: string;
}

export function understood(h: Heard): string {
  const parts: string[] = [];
  if (h.wake) parts.push("éveil ✓");
  if (h.command.trim()) parts.push(`commande : ${h.command.trim()}`);
  if (h.confirm) parts.push(h.confirm === "yes" ? "réponse OUI" : "réponse NON");
  if (h.stop) parts.push("arrêt");
  return parts.length ? parts.join(" · ") : "—";
}

const BUSY = new Set(["reflexion", "travail", "confirmation"]);

export function heardOutcome(h: Heard, before: SageState, after: SageState, effects: Effect[]): string {
  const has = <T extends Effect["type"]>(type: T) => effects.find((e): e is Extract<Effect, { type: T }> => e.type === type);
  if (has("startTask")) return "tâche lancée";
  if (has("open")) return "commande rapide";
  if (has("growth")) return "commande de l'application";
  if (has("stopTask")) return "arrêt demandé";
  const answer = has("answer");
  if (answer) return answer.ok ? "confirmation acceptée" : "confirmation refusée";
  if (after.phase === "ecoute" && before.phase !== "ecoute") return "écoute la commande…";
  if (before.phase === "ecoute" && after.phase === "veille") return "écoute annulée";
  if (before.phase === "annonce" && after.phase === "veille") return "annonce fermée";
  if (before.phase === "confirmation" && h.confirm && !before.asked) return "ignoré (question pas encore finie)";
  if (BUSY.has(before.phase)) return "ignoré (tâche en cours)";
  if (before.phase === "ecoute") return "ignoré (rien de compris)";
  if (!h.wake) return "ignoré (pas de « Grand Sage »)";
  return "ignoré";
}
