import { t, formatCount } from "./i18n.js";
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
  /** attempts allowed for this task (Indomptable, Inaltérable…); MAX_ATTEMPTS by default */
  max?: number;
  /** network cuts a skill lets the Sage retry (Résistance réseau), and those already retried */
  network?: { allowed: number; used: number };
}

export const NETWORK_FAILURE = /r[ée]seau|network|fetch failed|ECONN\w*|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|hors ligne|offline/i;
export const isNetworkFailure = (reason: string): boolean => NETWORK_FAILURE.test(reason);

/** Why another attempt is worth it (spec réessai §2), or null. */
export function retryReason(o: TaskOutcome, a: AttemptInfo): string | null {
  if (a.attempt >= (a.max ?? MAX_ATTEMPTS) || a.refused || a.improvement || !a.sessionId) return null;
  if (o.type === "done") return o.summary.status === "failure" ? o.summary.fr : null;
  if (o.type === "failed") {
    if (o.retryable === true) return o.reason;
    return a.network && a.network.used < a.network.allowed && isNetworkFailure(o.reason) ? o.reason : null;
  }
  return null;
}

/** Sent in the resumed session: Claude remembers what it tried, looks for the cause and fixes it. */
export function retryPrompt(reason: string, attempt: number, max = MAX_ATTEMPTS): string {
  return `La tentative précédente a échoué : ${reason} Trouve la cause de cet échec et corrige-la pour réussir la tâche ; `
    + `si cette approche ne peut pas aboutir, essaie-en une autre. Tentative ${attempt}/${max}.`;
}

/** A network cut is not a bug: the resumed session only picks the task up again. */
export function networkRetryPrompt(attempt: number, max = MAX_ATTEMPTS): string {
  return "La connexion a été coupée pendant la tentative précédente. Reprends la tâche là où elle s'était arrêtée, "
    + `sans refaire ce qui est déjà fait. Tentative ${attempt}/${max}.`;
}

export function retryLine(attempt: number, max = MAX_ATTEMPTS): Line {
  return { jp: "失敗。再度実行します。", fr: t("retry.line", { attempt: formatCount(attempt), max: formatCount(max) }) };
}
