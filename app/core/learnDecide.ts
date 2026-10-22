import { dayKey } from "./journal.js";
import type { LearnProject } from "./learnStore.js";
import { PLUS_TARD_MAX } from "./learnTypes.js";
import type { Output } from "./outputMode.js";

export interface LearnCtx {
  now: number; output: Output; auto: boolean; pauseJusqua: number | null;
  extensionVivante: boolean; fichiersFeuille: number;
}
export type Announce = "annoncer" | "demanderObjectif" | "attendre" | "rien";

const paused = (ctx: LearnCtx): boolean => ctx.pauseJusqua !== null && ctx.pauseJusqua > ctx.now;
const deferred = (p: LearnProject, now: number): boolean => {
  if (p.dernierPlusTard === null) return false;
  const jour = p.dernierPlusTard.length === 10 ? p.dernierPlusTard : dayKey(new Date(p.dernierPlusTard));
  return jour === dayKey(new Date(now));
};

export function onProjectOpen(p: LearnProject | null, ctx: LearnCtx): Announce {
  if (!ctx.auto || paused(ctx) || p?.mode === "non" || p?.mode === "direct") return "rien";
  if (p && deferred(p, ctx.now)) return "rien";
  const action: Announce = !p || (p.mode === null && p.annonce === null) ? "annoncer"
    : p.mode === "apprendre" && p.feuille === null && p.objectifDemande === null && ctx.fichiersFeuille === 0 ? "demanderObjectif" : "rien";
  if (action === "rien") return action;
  if (ctx.output === "silence") return "attendre";
  // Written output is handled as a note by the runner, never as a panel order.
  return ctx.output === "ecrit" ? "rien" : action;
}

export function afterPlusTard(p: LearnProject, now: number): { projet: LearnProject; proposerDesactiver: boolean } {
  const plusTard = Math.min(PLUS_TARD_MAX, p.plusTard + 1);
  return { projet: { ...p, plusTard, dernierPlusTard: dayKey(new Date(now)) }, proposerDesactiver: plusTard >= PLUS_TARD_MAX };
}

export function silentAnnounce(p: LearnProject, now: number): LearnProject {
  return afterPlusTard({ ...p, annonce: p.annonce ?? new Date(now).toISOString() }, now).projet;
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
  return ctx.auto && p.mode === "apprendre" && !paused(ctx) && ctx.extensionVivante && ctx.output !== "silence";
}

export function testsPermission(projet: string, testsAuto: readonly string[]): "confirmer" | "auto" {
  return testsAuto.includes(projet) ? "auto" : "confirmer";
}
