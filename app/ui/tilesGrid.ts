// The contagion of the evolution (T1 9 x 9, then T2 12 x 12): one SVG grid of tiles, failure spreads from the seeds.
// One CSS integer (@property --front) is stepped by ONE animation; each tile's red layer, its 再 -> 敗 and its pop come
// from its distance --d. The final state is the attribute data-state="done" (also what reduced motion shows at once).
// Pace: the front moves at most 3 times per second, nothing uses animation-delay, nothing is transitioned in JS.
import { all, cancelWithin, hold, play, reduced } from "./motion.js";

const NS = "http://www.w3.org/2000/svg";
const W = 1280, H = 720;
const STEP_MS = 340; // 2.94 changes per second at most
const POP_MS = 300;
const STAMP_MS = 340, BANNER_MS = 300, OUT_MS = 400, HOLD_MS = 300;
const EASE = "cubic-bezier(.2,.9,.3,1.15)";

/** The app's seed rule: the failure starts on these tiles. */
const isSeed = (r: number, c: number): boolean => (r * 3 + c * 5) % 5 === 0;

/** Distance of each tile (row-major) to the contagion: 0 for a seed, else the Manhattan distance to the nearest seed,
 *  +1 on some tiles so the front is ragged (like the app's former 55 % pick). */
export function tileDistances(n: number): number[] {
  const seeds: Array<[number, number]> = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (isSeed(r, c)) seeds.push([r, c]);
  const out: number[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let d = 99;
    for (const [sr, sc] of seeds) d = Math.min(d, Math.abs(sr - r) + Math.abs(sc - c));
    out.push(d === 0 ? 0 : d + ((r * 7 + c * 11) % 3 === 0 ? 1 : 0));
  }
  return out;
}

/** K: the last value of the front. */
export const frontMax = (d: number[]): number => d.reduce((m, x) => Math.max(m, x), 0);

export interface TilesTiming { entryMs: number; stepMs: number; waveMs: number; stampMs: number; holdMs: number; outMs: number; totalMs: number }

/** soft: the grid fades in instead of the zoom (inside the evolution, after the attempt panel). */
export function tilesTiming(n: number, o: { soft?: boolean; holdMs?: number } = {}): TilesTiming {
  const entryMs = o.soft ? 350 : n === 9 ? 450 : 400;
  const waveMs = frontMax(tileDistances(n)) * STEP_MS;
  const holdMs = o.holdMs ?? HOLD_MS;
  return { entryMs, stepMs: STEP_MS, waveMs, stampMs: STAMP_MS, holdMs, outMs: OUT_MS,
    totalMs: entryMs + waveMs + STAMP_MS + holdMs + OUT_MS };
}

const generation = new WeakMap<Element, number>();

/** Cancels the running contagion on fx (animations and pending steps). */
export function stopTiles(fx: Element | null): void {
  if (!fx) return;
  generation.set(fx, (generation.get(fx) ?? 0) + 1);
  cancelWithin(fx);
}

const div = (cls: string, parent: Element, text?: string): HTMLElement => {
  const e = parent.ownerDocument.createElement("div");
  e.className = cls;
  if (text) e.textContent = text;
  parent.appendChild(e);
  return e;
};

function build(fx: HTMLElement, n: number, soft: boolean): { cam: HTMLElement; svg: Element; stamp: HTMLElement; top: HTMLElement; bottom: HTMLElement; d: number[] } {
  const doc = fx.ownerDocument;
  const d = tileDistances(n);
  const id = `tg${n}${soft ? "s" : ""}`;
  const tw = W / n, th = H / n;
  const alive = soft
    ? '<stop offset="0" stop-color="#cdfaf3"/><stop offset=".07" stop-color="#cdfaf3"/><stop offset=".18" stop-color="#5fcfc4"/><stop offset=".48" stop-color="#17425a"/><stop offset=".85" stop-color="#07142a"/>'
    : '<stop offset="0" stop-color="#f4fffd"/><stop offset=".07" stop-color="#f4fffd"/><stop offset=".15" stop-color="#7ff0e4"/><stop offset=".45" stop-color="#17425a"/><stop offset=".85" stop-color="#07142a"/>';
  let s = `<defs><radialGradient id="${id}a" r=".72">${alive}</radialGradient>`
    + `<radialGradient id="${id}f" r=".72"><stop offset="0" stop-color="#6a2231"/><stop offset=".55" stop-color="#300b16"/><stop offset=".9" stop-color="#12040a"/></radialGradient></defs>`;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = (c * tw).toFixed(2), y = (r * th).toFixed(2), cx = (c * tw + tw / 2).toFixed(1), cy = (r * th + th / 2).toFixed(1);
    const dims = `x="${x}" y="${y}" width="${tw.toFixed(2)}" height="${th.toFixed(2)}"`;
    s += `<g class="rt" style="--d:${d[r * n + c]}"><rect class="ta" ${dims} fill="url(#${id}a)"/><rect class="tf" ${dims} fill="url(#${id}f)"/>`
      + `<text class="ka" x="${cx}" y="${cy}">再</text><text class="kf" x="${cx}" y="${cy}">敗</text></g>`;
  }
  fx.innerHTML = "";
  fx.classList.add("tg");
  fx.dataset.state = "wave";
  const cam = div("cam", fx);
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("class", "tgrid");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.innerHTML = s; // built here from numbers and fixed glyphs: no user text
  cam.appendChild(svg);
  const stamp = div("stamp", cam, "失敗");
  const top = div("banner t", cam, "FAILURE");
  const bottom = div("banner b", cam);
  bottom.appendChild(doc.createElement("span")).textContent = "FAILURE";
  return { cam, svg, stamp, top, bottom, d };
}

