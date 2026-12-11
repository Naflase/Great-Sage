import type { Category } from "./activity.js";

export type Output = "voix" | "ecrit" | "silence";
export type Channel = "voix" | "ecrit" | "attente";
export type AideCode = "direct" | "apprendre";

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
