// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { EMPTY_SCENE, sceneAdd } from "../../core/scene.js";
import type { View } from "../../core/types.js";
import type { Frame } from "../scene/draw.js";
import { CONFIRM_ALPHA, EVOLUTION_MS, FADE_MS, SceneEngine, mountScene, sceneViewOf } from "../scene/engine.js";

function setup(labelBottom?: () => number) {
  const frames: Frame[] = [];
  let clock = 0;
  let queued: Array<() => void> = [];
  const root = { dataset: {} as Record<string, string | undefined> };
  const engine = new SceneEngine({
    drawer: { resize: () => {}, draw: (f) => frames.push({ ...f, effectStart: new Map(f.effectStart) }) },
    root, now: () => clock, labelBottom,
    raf: (cb) => { queued.push(cb); return queued.length; },
    caf: () => { queued = []; },
  });
  const step = (ms = 16) => { clock += ms; const q = queued; queued = []; q.forEach((cb) => cb()); };
  return { engine, frames, root, step, pending: () => queued.length };
}

const v = (phase: View["phase"], extra: object = {}) => ({ phase, theme: "sage" as const, scene: EMPTY_SCENE, reduced: false, ...extra });

describe("SceneEngine", () => {
  it("resumes the frozen clock without consuming effects received during confirmation", () => {
    const t = setup();
    t.engine.update(v("travail")); t.step(100);
    const before = t.frames.at(-1)!.t;
    t.engine.update(v("confirmation")); t.step(2000);
    const scene = sceneAdd(EMPTY_SCENE, { tool: "Bash", detail: "Bash ls" });
    t.engine.update(v("confirmation", { scene }));
    t.step(2000);
    t.engine.update(v("travail", { scene })); t.step(16);
    const resumed = t.frames.at(-1)!;
    expect(resumed.t).toBeCloseTo(before + 0.016);
    expect(resumed.t - resumed.effectStart.get(1)!).toBeCloseTo(0.016);
  });

  it("captures the current clock before confirmation after a long rest", () => {
    const t = setup();
    t.engine.update(v("veille"));
    t.step(60_000);
    t.engine.update(v("confirmation"));
    expect(t.frames.at(-1)!.t).toBe(60);
    t.step(2000);
    const scene = sceneAdd(EMPTY_SCENE, { tool: "Bash", detail: "Bash ls" });
    t.engine.update(v("confirmation", { scene }));
    t.step(2000);
    t.engine.update(v("travail", { scene })); t.step(16);
    const resumed = t.frames.at(-1)!;
    expect(resumed.t).toBeCloseTo(60.016);
    expect(resumed.t - resumed.effectStart.get(1)!).toBeCloseTo(0.016);
  });

  it("measures the subtitle boundary only on update and resize, never on animation frames", () => {
    const measure = vi.fn(() => 400);
    const t = setup(measure);
    t.engine.update(v("travail"));
    t.step(); t.step(); t.step();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(t.frames.at(-1)!.labelBottom).toBe(400);
    measure.mockReturnValue(300);
    t.engine.update(v("travail")); t.step(); t.step();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(t.frames.at(-1)!.labelBottom).toBe(300);
    measure.mockReturnValue(200);
    t.engine.resize(800, 600, 1); t.step(); t.step();
    expect(measure).toHaveBeenCalledTimes(3);
    expect(t.frames.at(-1)!.labelBottom).toBe(200);
  });

  it("animates only while the Sage works, and stops at rest", () => {
    const t = setup();
    t.engine.update(v("veille"));
    expect(t.pending()).toBe(0);
    expect(t.root.dataset.anim).toBe("off");
    t.engine.update(v("travail"));
    expect(t.engine.running).toBe(true);
    expect(t.root.dataset.anim).toBe("on");
    t.step(); t.step();
    expect(t.frames.filter((f) => f.alpha === 1).length).toBeGreaterThanOrEqual(2);
    expect(t.frames.at(-1)!.t).toBeGreaterThan(t.frames.at(-2)!.t);
    t.engine.update(v("veille"));
    expect(t.engine.running).toBe(false);
    expect(t.pending()).toBe(0);
    expect(t.frames.at(-1)!.alpha).toBe(0); // cleared
    expect(t.root.dataset.anim).toBe("off");
  });

  it("dims and freezes during a confirmation", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step(100);
    t.engine.update(v("confirmation"));
    expect(t.engine.running).toBe(false);
    const dim = t.frames.at(-1)!;
    expect(dim.alpha).toBe(CONFIRM_ALPHA);
    t.step(1000);
    t.engine.update(v("confirmation"));
    expect(t.frames.at(-1)!.t).toBe(dim.t); // frozen
  });

  it("the announcement keeps the scene, settling it in 0.6 s and turning until rest", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step();
    t.engine.update(v("annonce", { announce: true }));
    t.step(FADE_MS / 2);
    const mid = t.frames.at(-1)!;
    expect(mid.alpha).toBe(1);
    expect(mid.announce).toBeCloseTo(0.5, 1);
    t.step(FADE_MS);
    t.step(16);
    expect(t.frames.at(-1)!.announce).toBe(1);
    expect(t.engine.running).toBe(true); // rays keep turning while the Sage speaks
    t.engine.update(v("veille"));
    expect(t.engine.running).toBe(false);
    expect(t.frames.at(-1)!.alpha).toBe(0);
  });

  it("a quick command's announcement shows no scene", () => {
    const t = setup();
    t.engine.update(v("annonce"));
    expect(t.engine.running).toBe(false);
    expect(t.frames.at(-1)!.alpha).toBe(0);
  });

  it("a celebration shown from rest appears already settled", () => {
    const t = setup();
    t.engine.update(v("annonce", { announce: true }));
    t.step();
    expect(t.frames.at(-1)!.announce).toBe(1);
  });

  it("passes a failure on, so the scene turns red", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.engine.update(v("annonce", { announce: true, failure: true }));
    t.step();
    expect(t.frames.at(-1)!.failure).toBe(true);
  });

  it("plays the evolution once, over 4 s, then stays settled", () => {
    const t = setup();
    t.engine.update(v("annonce", { announce: true, evolution: true, theme: "raphael" }));
    t.step(EVOLUTION_MS / 2);
    expect(t.frames.at(-1)!.evolution).toBeCloseTo(0.5, 1);
    t.engine.update(v("annonce", { announce: true, evolution: true, theme: "raphael" })); // same celebration: no restart
    t.step(EVOLUTION_MS);
    expect(t.frames.at(-1)!.evolution).toBe(1);
    t.engine.update(v("veille"));
    t.engine.update(v("travail", { theme: "raphael" }));
    t.step();
    expect(t.frames.at(-1)!.evolution).toBeUndefined();
  });

  it("reduced motion shows the settled announcement and the end of the evolution, still", () => {
    const t = setup();
    t.engine.update(v("annonce", { announce: true, evolution: true, reduced: true }));
    expect(t.pending()).toBe(0);
    expect(t.frames.at(-1)).toMatchObject({ alpha: 1, announce: 1, evolution: 1 });
  });

  it("a resize at rest resizes the drawer and repaints once", () => {
    const sizes: number[][] = [];
    const frames: Frame[] = [];
    const engine = new SceneEngine({ drawer: { resize: (w, h, d) => sizes.push([w, h, d]), draw: (f) => frames.push(f) },
      root: { dataset: {} }, now: () => 0, raf: () => 1, caf: () => {} });
    engine.update(v("veille"));
    engine.resize(1920, 1080, 2);
    expect(sizes).toEqual([[1920, 1080, 2]]);
    expect(frames).toHaveLength(2);
  });

  it("reduced motion draws one still frame per update, never a loop", () => {
    const t = setup();
    t.engine.update(v("travail", { reduced: true }));
    expect(t.pending()).toBe(0);
    expect(t.frames).toHaveLength(1);
    expect(t.frames[0].alpha).toBe(1);
  });

  it("remembers when each effect appeared and forgets old ones", () => {
    const t = setup();
    let scene = sceneAdd(EMPTY_SCENE, { tool: "Bash", detail: "Bash ls" });
    t.engine.update(v("travail", { scene }));
    t.step(500);
    scene = sceneAdd(scene, { tool: "Grep", detail: 'Grep "x"' });
    t.engine.update(v("travail", { scene }));
    t.step();
    const f = t.frames.at(-1)!;
    expect(f.effectStart.get(1)).toBe(0);
    expect(f.effectStart.get(2)).toBeCloseTo(0.5, 1);
    t.engine.update(v("travail", { scene: EMPTY_SCENE }));
    t.step();
    expect(t.frames.at(-1)!.effectStart.size).toBe(0);
  });
  it("reports the average drawing time per frame", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step(); t.step(); t.step();
    expect(Number(t.root.dataset.frameMs)).toBeGreaterThanOrEqual(0);
  });
});

