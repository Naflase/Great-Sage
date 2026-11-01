import type { LearnProject } from "./learnStore.js";
import { PLUS_TARD_MAX } from "./learnTypes.js";
import type { Output } from "./outputMode.js";
import { dayKey } from "./rituals.js";

export interface LearnCtx {
  now: number; output: Output; auto: boolean; pauseJusqua: number | null;
  extensionVivante: boolean; fichiersFeuille: number;
}
// Runner contract: after the user accepts an offer call resetPlusTard, and once
// "Que veux-tu construire ?" has been asked (panel or note) call markObjectifDemande.
// "note" / "demanderObjectifNote" = written note only, never a panel order.
export type Announce = "annoncer" | "demanderObjectif" | "note" | "demanderObjectifNote" | "attendre" | "rien";

const paused = (ctx: LearnCtx): boolean => ctx.pauseJusqua !== null && ctx.pauseJusqua > ctx.now;
/** The Sage's day (rituals.dayKey, starts at 5:00) of a stored day or ISO time; null when unreadable. */
const dayOf = (v: string | null): string | null => {
  if (v === null) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const at = Date.parse(v);
  return Number.isFinite(at) ? dayKey(at) : null;
};
const deferred = (p: LearnProject, now: number): boolean => dayOf(p.dernierPlusTard) === dayKey(now);

/** The announce of an earlier day got no answer (neither a mode nor « Plus tard » that day): it counts as « Plus tard ». */
export function unanswered(p: LearnProject, now: number): boolean {
  const day = dayOf(p.annonce);
  if (p.mode !== null || day === null || day >= dayKey(now)) return false;
  const later = dayOf(p.dernierPlusTard);
  return later === null || later < day;
}

export function onProjectOpen(p: LearnProject | null, ctx: LearnCtx): Announce {
  if (!ctx.auto || paused(ctx) || p?.mode === "non" || p?.mode === "direct") return "rien";
  if (p && deferred(p, ctx.now)) return "rien";
  const today = dayKey(ctx.now);
  // a project of unknown mode is announced again another day, until PLUS_TARD_MAX « Plus tard » (then the offer to stop applies)
  const announce = !p || (p.mode === null && (p.annonce === null || (dayOf(p.annonce) !== today && p.plusTard < PLUS_TARD_MAX)));
  // the goal is asked at most once a day while no roadmap exists
  const goal = p?.mode === "apprendre" && p.feuille === null && ctx.fichiersFeuille === 0 && dayOf(p.objectifDemande) !== today;
  const action: Announce = announce ? "annoncer" : goal ? "demanderObjectif" : "rien";
  if (action === "rien") return action;
  if (ctx.output === "silence") return "attendre";
  if (ctx.output === "ecrit") return action === "annoncer" ? "note" : "demanderObjectifNote";
  return action;
}

export function resetPlusTard(p: LearnProject): LearnProject {
  return { ...p, plusTard: 0 };
}

export function markObjectifDemande(p: LearnProject, now: Date | string): LearnProject {
  return { ...p, objectifDemande: typeof now === "string" ? now : now.toISOString() };
}

export function afterPlusTard(p: LearnProject, now: number): { projet: LearnProject; proposerDesactiver: boolean } {
  const plusTard = Math.min(PLUS_TARD_MAX, p.plusTard + 1);
  return { projet: { ...p, plusTard, dernierPlusTard: dayKey(now) }, proposerDesactiver: plusTard >= PLUS_TARD_MAX };
}

/** No answer to the announce: one « Plus tard », dated on the announce's own day (so another day may announce again). */
export function silentAnnounce(p: LearnProject, now: number): LearnProject {
  const annonce = p.annonce ?? new Date(now).toISOString();
  const projet = afterPlusTard({ ...p, annonce }, now).projet;
  return { ...projet, dernierPlusTard: dayOf(annonce) ?? dayKey(now) };
}

export function canPropose(p: LearnProject, ctx: LearnCtx): "oui" | "note" | "attendre" | "non" {
  if (!ctx.auto || p.mode !== "apprendre" || paused(ctx) || !ctx.extensionVivante || deferred(p, ctx.now)) return "non";
  if (ctx.output === "silence") return "attendre";
  return ctx.output === "ecrit" ? "note" : "oui";
}

export function mayExplain(p: LearnProject | null, ctx: LearnCtx, demande: boolean): boolean {
  if (p?.mode === "non" || ctx.output === "silence" || !ctx.extensionVivante) return false;
  return demande || (p !== null && canPropose(p, ctx) !== "non");
}

export function canVerify(p: LearnProject, ctx: LearnCtx): boolean {
  // `auto` only stops the automatic announce: a step is still checked
  return p.mode === "apprendre" && !paused(ctx) && ctx.extensionVivante && ctx.output !== "silence";
}

export function testsPermission(projet: string, testsAuto: readonly string[]): "confirmer" | "auto" {
  return testsAuto.includes(projet) ? "auto" : "confirmer";
}
