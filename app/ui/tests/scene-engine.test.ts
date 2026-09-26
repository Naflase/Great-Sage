// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, sceneAdd } from "../../core/scene.js";
import type { View } from "../../core/types.js";
import type { Frame } from "../scene/draw.js";
import { CONFIRM_ALPHA, FADE_MS, SceneEngine, mountScene, sceneViewOf } from "../scene/engine.js";

function setup() {
  const frames: Frame[] = [];
  let clock = 0;
  let queued: Array<() => void> = [];
  const root = { dataset: {} as Record<string, string | undefined> };
  const engine = new SceneEngine({
    drawer: { resize: () => {}, draw: (f) => frames.push({ ...f, effectStart: new Map(f.effectStart) }) },
    root, now: () => clock,
    raf: (cb) => { queued.push(cb); return queued.length; },
    caf: () => { queued = []; },
  });
  const step = (ms = 16) => { clock += ms; const q = queued; queued = []; q.forEach((cb) => cb()); };
  return { engine, frames, root, step, pending: () => queued.length };
}

const v = (phase: View["phase"], extra: object = {}) => ({ phase, theme: "sage" as const, scene: EMPTY_SCENE, reduced: false, ...extra });

describe("SceneEngine", () => {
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

  it("shrinks and fades for the announcement, then stops", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step();
    t.engine.update(v("annonce"));
    t.step(FADE_MS / 2);
    const mid = t.frames.at(-1)!;
    expect(mid.alpha).toBeGreaterThan(0);
    expect(mid.alpha).toBeLessThan(1);
    expect(mid.scale).toBeLessThan(1);
    t.step(FADE_MS);
    t.step(16);
    expect(t.engine.running).toBe(false);
    expect(t.frames.at(-1)!.alpha).toBe(0);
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
  const base = { phase: "travail", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
    voiceOnline: true, micOnline: true, celebration: null, growth: null } as View;
  it("uses Raphael once evolved, and reduces motion by setting or by macOS", () => {
    expect(sceneViewOf(base, false)).toEqual({ phase: "travail", theme: "sage", scene: EMPTY_SCENE, reduced: false });
    expect(sceneViewOf({ ...base, growth: { evolved: true } as View["growth"] }, false).theme).toBe("raphael");
    expect(sceneViewOf({ ...base, animations: "reduit" }, false).reduced).toBe(true);
    expect(sceneViewOf(base, true).reduced).toBe(true);
  });
});

describe("mountScene", () => {
  it("returns null without a 2D context, so the Sage works without the scene", () => {
    const canvas = document.createElement("canvas");
    (canvas as unknown as { getContext: () => null }).getContext = () => null;
    const root = document.createElement("div");
    expect(mountScene(canvas, root)).toBeNull();
    expect(root.dataset.scene).toBe("off"); // the stage takes over while the Sage thinks
  });
});