describe("sceneViewOf", () => {
  it("stops the canvas behind every evolution layer, including its question", () => {
    const base = { phase: "annonce", outcome: null, celebration: { kind: "evolution", step: "emb" }, growth: null } as View;
    expect(sceneViewOf(base, false)).toMatchObject({ announce: false, evolution: false });
    expect(sceneViewOf({ ...base, phase: "confirmation", celebration: null,
      confirm: { kind: "evolution" } as View["confirm"] }, false).phase).toBe("veille");
  });

  const base = { phase: "travail", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
    voiceOnline: true, micOnline: true, celebration: null, growth: null } as View;
  it("uses Raphael once evolved, and reduces motion by setting or by macOS", () => {
    expect(sceneViewOf(base, false)).toEqual({ phase: "travail", theme: "sage", scene: EMPTY_SCENE, reduced: false,
      announce: false, failure: false, evolution: false });
    expect(sceneViewOf({ ...base, growth: { evolved: true } as View["growth"] }, false).theme).toBe("raphael");
    expect(sceneViewOf({ ...base, animations: "reduit" }, false).reduced).toBe(true);
    expect(sceneViewOf(base, true).reduced).toBe(true);
  });

  it("shows the scene behind task and celebration announcements, not behind quick commands", () => {
    const annonce = { ...base, phase: "annonce" as const };
    expect(sceneViewOf(annonce, false).announce).toBe(false); // "lance YouTube"
    const done = { ...annonce, outcome: { type: "done", mode: "analyse", summary: { status: "success", jp: "", fr: "", chips: [] }, estimatedCostUsd: 0 } } as View;
    expect(sceneViewOf(done, false)).toMatchObject({ announce: true, failure: false });
    const partial = { ...done, outcome: { ...done.outcome, summary: { status: "failure", jp: "", fr: "", chips: [] } } } as View;
    expect(sceneViewOf(partial, false).failure).toBe(true);
    expect(sceneViewOf({ ...annonce, outcome: { type: "failed", reason: "x" } }, false).failure).toBe(true);
    expect(sceneViewOf({ ...annonce, celebration: { kind: "skill", nom: "x" } }, false).announce).toBe(true);
    expect(sceneViewOf({ ...annonce, celebration: { kind: "evolution", step: "emb" } }, false)).toMatchObject({ phase: "veille", announce: false, evolution: false });
    expect(sceneViewOf({ ...base, outcome: { type: "failed", reason: "x" } }, false).announce).toBe(false); // not while working
  });
});

