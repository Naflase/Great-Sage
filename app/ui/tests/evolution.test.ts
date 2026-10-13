// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import { VEINS_MS, veinsTiming } from "../evolution.js";
import { tilesTiming } from "../tilesGrid.js";
import { EVOLUTION_STEPS } from "../../core/evolutionSteps.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const section = css.slice(css.indexOf("/* ---- evolution ---- */"), css.indexOf("/* ---- end evolution ---- */"));
const base: View = { phase: "annonce", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const evo = () => document.getElementById("evo")!;
const step = (s: string): View => ({ ...base, celebration: { kind: "evolution", step: s as never } });
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise<void>((r) => setTimeout(r, 0)); };
const stepMs = (name: string) => EVOLUTION_STEPS.find((s) => s.name === name)!.ms;

type Call = { el: Element; kf: Keyframe[]; duration: number };
let calls: Call[] = [];
let prm = false;
const proto = Element.prototype as unknown as { animate?: unknown };
const original = proto.animate;
function install() { // every animation finishes at once: the sequence runs to its end and every call is recorded
  proto.animate = function (this: Element, kf: Keyframe[], o: { duration: number }) {
    calls.push({ el: this, kf, duration: o.duration });
    const a = { finished: Promise.resolve(), finish() {}, cancel() {} };
    a.finished = Promise.resolve(a) as never;
    return a;
  };
}

