// Pure decisions of the trust skills (lot C): confirmation proposals, effective grants, repeated tasks.
import type { Ability } from "./catalogue.js";
import type { Confirmation } from "../brain/settings.js";
import { type Grants, NO_GRANTS } from "../brain/policy.js";
import { MASKED_COMMAND, commandText, type JournalData } from "./journal.js";
import { formatCount, t } from "./i18n.js";
import { norm } from "./quick.js";
import type { Detected } from "./detectors.js";
import type { Observations } from "./suggestions.js";

export const REFUSALS_FOR_SAFER = 5;
export const OKS_FOR_AUTO = 50;
export const TRUST_WINDOW_DAYS = 14;
export const REPEAT_ACCEPT_ALL = 3;
const DAY = 24 * 60 * 60 * 1000;
const within = (iso: string, now: Date, days: number) => now.getTime() - new Date(iso).getTime() <= days * DAY;

/** ISO 8601 week key, e.g. 2026-W37 (local time). */
function isoWeek(d: Date): string {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const week = Math.ceil(((x.getTime() - Date.UTC(x.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
  return `${x.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function detectTrust(o: Observations, now: Date, current: { confirmation: Confirmation }, can: ReadonlySet<Ability>): Detected[] {
  const recent = o.confirmations.filter((c) => within(c.date, now, TRUST_WINDOW_DAYS));
  const refused = recent.filter((c) => !c.ok).length;
  const oks = recent.length - refused;
  const found: Detected[] = [];
  if (can.has("discernement") && refused >= REFUSALS_FOR_SAFER && current.confirmation !== "toujours") {
    const niveau = current.confirmation === "auto" ? "risque" : "toujours";
    found.push({ cle: `confirmation:${niveau}:${isoWeek(now)}`, famille: "reglage", titre: t("detectors.saferTitle"),
      detail: t("detectors.saferDetail", { count: formatCount(refused) }), action: { type: "confirmation", niveau } });
  }
  if (can.has("proposer-auto") && current.confirmation === "risque" && oks >= OKS_FOR_AUTO && refused === 0) {
    found.push({ cle: "confirmation:auto", famille: "reglage", titre: t("detectors.autoTitle"),
      detail: t("detectors.autoDetail", { count: formatCount(oks) }), action: { type: "confirmation", niveau: "auto" } });
  }
  return found;
}

export function effectiveGrants(settings: Grants, can: ReadonlySet<Ability>): Grants {
  return {
    webSearch: settings.webSearch && can.has("recherche-libre"),
    webFetch: settings.webFetch && can.has("lecture-web-libre"),
    subagents: settings.subagents && can.has("sous-agents"),
  };
}

export function repeatedTask(j: JournalData, command: string, now: Date): boolean {
  const text = commandText(command);
  if (text === MASKED_COMMAND) return false;
  const k = norm(text);
  const n = j.entries.filter((e) => e.type === "tache" && e.issue === "reussie" && e.toutAccepte === true
    && within(e.date, now, TRUST_WINDOW_DAYS) && norm(commandText(e.texte)) === k).length;
  return n >= REPEAT_ACCEPT_ALL;
}

/** The grants a task gets, or undefined when none is on (the brain then runs exactly as without the skills). */
export function taskGrants(settings: Grants | undefined, can: ReadonlySet<Ability>): Grants | undefined {
  const g = effectiveGrants(settings ?? NO_GRANTS, can);
  return g.webSearch || g.webFetch || g.subagents ? g : undefined;
}

/** Lien de confiance: a repeated request is offered « tout accepter » before its first ordinary question. */
export function offersUsualTask(j: JournalData | null, command: string, now: Date, can: ReadonlySet<Ability>): boolean {
  return can.has("tache-repetee") && j !== null && repeatedTask(j, command, now);
}

/**
 * Lien de confiance: the « tâche habituelle » question comes before the first ordinary question (`auto`: « tout accepter »
 * would answer it) of a usual task, and again when a video put it aside unanswered (`shown`: it is still on screen).
 */
export function asksUsualTask(q: { auto?: boolean }, task: { acceptAll: boolean; usual?: "due" | "asked" | "answered" }, shown: boolean): boolean {
  return q.auto === true && !task.acceptAll && (task.usual === "due" || (task.usual === "asked" && !shown));
}

/** The level an accepted confirmation proposal sets; none (detectSelf's proposal, an older file) or an unknown one is « risque ». */
export function proposedLevel(niveau: unknown): Confirmation {
  return niveau === "toujours" || niveau === "auto" ? niveau : "risque";
}