describe("mountScene", () => {
  it("rearms the resolution query after every density change", () => {
    const listeners: Array<() => void> = [];
    const queries: string[] = [];
    const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => {
      queries.push(query);
      return { addEventListener: (_: string, cb: () => void) => listeners.push(cb),
        removeEventListener: () => {} } as unknown as MediaQueryList;
    });
    const density = vi.spyOn(window, "devicePixelRatio", "get");
    density.mockReturnValue(1);
    const canvas = document.createElement("canvas");
    canvas.getContext = (() => ({})) as unknown as typeof canvas.getContext;
    try {
      mountScene(canvas, document.createElement("div"));
      density.mockReturnValue(2); listeners[0]();
      expect(canvas.width).toBe(window.innerWidth * 2);
      expect(queries.at(-1)).toBe("(resolution: 2dppx)");
      density.mockReturnValue(1); listeners.at(-1)!();
      expect(canvas.width).toBe(window.innerWidth);
      expect(queries).toHaveLength(3);
    } finally { media.mockRestore(); density.mockRestore(); }
  });

  it("returns null without a 2D context, so the Sage works without the scene", () => {
    const canvas = document.createElement("canvas");
    (canvas as unknown as { getContext: () => null }).getContext = () => null;
    const root = document.createElement("div");
    expect(mountScene(canvas, root)).toBeNull();
    expect(root.dataset.scene).toBe("off"); // the stage takes over while the Sage thinks
  });
});
