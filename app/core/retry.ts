import type { TaskOutcome } from "../brain/events.js";
import type { Line } from "./lines.js";

/** Spec réessai §1: the first attempt plus two more. */
export const MAX_ATTEMPTS = 3;

/** What the orchestrator knows about the attempt that just ended. */
export interface AttemptInfo {
  attempt: number;
  /** a confirmation of this attempt was refused (no, click Non, or no answer) */
  refused: boolean;
  /** an improvement of the Sage's own code (projet 3c) has its own checks */
  improvement: boolean;
  sessionId: string | null;
}

/** Why another attempt is worth it (spec réessai §2), or null. */
export function retryReason(o: TaskOutcome, a: AttemptInfo): string | null {
  if (a.attempt >= MAX_ATTEMPTS || a.refused || a.improvement || !a.sessionId) return null;
  if (o.type === "done") return o.summary.status === "failure" ? o.summary.fr : null;
  if (o.type === "failed") return o.retryable === true ? o.reason : null;
  return null;
}

/** Sent in the resumed session: Claude remembers what it tried, looks for the cause and fixes it. */
export function retryPrompt(reason: string, attempt: number): string {
  return `La tentative précédente a échoué : ${reason} Trouve la cause de cet échec et corrige-la pour réussir la tâche ; `
    + `si cette approche ne peut pas aboutir, essaie-en une autre. Tentative ${attempt}/${MAX_ATTEMPTS}.`;
}

export function retryLine(attempt: number): Line {
  return { jp: "失敗。再度実行します。", fr: `Échec — nouvelle tentative (${attempt}/${MAX_ATTEMPTS})` };
}
