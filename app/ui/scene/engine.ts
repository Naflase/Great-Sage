import { EMPTY_SCENE, type Scene } from "../../core/scene.js";
import type { Phase, View } from "../../core/types.js";
import { discreet } from "../card.js";
import { CanvasDrawer, type Drawer, type Frame, browserSurface } from "./draw.js";
import type { Theme } from "./geometry.js";

export interface SceneView {
  phase: Phase;
  theme: Theme;
  scene: Scene;
  reduced: boolean;
  /** The announcement of a task or a celebration: the scene settles behind it (not for quick commands). */
  announce?: boolean;
  failure?: boolean;
  /** No diamond over the core (cinema style). */
  roomy?: boolean;
}

export interface EngineDeps {
  drawer: Drawer;
  root: { dataset: Record<string, string | undefined> };
  raf?: (cb: () => void) => number;
  caf?: (id: number) => void;
  now?: () => number;
  labelBottom?: () => number;
}

export const FADE_MS = 600;
/** The Sage appears: the core grows out of the orb (the veil opens with it, ui/sage.css scene-open). */
export const INTRO_MS = 800;
export const CONFIRM_ALPHA = 0.35;
const LOOPING = new Set<Phase>(["reflexion", "travail"]);

export function sceneViewOf(view: View, prefersReduced: boolean): SceneView {
  const o = view.outcome;
  const evolving = view.celebration?.kind === "evolution" || view.confirm?.kind === "evolution";
  const hidden = evolving || discreet(view);
  const announcing = view.phase === "annonce" && !hidden;
  return {
    phase: hidden ? "veille" : view.phase,
    theme: view.growth?.evolved ? "raphael" : "sage",
    scene: view.scene ?? EMPTY_SCENE,
    reduced: prefersReduced || view.animations === "reduit",
    roomy: view.affichage === "cinema",
    announce: announcing && (o !== null || view.celebration !== null),
    failure: announcing && (o?.type === "failed" || (o?.type === "done" && o.summary.status === "failure")),
  };
}

/** Runs requestAnimationFrame only while the scene is visible (spec: nothing turns at rest). */
export class SceneEngine {
  private view: SceneView | null = null;
  private frame = 0;
  private readonly started: number;
  private frozen = 0;
  private pausedAt: number | null = null;
  private pausedMs = 0;
  private fadeFrom: number | null = null;
  private introFrom: number | null = null;
  private avg = 0;
  private labelBottom: number | undefined;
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
    this.labelBottom = this.deps.labelBottom?.();
    if (!this.running) this.paint();
  }

  update(v: SceneView): void {
    this.clock(); // capture time elapsed at rest before the new view can freeze the clock
    this.labelBottom = this.deps.labelBottom?.();
    const before = this.view?.phase;
    if (v.phase === "confirmation" && before !== "confirmation") this.pausedAt = this.now();
    if (v.phase !== "confirmation" && this.pausedAt !== null) {
      this.pausedMs += this.now() - this.pausedAt;
      this.pausedAt = null;
    }
    if (LOOPING.has(v.phase) && (!before || before === "veille" || before === "ecoute")) this.introFrom = this.now();
    this.view = v;
    const t = this.clock();
    const ids = new Set(v.scene.effects.map((e) => e.id));
    for (const id of ids) if (!this.effectStart.has(id)) this.effectStart.set(id, t);
    for (const id of this.effectStart.keys()) if (!ids.has(id)) this.effectStart.delete(id);
    // settling from the work view into the announcement (a celebration from rest appears already settled)
    if (v.phase === "annonce" && before && before !== "annonce" && (LOOPING.has(before) || before === "confirmation")) this.fadeFrom = this.now();
    if (v.phase !== "annonce") this.fadeFrom = null;
    this.schedule();
  }

  private clock(): number {
    const t = (this.now() - this.started - this.pausedMs) / 1000;
    if (this.view?.phase !== "confirmation") this.frozen = t;
    return this.frozen;
  }

  /** 0 = work view … 1 = settled behind the announcement. */
  private settled(): number {
    if (this.view?.reduced || this.fadeFrom === null) return 1;
    return Math.min(1, (this.now() - this.fadeFrom) / FADE_MS);
  }

  /** 0.2 → 1, a little past it on the way. */
  private intro(): number {
    if (this.view?.reduced || this.introFrom === null) return 1;
    const p = (this.now() - this.introFrom) / INTRO_MS - 1;
    if (p >= 0) { this.introFrom = null; return 1; }
    return 0.2 + 0.8 * (1 + 2.4 * p ** 3 + 1.4 * p ** 2);
  }

  private shouldLoop(): boolean {
    const v = this.view;
    if (!v || v.reduced) return false;
    return LOOPING.has(v.phase) || (v.phase === "annonce" && v.announce === true);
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
    let alpha = 0, announce = 0;
    if (LOOPING.has(v.phase)) alpha = 1;
    else if (v.phase === "confirmation") alpha = CONFIRM_ALPHA;
    else if (v.phase === "annonce" && v.announce) { alpha = 1; announce = this.settled(); }
    const t = v.reduced ? 0 : this.clock();
    const frame: Frame = { t, theme: v.theme, scene: v.scene, alpha, scale: this.intro(), effectStart: this.effectStart, reduced: v.reduced,
      labelBottom: this.labelBottom, announce, failure: v.failure === true, roomy: v.roomy === true };
    this.deps.drawer.draw(frame);
  }
}

/** Creates the scene on the full-screen canvas; null when the canvas has no 2D context. */
export function mountScene(canvas: HTMLCanvasElement, root: HTMLElement): SceneEngine | null {
  const ctx = canvas.getContext("2d");
  root.dataset.scene = ctx ? "on" : "off";
  if (!ctx) return null;
  const engine = new SceneEngine({ drawer: new CanvasDrawer({ canvas, ctx }, browserSurface), root,
    labelBottom: () => {
      const box = root.ownerDocument.getElementById("subtitle")?.getBoundingClientRect();
      return box && box.height > 0 ? box.top : window.innerHeight;
    },
  });
  const fit = () => engine.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  fit();
  window.addEventListener("resize", fit);
  let resolution: MediaQueryList | undefined;
  const densityChanged = () => { fit(); watchDensity(); };
  const watchDensity = () => {
    resolution?.removeEventListener?.("change", densityChanged);
    resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    resolution?.addEventListener?.("change", densityChanged);
  };
  watchDensity();
  return engine;
}
