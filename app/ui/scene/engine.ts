import { EMPTY_SCENE, type Scene } from "../../core/scene.js";
import type { Phase, View } from "../../core/types.js";
import { CanvasDrawer, type Drawer, type Frame, browserSurface } from "./draw.js";
import type { Theme } from "./geometry.js";

export interface SceneView { phase: Phase; theme: Theme; scene: Scene; reduced: boolean }

export interface EngineDeps {
  drawer: Drawer;
  root: { dataset: Record<string, string | undefined> };
  raf?: (cb: () => void) => number;
  caf?: (id: number) => void;
  now?: () => number;
}

export const FADE_MS = 600;
export const CONFIRM_ALPHA = 0.35;
const LOOPING = new Set<Phase>(["reflexion", "travail"]);

export function sceneViewOf(view: View, prefersReduced: boolean): SceneView {
  return {
    phase: view.phase,
    theme: view.growth?.evolved ? "raphael" : "sage",
    scene: view.scene ?? EMPTY_SCENE,
    reduced: prefersReduced || view.animations === "reduit",
  };
}

/** Runs requestAnimationFrame only while the scene is visible (spec: nothing turns at rest). */
export class SceneEngine {
  private view: SceneView | null = null;
  private frame = 0;
  private readonly started: number;
  private frozen = 0;
  private fadeFrom: number | null = null;
  private avg = 0;
  private readonly effectStart = new Map<number, number>();
  private readonly raf: (cb: () => void) => number;
  private readonly caf: (id: number) => void;
  private readonly now: () => number;

  constructor(private readonly deps: EngineDeps) {
    this.raf = deps.raf ?? ((cb) => requestAnimationFrame(cb));
    this.caf = deps.caf ?? ((id) => cancelAnimationFrame(id));
    this.now = deps.now ?? (() => performance.now());
    this.started = this.now();
  }

  get running(): boolean {
    return this.frame !== 0;
  }

  resize(w: number, h: number, dpr: number): void {
    this.deps.drawer.resize(w, h, dpr);
    if (!this.running) this.paint();
  }

  update(v: SceneView): void {
    const before = this.view?.phase;
    this.view = v;
    const t = this.clock();
    const ids = new Set(v.scene.effects.map((e) => e.id));
    for (const id of ids) if (!this.effectStart.has(id)) this.effectStart.set(id, t);
    for (const id of this.effectStart.keys()) if (!ids.has(id)) this.effectStart.delete(id);
    if (v.phase === "annonce" && before && before !== "annonce" && (LOOPING.has(before) || before === "confirmation")) this.fadeFrom = this.now();
    if (v.phase !== "annonce") this.fadeFrom = null;
    this.schedule();
  }

  private clock(): number {
    const t = (this.now() - this.started) / 1000;
    if (this.view?.phase !== "confirmation") this.frozen = t;
    return this.frozen;
  }

  private fading(): number | null {
    if (this.fadeFrom === null) return null;
    const p = (this.now() - this.fadeFrom) / FADE_MS;
    return p < 1 ? p : null;
  }

  private shouldLoop(): boolean {
    const v = this.view;
    if (!v || v.reduced) return false;
    return LOOPING.has(v.phase) || (v.phase === "annonce" && this.fading() !== null);
  }

  private schedule(): void {
    if (this.shouldLoop()) {
      if (!this.frame) this.frame = this.raf(this.tick);
    } else {
      if (this.frame) this.caf(this.frame);
      this.frame = 0;
      this.paint();
    }
    this.deps.root.dataset.anim = this.frame ? "on" : "off";
  }

  private readonly tick = () => {
    this.frame = 0;
    const t0 = this.now();
    this.paint();
    this.avg = this.avg * 0.9 + (this.now() - t0) * 0.1; // rolling average of the drawing time
    this.deps.root.dataset.frameMs = String(Math.round(this.avg));
    this.schedule();
  };

  private paint(): void {
    const v = this.view;
    if (!v) return;
    let alpha = 0, scale = 1;
    if (LOOPING.has(v.phase)) alpha = 1;
    else if (v.phase === "confirmation") alpha = CONFIRM_ALPHA;
    else if (v.phase === "annonce") {
      const p = this.fading();
      if (p !== null) { alpha = 1 - p; scale = 1 - 0.3 * p; }
    }
    const t = v.reduced ? 0 : this.clock();
    const frame: Frame = { t, theme: v.theme, scene: v.scene, alpha, scale, effectStart: this.effectStart, reduced: v.reduced };
    this.deps.drawer.draw(frame);
  }
}

/** Creates the scene on the full-screen canvas; null when the canvas has no 2D context. */
export function mountScene(canvas: HTMLCanvasElement, root: HTMLElement): SceneEngine | null {
  const ctx = canvas.getContext("2d");
  root.dataset.scene = ctx ? "on" : "off";
  if (!ctx) return null;
  const engine = new SceneEngine({ drawer: new CanvasDrawer({ canvas, ctx }, browserSurface), root });
  const fit = () => engine.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  fit();
  window.addEventListener("resize", fit);
  window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener?.("change", fit);
  return engine;
}
