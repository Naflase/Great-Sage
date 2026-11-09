// Motion kit: WAAPI helpers, no dependency. Reduced motion (data-still on #sage, or the OS setting)
// applies the final state at once: nothing is animated and every promise resolves immediately.
type Anim = Animation;
const running = new Map<Anim, Element>();
let clock: HTMLElement | null = null;

export function reduced(): boolean {
  const root = typeof document === "undefined" ? null : document.getElementById("sage");
  if (root?.dataset.still === "on") return true;
  try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function start(el: Element | null, kf: Keyframe[], o: KeyframeAnimationOptions): Anim | null {
  if (!el || typeof el.animate !== "function" || reduced()) return null;
  const a = el.animate(kf, o);
  running.set(a, el);
  const drop = () => { running.delete(a); };
  a.finished.then(drop, drop);
  return a;
}

/** Plays keyframes on el; resolves when finished (at once if reduced, cancelled or unsupported). */
export function play(el: Element | null, kf: Keyframe[], options: number | KeyframeAnimationOptions): Promise<void> {
  const o = typeof options === "number" ? { duration: options } : options;
  const a = start(el, kf, { fill: "both", easing: "ease-out", ...o });
  return a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
}

/** Starts an endless animation on el, owned by the kit: skip() and cancelWithin() stop it. null when reduced or unsupported. */
export function loop(el: Element | null, kf: Keyframe[], o: KeyframeAnimationOptions): Anim | null {
  const a = start(el, kf, { ...o, iterations: Infinity });
  a?.finished.catch(() => { /* cancelled: expected */ });
  return a;
}

/** A pause on the same clock as the animations (pause, rate and skip() apply), never setTimeout. */
export function hold(ms: number): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (!clock || !clock.isConnected) {
    clock = document.createElement("i");
    clock.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
    document.body.appendChild(clock);
  }
  const a = start(clock, [{ opacity: 0 }, { opacity: 0 }], { duration: ms });
  return a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
}

/** Waits for several plays / holds. */
export function all(list: Array<Promise<void> | null | undefined>): Promise<void> {
  return Promise.all(list.filter(Boolean)).then(() => undefined);
}

/** Finishes every running animation immediately (infinite ones cannot finish: cancelled). */
export function skip(): void {
  for (const a of [...running.keys()]) {
    try { a.finish(); } catch { try { a.cancel(); } catch { /* already gone */ } }
  }
  running.clear();
}

/** Cancels the running animations on root and its descendants (except those in keep): their effects are gone, the promises resolve. */
export function cancelWithin(root: Element, keep?: ReadonlySet<Anim>): void {
  for (const [a, el] of [...running]) {
    if ((el !== root && !root.contains(el)) || keep?.has(a)) continue;
    running.delete(a);
    try { a.cancel(); } catch { /* already gone */ }
  }
}