const shake = (cam: Element, s: number): Promise<void> => play(cam, [
  { translate: "0 0" },
  { translate: `${-s}px ${s * 0.5}px`, offset: 0.25 },
  { translate: `${s * 0.6}px ${-s * 0.4}px`, offset: 0.55 },
  { translate: "0 0" }], { duration: 300, easing: "ease-out", fill: "none" });

/** Plays the contagion on fx (the .fxl layer). Resolves true when it ran to the end (or showed the final state at once),
 *  false when it was cancelled. still: reduced animations; the OS setting is also honoured. */
export async function playTiles(fx: HTMLElement, n: number, o: { soft?: boolean; hold?: number; still?: boolean } = {}): Promise<boolean> {
  stopTiles(fx);
  const g = generation.get(fx);
  const alive = (): boolean => generation.get(fx) === g;
  const { cam, svg, stamp, top, bottom, d } = build(fx, n, o.soft === true);
  if (o.still || reduced()) { fx.dataset.state = "done"; return true; }
  const x = tilesTiming(n, { soft: o.soft, holdMs: o.hold });
  const K = frontMax(d);

  // the entry: the first tiles come in as the attempt panel left (soft: a fade, so the bright cores never fill the screen)
  await play(svg, o.soft ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: n === 9 ? "scale(3)" : "scale(.02)" }, { transform: "scale(1)" }],
    { duration: x.entryMs, easing: EASE });
  if (!alive()) return false;
  void shake(cam, 8);

  // the wave: one integer, K steps; each tile pops when the front reaches it (offsets inside one animation, no delay)
  const wave = play(svg, [{ "--front": 0 }, { "--front": K }], { duration: x.waveMs, easing: `steps(${K}, jump-end)`, fill: "forwards" });
  const D = x.waveMs + POP_MS;
  svg.querySelectorAll(".rt").forEach((el, j) => {
    const k = d[j];
    if (!k) return;
    const a = (k * x.stepMs) / D;
    const at = (ms: number): number => a + ms / D;
    void play(el, [{ transform: "scale(1)", offset: 0 }, { transform: "scale(1)", offset: a }, { transform: "scale(.8)", offset: at(90) },
      { transform: "scale(1.08)", offset: at(190) }, { transform: "scale(1)", offset: at(290) }, { transform: "scale(1)", offset: 1 }],
    { duration: D, easing: "linear", fill: "none" });
  });
  await wave;
  if (!alive()) return false;

  // the verdict: the stamp slams, the banners close
  await all([
    play(stamp, [{ opacity: 0, scale: 3 }, { opacity: 1, scale: 0.92, offset: 0.55 }, { opacity: 1, scale: 1 }], { duration: STAMP_MS, easing: EASE }),
    play(top, [{ opacity: 1, translate: "0 -110%" }, { opacity: 1, translate: "0 0" }], { duration: BANNER_MS, easing: EASE }),
    play(bottom, [{ opacity: 1, translate: "0 110%" }, { opacity: 1, translate: "0 0" }], { duration: BANNER_MS, easing: EASE })]);
  if (!alive()) return false;
  void shake(cam, 12);
  fx.dataset.state = "done";
  await hold(x.holdMs);
  if (!alive()) return false;

  // the implosion
  await play(cam, [{ scale: 1, opacity: 1 }, { scale: 0.02, opacity: 0 }], { duration: OUT_MS, easing: "cubic-bezier(.6,0,.9,.4)" });
  return alive();
}