describe("evolution screen", () => {
  beforeEach(() => {
    document.body.innerHTML = body;
    calls = []; prm = false;
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: prm });
  });
  afterEach(() => { proto.animate = original; });

  it("shows the layer of each step", () => {
    render(document, step("notice"));
    expect(evo().dataset.step).toBe("notice");
    expect(evo().querySelector(".notice .kj")!.textContent).toBe("告");
    render(document, { ...base, phase: "confirmation", confirm: { id: "evolution", kind: "evolution", detail: "", reason: "" } });
    expect(evo().dataset.step).toBe("world");
    expect(evo().querySelector("#evo-yes")).not.toBeNull();
    render(document, step("attempt"));
    expect(evo().querySelector(".panels")!.getAttribute("data-stage")).toBe("retrying");
    render(document, step("emb"));
    expect(evo().querySelector(".emb .title")!.textContent).toBe("智慧之王");
    render(document, base);
    expect(evo().dataset.step).toBe("");
  });

  it("the tiles step is the softened T1 mosaic, and its step lasts exactly the mosaic", () => {
    render(document, { ...step("tiles"), animations: "reduit" }); // still: the final state at once
    expect(evo().querySelectorAll(".fxl .rt")).toHaveLength(81);
    expect(evo().querySelector(".fxl")!.getAttribute("data-state")).toBe("done");
    expect(evo().querySelector(".fxl #tg9sa")).not.toBeNull(); // the soft gradient
    expect(stepMs("tiles")).toBe(tilesTiming(9, { soft: true, holdMs: 300 }).totalMs);
  });

  it("the veins are revealed by opacity only, and the veins step lasts exactly their timing", async () => {
    install();
    render(document, step("veins"));
    await flush();
    const fx = evo().querySelector<HTMLElement>(".fxl")!;
    expect(fx.querySelectorAll("path").length).toBeGreaterThan(20);
    for (const p of fx.querySelectorAll("path")) {
      expect(p.getAttribute("stroke-dasharray")).toBeNull();
      expect(p.getAttribute("stroke-dashoffset")).toBeNull();
    }
    const allowed = new Set(["opacity", "offset", "scale", "translate", "transform", "easing", "composite"]);
    for (const c of calls) for (const k of c.kf) for (const p of Object.keys(k)) expect(allowed, p).toContain(p);
    expect(calls.some((c) => c.el.tagName.toLowerCase() === "g" && c.kf.some((k) => "opacity" in k))).toBe(true);
    expect(fx.querySelector(".sunF")!.classList.contains("on")).toBe(true);
    expect(fx.dataset.state).toBe("done");
    expect(VEINS_MS).toBe(veinsTiming().reduce((n, x) => n + x, 0));
    const holds = calls.filter((c) => c.el.tagName === "I").reduce((n, c) => n + c.duration, 0);
    expect(holds).toBe(VEINS_MS);
    expect(stepMs("veins")).toBe(VEINS_MS);
  });

  it("reduced motion (data-still or the OS setting): the veins show the gold at once, nothing animated by JS", async () => {
    install();
    render(document, { ...step("veins"), animations: "reduit" });
    await flush();
    expect(evo().querySelector(".fxl .sunF")!.classList.contains("on")).toBe(true);
    expect(calls).toEqual([]);
    render(document, base);
    prm = true;
    render(document, step("veins"));
    await flush();
    expect(evo().querySelector(".fxl .sunF")!.classList.contains("on")).toBe(true);
    expect(calls).toEqual([]);
  });

  it("a newer step cancels the running veins", async () => {
    render(document, step("veins"));
    render(document, step("ring"));
    await flush();
    const fx = evo().querySelector<HTMLElement>(".fxl")!;
    expect(fx.dataset.state).toBe("wave"); // stopped after its first pulse: never ignites behind the ring
    expect(fx.querySelector(".sunF")!.classList.contains("on")).toBe(false);
  });

  it("one set of ids: the retry counter and the evolution panels do not collide", () => {
    render(document, step("attempt"));
    expect(document.querySelectorAll("#retry-count")).toHaveLength(0);
    expect(document.querySelectorAll("#retry .retry-count")).toHaveLength(1);
  });

  it("« Passer » is offered on every step of the sequence, not on the Notice, the question or the emblem", () => {
    const rule = section.match(/([^{}]*)\{[^}]*\}/g)!.find((r) => /\.skipb/.test(r.split("{")[0]) && /opacity:\s*1/.test(r))!;
    const sel = rule.split("{")[0];
    for (const s of ["ok", "prog", "attempt", "tiles", "veins", "ring"]) expect(sel, s).toContain(`data-step="${s}"`);
    for (const s of ["notice", "world", "emb"]) expect(sel, s).not.toContain(`data-step="${s}"`);
    render(document, step("ok"));
    expect(evo().querySelector("#evo-skip")!.textContent).toBe("Passer");
  });

  it("« Passer » is neither focusable nor clickable where it is not shown (Tab + Enter cannot skip the question)", () => {
    const hiddenRule = section.match(/#evo \.skipb \{[^}]*\}/)![0];
    expect(hiddenRule).toMatch(/visibility:\s*hidden/);
    expect(hiddenRule).toMatch(/pointer-events:\s*none/);
    const shown = section.match(/([^{}]*)\{[^}]*\}/g)!.find((r) => /\.skipb/.test(r.split("{")[0]) && /opacity:\s*1/.test(r))!;
    expect(shown).toMatch(/visibility:\s*visible/);
  });

  it("is comfortable: no white flash, slow infinite animations only, reduced motion handled", () => {
    expect(section.length).toBeGreaterThan(200);
    expect(section).not.toMatch(/background:\s*#fff\b/);
    expect(section).not.toMatch(/brightness\((?:[2-9]|1\.[1-9])/);
    for (const m of section.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(3);
    expect(section).toMatch(/prefers-reduced-motion/);
  });

  it("animates only composited properties: the bar is a scaleX, no blur, width, border-width or background-position in motion", () => {
    const frames = [...section.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)];
    expect(frames.length).toBeGreaterThan(3);
    for (const [, name, inner] of frames) {
      const props = [...inner.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(["opacity", "scale", "translate", "transform", "rotate"], `${name}: ${p}`).toContain(p);
    }
    expect(section).toMatch(/\.prog \.bar i[^}]*transform:\s*scaleX\(0\)/);
    expect(section).not.toMatch(/evo-drift/); // the stars no longer scroll their background
    // the reduced final state: a full bar, no JS-driven transition left on the gold
    expect(section).toMatch(/data-still="on"\][^{]*\.bar i[^}]*transform:\s*none/);
    expect(section).toMatch(/prefers-reduced-motion[\s\S]*\.bar i[^}]*transform:\s*none/);
  });
});
