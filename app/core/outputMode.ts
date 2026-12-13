import type { Category } from "./activity.js";

export type Output = "voix" | "ecrit" | "silence";
export type Channel = "voix" | "ecrit" | "attente";
export type AideCode = "direct" | "apprendre";

/** How a request is shown: a small card beside the orb, or the full-screen scene. */
/** The card beside the orb, or the full-screen scene in one of its styles (« scene » is the first one, the classic). In the menu's order. */
export const AFFICHAGES = ["discret", "scene", "plaque", "cinema"] as const;
export type Affichage = (typeof AFFICHAGES)[number];
export const isAffichage = (v: unknown): v is Affichage => (AFFICHAGES as readonly unknown[]).includes(v);
export const nextAffichage = (v: Affichage): Affichage => AFFICHAGES[(AFFICHAGES.indexOf(v) + 1) % AFFICHAGES.length]!;
/** The full-screen scene, whatever its style; absent or « discret »: the card. */
export const isScene = (v: Affichage | undefined): boolean => v !== undefined && v !== "discret";

const STYLES: [Affichage, RegExp][] = [["scene", /^(?:classique|classic|scene|grande scene|big scene|full scene)$/], ["plaque", /^(?:plaque|plate)$/], ["cinema", /^(?:cinema|film|movie)$/], ["discret", /^(?:discret|discreet|carte|card)$/]];
/** « style cinéma », « affichage plaque », "classic style" (a normalized phrase): the whole phrase only. */
export function spokenStyle(n: string): Affichage | null {
  const m = /^(?:(?:mets?|passe|active|choisis|use|set)(?: (?:le|en|the))? )?(?:(?:style|affichage|display) (.+)|(.+) (?:style|display))$/.exec(n);
  const name = (m?.[1] ?? m?.[2])?.replace(/^(?:en|to) /, "");
  return name ? STYLES.find(([, re]) => re.test(name))?.[0] ?? null : null;
}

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
