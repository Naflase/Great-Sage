// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HERALD_MS, HERALD_SUGGESTION_MS } from "../../core/ranks.js";
import { heraldTimings, playHerald, stopHerald } from "../heraldMotion.js";
import { skip } from "../motion.js";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const $ = (id: string) => document.getElementById(id)!;
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const skill: View = { ...base, phase: "annonce", celebration: { kind: "skill", nom: "解析者 · Analyste", rang: "unique", motif: "acquisition" } };
const suggestion: View = { ...base, phase: "confirmation", confirm: { id: "s1", kind: "suggestion", detail: "Lancer les tests ?", reason: "" } };

type Call = { el: Element; kf: Keyframe[]; duration: number; cancelled: boolean };
let calls: Call[];
let instant = false;
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function install() {
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (this: Element, kf: Keyframe[], o: { duration: number }) {
    let done!: () => void;
    const c: Call = { el: this, kf, duration: o.duration, cancelled: false };
    calls.push(c);
    const a = { finished: new Promise((r) => { done = () => r(a); }), finish() { done(); }, cancel() { c.cancelled = true; done(); } };
    if (instant) a.finish();
    return a;
  };
}

describe("heraldMotion timings", () => {
  it("the skill name is readable within 2.2 s and the herald ends at 3.0 s", () => {
    const x = heraldTimings("skill", { totalMs: HERALD_MS });
    expect(x.nameVisibleMs).toBeLessThanOrEqual(2200);
    expect(x.nameVisibleMs).toBe(1600);
    expect(x.totalMs).toBe(3000);
  });
  it("the suggestion herald lasts 2.6 s with the name readable at the same moment", () => {
    const x = heraldTimings("suggestion", { totalMs: HERALD_SUGGESTION_MS });
    expect(x.totalMs).toBe(2600);
    expect(x.nameVisibleMs).toBeLessThanOrEqual(2200);
  });
  it("the Éveil éclair factor shortens every step, the long announcement keeps the same rhythm and holds longer", () => {
    const fast = heraldTimings("skill", { totalMs: HERALD_MS * 0.75 });
    expect(fast.totalMs).toBe(2250);
    expect(fast.nameVisibleMs).toBeLessThan(1600);
    const long = heraldTimings("skill", { totalMs: 6400, soft: true });
    expect(long.totalMs).toBe(6400);
    expect(long.nameVisibleMs).toBeLessThanOrEqual(2200);
    expect(long.holdMs).toBeGreaterThan(3000);
  });
  it("the growth herald keeps its 1.85 s clearing point (the panel enters as it fades)", () => {
    const x = heraldTimings("growth", { totalMs: 2200 });
    expect(x.totalMs - x.outMs).toBe(1850);
  });
  it("every step adds up to the total", () => {
    for (const [k, ms, soft] of [["skill", 3000, false], ["skill", 2250, false], ["skill", 6400, true], ["suggestion", 2600, false], ["growth", 2200, false]] as const) {
      const x = heraldTimings(k, { totalMs: ms, soft });
      expect(x.nameVisibleMs + x.holdMs + x.outMs, `${k} ${ms}`).toBe(ms);
    }
  });
});

describe("heraldMotion playback", () => {
  beforeEach(() => {
    calls = []; instant = false;
    document.body.innerHTML = body;
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false });
    install();
  });
  afterEach(() => { skip(); });

  it("plays the opacity / transform sequence when the kind changes, once per announcement", async () => {
    instant = true;
    render(document, skill);
    await flush();
    const n = calls.length;
    expect(n).toBeGreaterThan(0);
    render(document, skill);
    expect(calls).toHaveLength(n);
    for (const c of calls) for (const f of c.kf) for (const k of Object.keys(f)) {
      expect(["opacity", "translate", "scale", "rotate", "offset", "easing"], `${k}`).toContain(k);
    }
  });

  it("the suggestion herald plays through the same sequence", async () => {
    instant = true;
    render(document, suggestion);
    await flush();
    expect($("herald").dataset.kind).toBe("suggestion");
    expect(calls.some((c) => c.el.classList.contains("t"))).toBe(true);
  });

  it("the rays rise softly: raysB reaches at most 0.5, and no bright burst ranks rise in under 1 s", async () => {
    instant = true;
    render(document, skill);
    await flush();
    const b = calls.find((c) => c.el.classList.contains("raysB"))!;
    expect(Math.max(...b.kf.map((f) => Number(f.opacity ?? 0)))).toBeLessThanOrEqual(0.5);
    document.body.innerHTML = body;
    calls = [];
    render(document, { ...skill, celebration: { kind: "skill", nom: "x", rang: "origine", motif: "fusion" } });
    await flush();
    for (const cls of ["raysA", "raysB"]) {
      const r = calls.find((c) => c.el.classList.contains(cls))!;
      expect(r.duration, cls).toBeGreaterThanOrEqual(1000);
      expect(Math.max(...r.kf.map((f) => Number(f.opacity ?? 0))), cls).toBeLessThanOrEqual(0.7);
    }
  });

  it("reduced motion: no animation is created and the final state comes from the stylesheet", () => {
    $("sage").dataset.still = "on";
    render(document, { ...skill, animations: "reduit" });
    expect(calls).toHaveLength(0);
    expect($("herald").dataset.kind).toBe("skill");
    const rule = /#sage\[data-still="on"\] :is\(#herald \.dm, #herald \.t, #herald \.raysB[^)]*\)\s*\{[^}]*opacity:\s*1/.exec(css);
    expect(rule).not.toBeNull();
    expect(/#herald \.t \{[^}]*opacity: 0/.test(css)).toBe(true); // hidden by default: only the final state shows
  });

  it("leaving the herald cancels its animations; a new one starts clean", () => {
    render(document, skill);
    const first = calls.length;
    render(document, base);
    expect(calls.slice(0, first).filter((c) => $("herald").contains(c.el)).every((c) => c.cancelled)).toBe(true);
    render(document, suggestion);
    expect(calls.length).toBeGreaterThan(first);
  });

  it("stopHerald and playHerald are safe on a missing element", async () => {
    expect(() => stopHerald(null)).not.toThrow();
    await expect(playHerald(null, "skill", { totalMs: 3000 })).resolves.toBeUndefined();
  });
});

describe("herald stylesheet", () => {
  const rules = () => css.split("\n").filter((l) => /#herald/.test(l)).join("\n");
  it("has no animation-delay (no delay in a shorthand either) and no animation left on the herald", () => {
    expect(rules()).not.toMatch(/animation-delay/);
    expect(rules()).not.toMatch(/animation:/);
    expect(css).not.toMatch(/@keyframes h-(in|l|r|dm|burst|t|gold)\b/);
  });
  it("keeps the colours, ranks and the wrapped name", () => {
    expect(css).toContain('#herald[data-rank="unique"] { --e: #b98cff; }');
    expect(css).toMatch(/#herald \.t \{[^}]*max-width:\s*70vw/);
  });
});
