// The herald of a skill announcement, of a suggestion and of the Croissance screen: kanji close in, the diamond opens,
// the name appears, then the whole scene fades. Opacity and transform only, no animation-delay (each step awaits the
// previous one on the motion kit's clock), soft rays, and nothing is animated under reduced motion (final state in sage.css).
import { HERALD_MS, HERALD_SUGGESTION_MS } from "../core/ranks.js";
import { all, cancelWithin, hold, play, reduced } from "./motion.js";

export type HeraldKind = "skill" | "suggestion" | "growth";
/** The Croissance herald clears at 1.85 s: the panel enters as it fades (growthPanel.ts PANEL_AFTER_HERALD_MS). */
export const GROWTH_HERALD_MS = 2200;

const STEP = { rays: 400, burst: 600, kanji: 700, mid: 500, gather: 800, close: 450, name: 350 };
const OUT: Record<HeraldKind, number> = { skill: 400, suggestion: 400, growth: 350 };
const BASE_TOTAL: Record<HeraldKind, number> = { skill: HERALD_MS, suggestion: HERALD_SUGGESTION_MS, growth: GROWTH_HERALD_MS };
/** Pale ranks and the long announcement: the rays take at least this long to rise, to at most SOFT_PEAK. */
const SOFT_RISE_MS = 1200;
const SOFT_PEAK = 0.7;

export interface HeraldTimings {
  gatherMs: number; closeMs: number; nameMs: number; raysMs: number; raysBMs: number; kanjiMs: number; midMs: number;
  /** the name is fully readable */
  nameVisibleMs: number; holdMs: number; outMs: number; totalMs: number;
}

/** totalMs: how long the herald lasts (heraldMs for a skill); below the base duration every step shrinks in proportion,
 *  above it (the long announcement) the same rhythm plays and the last hold lasts longer. soft: slow rays. */
export function heraldTimings(kind: HeraldKind, o: { totalMs?: number; soft?: boolean } = {}): HeraldTimings {
  const totalMs = o.totalMs ?? BASE_TOTAL[kind];
  const s = Math.min(1, totalMs / BASE_TOTAL[kind]);
  const r = (x: number): number => Math.round(x * s);
  const raysMs = o.soft ? SOFT_RISE_MS : r(STEP.rays);
  const raysBMs = o.soft ? SOFT_RISE_MS : r(STEP.burst);
  const kanjiMs = r(STEP.kanji), midMs = r(STEP.mid);
  const gatherMs = Math.max(raysMs, kanjiMs, midMs, r(STEP.gather));
  const closeMs = r(STEP.close), nameMs = r(STEP.name), outMs = r(OUT[kind]);
  const nameVisibleMs = gatherMs + closeMs + nameMs;
  return { gatherMs, closeMs, nameMs, raysMs, raysBMs, kanjiMs, midMs, nameVisibleMs, outMs, totalMs,
    holdMs: Math.max(0, totalMs - nameVisibleMs - outMs) };
}

const generation = new WeakMap<Element, number>();

/** Cancels the scene (animations and pending steps): the stylesheet's resting state shows again. */
export function stopHerald(h: Element | null): void {
  if (!h) return;
  generation.set(h, (generation.get(h) ?? 0) + 1);
  delete (h as HTMLElement).dataset.done;
  cancelWithin(h);
}

/** Plays the scene on #herald; resolves when it has faded (at once, with no animation, under reduced motion). */
export async function playHerald(h: HTMLElement | null, kind: HeraldKind, o: { totalMs?: number; soft?: boolean } = {}): Promise<void> {
  if (!h) return;
  stopHerald(h);
  const g = generation.get(h);
  const alive = (): boolean => generation.get(h) === g;
  const x = heraldTimings(kind, o);
  if (reduced()) { // only the name stays (sage.css), and it goes away when the animated scene would have faded
    setTimeout(() => { if (alive()) h.dataset.done = "on"; }, x.totalMs);
    return;
  }
  const q = (sel: string): Element | null => h.querySelector(sel);
  const ease = "cubic-bezier(.2,.9,.3,1)";

  await all([
    play(q(".raysA"), [{ opacity: 0 }, { opacity: 0.6 }], x.raysMs),
    play(q(".kl"), [{ opacity: 0, translate: "-140px -50%" }, { opacity: 1, translate: "0 -50%" }], { duration: x.kanjiMs, easing: ease }),
    play(q(".kr"), [{ opacity: 0, translate: "140px -50%" }, { opacity: 1, translate: "0 -50%" }], { duration: x.kanjiMs, easing: ease }),
    play(q(".mid"), [{ opacity: 0 }, { opacity: 1 }], x.midMs),
    hold(x.gatherMs)]);
  if (!alive()) return;

  // the rays B: a slow rise to half strength (never the fast bright burst the old herald had)
  void play(q(".raysB"), [{ opacity: 0, scale: 0.85 }, { opacity: o.soft ? SOFT_PEAK : 0.5, scale: 1 }], x.raysBMs);
  await all([
    play(q(".kl"), [{ opacity: 1, translate: "0 -50%", scale: 1 }, { opacity: 0, translate: "30vw -50%", scale: 0.4 }], { duration: x.closeMs, easing: "ease-in" }),
    play(q(".kr"), [{ opacity: 1, translate: "0 -50%", scale: 1 }, { opacity: 0, translate: "-30vw -50%", scale: 0.4 }], { duration: x.closeMs, easing: "ease-in" }),
    play(q(".raysA"), [{ opacity: 0.6 }, { opacity: 0 }], x.closeMs),
    play(q(".mid"), [{ opacity: 1 }, { opacity: 0 }], Math.round(x.closeMs * 0.65)),
    play(q(".dm"), [{ opacity: 0, scale: 0, rotate: "-135deg" }, { opacity: 1, scale: 1.12, rotate: "45deg", offset: 0.7 }, { opacity: 1, scale: 1, rotate: "45deg" }], x.closeMs)]);
  if (!alive()) return;

  await play(q(".t"), [{ opacity: 0, translate: "-50% 10px" }, { opacity: 1, translate: "-50% 0" }], x.nameMs);
  if (!alive()) return;
  await hold(x.holdMs);
  if (!alive()) return;
  await play(h, [{ opacity: 1 }, { opacity: 0 }], { duration: x.outMs, easing: "ease-in" });
}
