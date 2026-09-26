import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, sceneAdd } from "../../core/scene.js";
import { BAND_WORDS, CanvasDrawer, PLATES, type Surface } from "../scene/draw.js";
import { PANEL_SPACE, layout } from "../scene/geometry.js";

/** Records every canvas call; any method exists and gradients accept colour stops. */
function fakeSurface(log: string[][] = []): Surface {
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === "measureText") return (t: string) => ({ width: t.length * 10 });
      if (prop.startsWith("create")) return () => gradient;
      return (...args: unknown[]) => { log.push([prop, ...args.map(String)]); };
    },
    set(target, prop: string, value) { target[prop] = value; if (prop === "textAlign" || prop === "strokeStyle" || prop === "fillStyle") log.push([prop, String(value)]); return true; },
  });
  return { canvas: { width: 0, height: 0 }, ctx: ctx as unknown as CanvasRenderingContext2D };
}

const frame = (over: object = {}) => ({ t: 1, theme: "sage" as const, scene: EMPTY_SCENE, alpha: 1, scale: 1, effectStart: new Map(), ...over });

describe("CanvasDrawer", () => {
  it("sizes the canvas for the pixel density", () => {
    const target = fakeSurface();
    new CanvasDrawer(target, () => fakeSurface()).resize(1440, 900, 2);
    expect(target.canvas).toEqual({ width: 2880, height: 1800 });
  });

  it("an invisible frame only clears the canvas", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
    d.resize(800, 600, 1);
    d.draw(frame({ alpha: 0 }));
    expect(log.map((l) => l[0])).toEqual(["setTransform", "clearRect"]);
  });

  it("draws both themes, with file names as plain text, without throwing", () => {
    for (const theme of ["sage", "raphael"] as const) {
      const log: string[][] = [];
      const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
      d.resize(1440, 900, 2);
      let scene = sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read <b>x</b>.ts", target: "<b>x</b>.ts" });
      scene = sceneAdd(scene, { tool: "WebFetch", detail: "WebFetch a.org", target: "a.org" });
      scene = sceneAdd(scene, { tool: "Bash", detail: "Bash ls" });
      d.draw(frame({ theme, scene, effectStart: new Map([[3, 0.8]]) }));
      expect(log.some((l) => l[0] === "fillText" && l[1] === "<b>x</b>.ts")).toBe(true);
      expect(log.some((l) => l[0] === "fillText" && l[1] === "a.org")).toBe(true);
    }
  });

  it("works without off-screen canvases (no sprites), still drawing the nodes", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(800, 600, 1);
    d.draw(frame({ scene: sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read a.ts", target: "a.ts" }) }));
    expect(log.some((l) => l[0] === "fillText" && l[1] === "a.ts")).toBe(true);
  });

  it("files of the same folder, lit together, get their names on different lines", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    let scene = sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read package.json", target: "package.json" });
    scene = sceneAdd(scene, { tool: "Read", detail: "Read README.md", target: "README.md" });
    d.draw(frame({ scene }));
    const ys = log.filter((l) => l[0] === "fillText" && (l[1] === "package.json" || l[1] === "README.md")).map((l) => Number(l[3]));
    expect(ys).toHaveLength(2);
    expect(Math.abs(ys[0] - ys[1])).toBeGreaterThanOrEqual(15 * layout(1440, 900).s); // at least one line of text
  });

  it("with reduced motion only the latest file shows its name", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    let scene = EMPTY_SCENE;
    for (const f of ["a.ts", "b.ts", "c.ts"]) scene = sceneAdd(scene, { tool: "Read", detail: `Read ${f}`, target: f });
    d.draw(frame({ t: 0, scene, reduced: true }));
    expect(log.filter((l) => l[0] === "fillText" && /^[abc]\.ts$/.test(l[1])).map((l) => l[1])).toEqual(["c.ts"]);
  });

  it("a name that would run under the panel is written on the other side of its node", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1512, 944, 1);
    const item = { id: 1, kind: "web" as const, key: "w:developer.mozilla.org", label: "developer.mozilla.org", ring: 4 as const,
      angle: 0, status: "read" as const, detail: "", details: [] };
    d.draw(frame({ scene: { items: [item], effects: [], seq: 1 } }));
    const i = log.findIndex((l) => l[0] === "fillText" && l[1] === "developer.mozilla.org");
    const align = log.slice(0, i).filter((l) => l[0] === "textAlign").at(-1)?.[1];
    const x = Number(log[i][2]);
    const end = align === "right" ? x : x + "developer.mozilla.org".length * 10;
    expect(end).toBeLessThanOrEqual(1512 - PANEL_SPACE);
  });

  it("a failed announcement turns the scene red", () => {
    for (const theme of ["sage", "raphael"] as const) {
      const log: string[][] = [];
      const d = new CanvasDrawer(fakeSurface(log), () => null);
      d.resize(1440, 900, 1);
      d.draw(frame({ theme, announce: 1, failure: true }));
      const strokes = log.filter((l) => l[0] === "strokeStyle").map((l) => l[1]);
      expect(strokes).toContain("#ff5a6e");
      expect(strokes).not.toContain(theme === "sage" ? "#6ff5e8" : "#ffc94a");
    }
  });

  it("the announcement fades the files away", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    d.draw(frame({ announce: 1, scene: sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read a.ts", target: "a.ts" }) }));
    expect(log.some((l) => l[0] === "fillText" && l[1] === "a.ts")).toBe(false);
  });

  it("mid-evolution draws both worlds and a white flash", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    d.draw(frame({ theme: "raphael", announce: 1, evolution: 0.5 }));
    const strokes = log.filter((l) => l[0] === "strokeStyle").map((l) => l[1]);
    expect(strokes).toContain("#6ff5e8"); // Great Sage gyroscope, dissolving
    expect(log.some((l) => l[0] === "fillText" && l[1] === "叡")).toBe(true); // Raphael's plates, appearing
    expect(log.some((l) => l[0] === "fillStyle" && l[1] === "#ffffff")).toBe(true); // flash
  });

  it("uses our own words and plates", () => {
    expect(BAND_WORDS).toContain("Sapientia · Memoria · Veritas · Lumen");
    expect(PLATES).toEqual(["叡智解析演算", "記憶観測並列"]);
  });
});
