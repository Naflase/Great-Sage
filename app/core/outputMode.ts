import type { Category } from "./activity.js";

export type Output = "voix" | "ecrit" | "silence";
export type Channel = "voix" | "ecrit" | "attente";
export type AideCode = "direct" | "apprendre";

/** How a request is shown: a small card beside the orb, or the full-screen scene. */
export type Affichage = "discret" | "scene";
export const isAffichage = (v: unknown): v is Affichage => v === "discret" || v === "scene";

/** Where the orb sits, as fractions of the room it can move in: still on screen when the screen changes size. */
export interface OrbPlace { x: number; y: number }

/** A stored or received place, or null (the default corner) for anything that is not two numbers within 0..1. */
export function orbPlace(v: unknown): OrbPlace | null {
  if (!v || typeof v !== "object") return null;
  const { x, y } = v as Record<string, unknown>;
  const ok = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1; // NaN fails both
  return ok(x) && ok(y) ? { x, y } : null;
}

export const isAideCode = (v: unknown): v is AideCode => v === "direct" || v === "apprendre";

export interface OutputState {
  manual: boolean;
  category: Category;
}

export const HELD_MAX = 3;

export function outputOf(s: OutputState): Output {
  if (s.category === "video") return "silence";
  return s.manual || s.category === "jeu" ? "ecrit" : "voix";
}

export function autoMuted(s: OutputState): boolean {
  return s.category === "jeu";
}

export function channelFor(out: Output, solicited: boolean): Channel {
  return out === "silence" ? (solicited ? "ecrit" : "attente") : out;
}

export function keepNewest<T>(queue: readonly T[], max = HELD_MAX): T[] {
  if (!Number.isFinite(max) || !Number.isInteger(max)) return queue.slice(-HELD_MAX);
  return max <= 0 ? [] : queue.slice(-max);
}
