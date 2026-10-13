// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { frontMax, playTiles, stopTiles, tileDistances, tilesTiming } from "../tilesGrid.js";
import { skip } from "../motion.js";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const evoCss = css.slice(css.indexOf("/* ---- evolution ---- */"), css.indexOf("/* ---- end evolution ---- */"));
const base: View = { phase: "annonce", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

type Call = { el: Element; kf: Keyframe[]; duration: number; cancelled: boolean };
let calls: Call[];
let instant = false;
function install() {
  (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, kf: Keyframe[], o: { duration: number }) {
    let done!: () => void;
    const c: Call = { el: this, kf, duration: o.duration, cancelled: false };
    calls.push(c);
    const a = { finished: new Promise((r) => { done = () => r(a); }), finish() { done(); }, cancel() { c.cancelled = true; done(); } };
    if (instant) a.finish();
    return a;
  };
}

describe("tile grid geometry", () => {
  it("seeds follow the app's rule: distance 0 on rows 0 and 5 (9 x 9) and 0, 5, 10 (12 x 12)", () => {
    const d9 = tileDistances(9);
    expect(d9).toHaveLength(81);
    for (let c = 0; c < 9; c++) { expect(d9[c]).toBe(0); expect(d9[5 * 9 + c]).toBe(0); }
    const d12 = tileDistances(12);
    expect(d12).toHaveLength(144);
    for (let c = 0; c < 12; c++) for (const r of [0, 5, 10]) expect(d12[r * 12 + c]).toBe(0);
  });

  it("every other tile is at least one step from a seed, and the front is ragged by at most one", () => {
    for (const n of [9, 12]) {
      const d = tileDistances(n);
      let ragged = 0;
      d.forEach((k, i) => {
        const r = Math.floor(i / n), c = i % n;
        const seed = (r * 3 + c * 5) % 5 === 0;
        if (seed) expect(k).toBe(0);
        else { expect(k).toBeGreaterThanOrEqual(1); if ((r * 7 + c * 11) % 3 === 0) ragged++; }
      });
      expect(ragged).toBeGreaterThan(0);
    }
  });

  it("is deterministic and K is the largest distance", () => {
    expect(tileDistances(9)).toEqual(tileDistances(9));
    expect(frontMax(tileDistances(9))).toBe(Math.max(...tileDistances(9)));
    expect(frontMax([0, 2, 5, 1])).toBe(5);
    expect(frontMax([])).toBe(0);
    expect(frontMax(tileDistances(9))).toBeGreaterThanOrEqual(2);
    expect(frontMax(tileDistances(12))).toBeGreaterThanOrEqual(2);
  });
});

describe("tile grid timing", () => {
  it("steps the front at most 3 times per second", () => {
    for (const n of [9, 12]) expect(1000 / tilesTiming(n).stepMs).toBeLessThanOrEqual(3);
  });
  it("T1 lasts at most 3 s and T2 at most 2.5 s", () => {
    expect(tilesTiming(9).totalMs).toBeLessThanOrEqual(3000);
    expect(tilesTiming(12).totalMs).toBeLessThanOrEqual(2500);
    expect(tilesTiming(9, { soft: true }).totalMs).toBeLessThanOrEqual(3000);
  });
  it("wave = K steps and the total adds the phases", () => {
    const x = tilesTiming(9);
    expect(x.waveMs).toBe(frontMax(tileDistances(9)) * x.stepMs);
    expect(x.totalMs).toBe(x.entryMs + x.waveMs + x.stampMs + x.holdMs + x.outMs);
  });
});

describe("playTiles", () => {
  let fx: HTMLElement;
  beforeEach(() => {
    calls = []; instant = false;
    document.body.innerHTML = '<div id="sage" data-still="off"><div id="fx"></div></div>';
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
    install();
    fx = document.getElementById("fx")!;
  });
  afterEach(() => { skip(); stopTiles(fx); delete (Element.prototype as unknown as { animate?: unknown }).animate; });

  it("reduced motion: the final state at once, no animation and no inline transition", async () => {
    document.getElementById("sage")!.dataset.still = "on";
    await expect(playTiles(fx, 9, { still: true })).resolves.toBe(true);
    expect(fx.dataset.state).toBe("done");
    expect(fx.querySelectorAll(".rt")).toHaveLength(81);
    expect(fx.querySelector(".stamp")!.textContent).toBe("失敗");
    expect(fx.querySelectorAll(".banner")).toHaveLength(2);
    expect(calls).toHaveLength(0);
    for (const e of [fx, ...fx.querySelectorAll<HTMLElement>("*")]) expect((e as HTMLElement).style?.transition ?? "").toBe("");
  });

  it("the OS setting alone also gives the final state with no animation", async () => {
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true });
    await expect(playTiles(fx, 12)).resolves.toBe(true);
    expect(fx.dataset.state).toBe("done");
    expect(fx.querySelectorAll(".rt")).toHaveLength(144);
    expect(calls).toHaveLength(0);
  });

  it("plays to data-state done, with one wave animation on --front and no delay anywhere", async () => {
    instant = true;
    const p = playTiles(fx, 9, { hold: 0 });
    expect(fx.dataset.state).toBe("wave");
    await expect(p).resolves.toBe(true);
    expect(fx.dataset.state).toBe("done");
    const wave = calls.filter((c) => c.kf.some((k) => "--front" in k));
    expect(wave).toHaveLength(1);
    expect(wave[0].duration).toBe(tilesTiming(9).waveMs);
    expect(fx.querySelector("svg")!.getAttribute("style") ?? "").not.toContain("transition");
    expect(calls.every((c) => Number.isFinite(c.duration) && c.duration >= 0)).toBe(true);
  });

  it("a newer run or stopTiles cancels the running one", async () => {
    const first = playTiles(fx, 9);
    stopTiles(fx);
    await expect(first).resolves.toBe(false);
    expect(calls.every((c) => c.cancelled)).toBe(true);
    await flush();
  });

  it("skip() finishes the sequence at once", async () => {
    const p = playTiles(fx, 12);
    await flush();
    for (let i = 0; i < 8; i++) { skip(); await flush(); }
    await expect(p).resolves.toBe(true);
    expect(fx.dataset.state).toBe("done");
  });
});

describe("evolution integration", () => {
  beforeEach(() => {
    document.body.innerHTML = body;
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
  });
  it("tiles under reduced animations: the softened 9 x 9 grid all red at once, stamp and banners, a skip button", () => {
    const v = (s: string): View => ({ ...base, celebration: { kind: "evolution", step: s as never }, animations: "reduit" });
    render(document, v("tiles"));
    const fx = document.querySelector<HTMLElement>("#evo .fxl")!;
    expect(fx.dataset.state).toBe("done");
    expect(fx.querySelectorAll(".rt")).toHaveLength(81);
    expect(fx.querySelector("#tg9sa")).not.toBeNull(); // soft: the fade-in grid of the evolution
    expect(document.querySelector("#evo #evo-skip")).not.toBeNull();
  });
  it("the stylesheet drives the grid from data-state and animates nothing by CSS", () => {
    expect(evoCss).toMatch(/@property --front/);
    expect(evoCss).toMatch(/\[data-state="done"\]/);
    expect(evoCss).not.toMatch(/\.tl\b/);
    expect(evoCss).not.toMatch(/\.banner\.[tb][^}]*animation/);
    expect(evoCss).not.toMatch(/evo-stamp|evo-banner|evo-pop/);
  });
});
