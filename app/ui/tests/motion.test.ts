// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { all, hold, play, reduced, skip } from "../motion.js";

type Fake = { finished: Promise<unknown>; finish(): void; cancel(): void; playState: string };
let made: Fake[];
let mql: boolean;

function install(proto: object) {
  (proto as { animate: unknown }).animate = () => {
    let done!: () => void;
    const f: Fake = { playState: "running", finished: new Promise((r) => { done = () => r(f); }),
      finish() { f.playState = "finished"; done(); }, cancel() { f.playState = "idle"; } };
    made.push(f);
    return f;
  };
}

describe("motion kit", () => {
  beforeEach(() => {
    made = []; mql = false;
    document.body.innerHTML = '<div id="sage"><i id="a"></i></div>';
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: mql });
    install(HTMLElement.prototype);
  });
  afterEach(() => { skip(); });

  it("skip() finishes every running animation at once", async () => {
    const el = document.getElementById("a")!;
    const p = [play(el, [{ opacity: 0 }, { opacity: 1 }], 800), play(el, [{ opacity: 1 }, { opacity: 0 }], 600)];
    const all2 = all(p);
    expect(made.map((m) => m.playState)).toEqual(["running", "running"]);
    skip();
    expect(made.map((m) => m.playState)).toEqual(["finished", "finished"]);
    await expect(all2).resolves.toBeUndefined();
  });

  it("reduced() is true with data-still on the root or with prefers-reduced-motion", () => {
    expect(reduced()).toBe(false);
    document.getElementById("sage")!.dataset.still = "on";
    expect(reduced()).toBe(true);
    document.getElementById("sage")!.dataset.still = "off";
    expect(reduced()).toBe(false);
    mql = true;
    expect(reduced()).toBe(true);
  });

  it("creates no animation when reduced and resolves at once", async () => {
    document.getElementById("sage")!.dataset.still = "on";
    const el = document.getElementById("a")!;
    await play(el, [{ opacity: 0 }, { opacity: 1 }], 800);
    await hold(500);
    expect(made).toHaveLength(0);
  });

  it("hold() runs on the animation clock, so skip() cuts it short", async () => {
    let resolved = false;
    const h = hold(5000).then(() => { resolved = true; });
    expect(made).toHaveLength(1);
    await Promise.resolve();
    expect(resolved).toBe(false);
    skip();
    await h;
    expect(resolved).toBe(true);
  });

  it("does not throw when Element.animate is missing", async () => {
    const el = document.createElement("div");
    (el as unknown as { animate: unknown }).animate = undefined;
    await expect(play(el, [{ opacity: 0 }, { opacity: 1 }], 100)).resolves.toBeUndefined();
  });
});
