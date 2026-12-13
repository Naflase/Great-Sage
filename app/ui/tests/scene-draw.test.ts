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
  it("keeps the bottommost name above the measured subtitle area", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1920, 600, 1);
    const item = { id: 2, kind: "web" as const, key: "w:a.org", label: "a.org", ring: 4 as const,
      angle: Math.PI / 2, status: "read" as const, detail: "", details: [] };
    d.draw(frame({ theme: "raphael", labelBottom: 400, scene: { items: [item], effects: [], seq: 2 } }));
    const text = log.find((c) => c[0] === "fillText" && c[1] === "a.org")!;
    expect(Number(text[3])).toBeLessThanOrEqual(400 - 15 * layout(1920, 600).s);
  });

  it.each([40, 0, -10])("keeps tiny-window names on canvas and staggered with subtitle top %s", (labelBottom) => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(800, 120, 1);
    const items = [1, 2, 3].map((id) => ({ id, kind: "web" as const, key: `w:${id}`, label: `${id}.org`,
      ring: 4 as const, angle: Math.PI / 2, status: "read" as const, detail: "", details: [] }));
    d.draw(frame({ theme: "raphael", labelBottom, scene: { items, effects: [], seq: 3 } }));
    const ys = log.filter((c) => c[0] === "fillText" && c[1].endsWith(".org")).map((c) => Number(c[3])).sort((a, b) => a - b);
    const s = layout(800, 120).s;
    expect(ys).toHaveLength(3);
    expect(ys[0]).toBeGreaterThanOrEqual(15 * s);
    expect(ys[2]).toBeLessThanOrEqual(120 - 15 * s);
    expect(ys[1] - ys[0]).toBeCloseTo(20 * s);
    expect(ys[2] - ys[1]).toBeCloseTo(20 * s);
    if (labelBottom > 0) expect(ys[2]).toBeLessThanOrEqual(labelBottom - 15 * s);
  });

  it("lights a reread file again after its label expired", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    const event = { tool: "Read", detail: "Read a.ts", target: "a.ts" };
    const scene = sceneAdd(EMPTY_SCENE, event);
    d.draw(frame({ t: 1, scene })); log.length = 0;
    d.draw(frame({ t: 5, scene }));
    expect(log.some((c) => c[0] === "fillText" && c[1] === "a.ts")).toBe(false);
    log.length = 0;
    d.draw(frame({ t: 6, scene: sceneAdd(scene, event) }));
    expect(log.some((c) => c[0] === "fillText" && c[1] === "a.ts")).toBe(true);
  });

  it("releases every backing canvas at rest and rebuilds at the same size on wake", () => {
    const target = fakeSurface();
    const made: Surface[] = [];
    const d = new CanvasDrawer(target, (w, h) => {
      const sf = fakeSurface(); sf.canvas.width = Math.round(w); sf.canvas.height = Math.round(h); made.push(sf); return sf;
    });
    d.resize(1440, 900, 2); d.draw(frame({ theme: "raphael" }));
    const count = made.length;
    d.draw(frame({ alpha: 0 }));
    expect(target.canvas).toEqual({ width: 0, height: 0 });
    expect(made.every((sf) => sf.canvas.width === 0 && sf.canvas.height === 0)).toBe(true);
    d.resize(800, 600, 1);
    expect(target.canvas.width).toBe(0);
    d.draw(frame({ theme: "raphael" }));
    expect(target.canvas).toEqual({ width: 800, height: 600 });
    expect(made.length).toBeGreaterThan(count);
  });

  it("renders calligraphy at Retina density but draws it at CSS size", () => {
    const surfaces: Array<{ w: number; h: number; log: string[][] }> = [];
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), (w, h) => {
      const calls: string[][] = [];
      surfaces.push({ w, h, log: calls });
      const sf = fakeSurface(calls); sf.canvas.width = Math.round(w); sf.canvas.height = Math.round(h); return sf;
    });
    d.resize(1440, 900, 2);
    d.draw(frame({ theme: "raphael" }));
    expect(surfaces.filter((sf) => sf.log.some((c) => c[0] === "strokeText"))).toHaveLength(1);
    d.draw(frame({ theme: "raphael", t: 1.016 }));
    expect(surfaces.filter((sf) => sf.log.some((c) => c[0] === "strokeText"))).toHaveLength(2);
    d.draw(frame({ theme: "raphael", t: 1.032 }));
    const bands = surfaces.filter((sf) => sf.log.some((c) => c[0] === "strokeText"));
    expect(bands).toHaveLength(3);
    expect(bands[0].w).toBeCloseTo((455 + 46 * 1.5) * layout(1440, 900).s * 4);
    expect(bands.every((sf) => sf.log.some((c) => c.join(",") === "setTransform,2,0,0,2,0,0"))).toBe(true);
    const images = log.filter((c) => c[0] === "drawImage" && Number(c[2]) < 0);
    expect(images[0]).toHaveLength(6);
    expect(Number(images[0][4])).toBeCloseTo(Math.round(bands[0].w) / 2);
  });

  it("keeps Raphael band turns seekable after their staged construction", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
    d.resize(1440, 900, 1);
    for (let i = 0; i < 3; i++) d.draw(frame({ theme: "raphael", t: 1 + i / 60 }));
    const rotations = () => log.filter((c) => c[0] === "rotate").map((c) => Number(c[1]));
    log.length = 0;
    d.draw(frame({ theme: "raphael", t: 4 }));
    const forward = rotations();
    log.length = 0;
    d.draw(frame({ theme: "raphael", t: 2 }));
    log.length = 0;
    d.draw(frame({ theme: "raphael", t: 4 }));
    expect(rotations()).toEqual(forward);
  });

  it("keeps all Raphael bands in the single reduced-motion frame", () => {
    const surfaces: Array<string[][]> = [];
    const d = new CanvasDrawer(fakeSurface(), () => {
      const log: string[][] = [];
      surfaces.push(log);
      return fakeSurface(log);
    });
    d.resize(1440, 900, 1);
    d.draw(frame({ theme: "raphael", reduced: true }));
    expect(surfaces.filter((log) => log.some((c) => c[0] === "strokeText"))).toHaveLength(3);
  });

  it("sizes the canvas for the pixel density", () => {
    const target = fakeSurface();
    new CanvasDrawer(target, () => fakeSurface()).resize(1440, 900, 2);
    expect(target.canvas).toEqual({ width: 2880, height: 1800 });
  });

  it("an invisible frame releases the canvas without drawing", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
    d.resize(800, 600, 1);
    d.draw(frame({ alpha: 0 }));
    expect(log.map((l) => l[0])).toEqual([]);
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

  it("no name is written over another, however many files are lit together", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(1440, 900, 1);
    let scene = EMPTY_SCENE;
    for (let i = 0; i < 24; i++) scene = sceneAdd(scene, { tool: "Read", detail: `Read src/f${i}.ts`, target: `src/f${i}.ts` });
    d.draw(frame({ scene }));
    const s = layout(1440, 900).s;
    let align = "left";
    const boxes: number[][] = [];
    for (const l of log) {
      if (l[0] === "textAlign") align = l[1]!;
      if (l[0] !== "fillText" || !/f\d+\.ts$/.test(l[1]!)) continue;
      const x = Number(l[2]), y = Number(l[3]), w = l[1]!.length * 10; // the fake canvas: 10 px a letter
      boxes.push([align === "right" ? x - w : x, y - 13 * s, align === "right" ? x : x + w, y + 4 * s]);
    }
    expect(boxes.length).toBeGreaterThan(3);
    boxes.forEach((a, k) => boxes.slice(k + 1).forEach((b) => expect(a[0]! < b[2]! && a[2]! > b[0]! && a[1]! < b[3]! && a[3]! > b[1]!).toBe(false)));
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

  it("uses our own words and plates", () => {
    expect(BAND_WORDS).toContain("Sapientia · Memoria · Veritas · Lumen");
    expect(PLATES).toEqual(["叡智解析演算", "記憶観測並列"]);
  });
});
