import type { Scene, SceneItem } from "../../core/scene.js";
import { type Layout, PANEL_SPACE, RADII, TILT, type Theme, fadeOf, itemPosition, layout, mulberry32 } from "./geometry.js";
import { type Palette, paletteOf } from "./themes.js";

export interface Frame {
  /** Seconds since the engine started (frozen during a confirmation). */
  t: number;
  theme: Theme;
  scene: Scene;
  /** 0 = nothing to draw; 0.35 during a confirmation; 1 → 0 while the announcement takes over. */
  alpha: number;
  scale: number;
  /** Effect id → time (s) it appeared. */
  effectStart: ReadonlyMap<number, number>;
  /** Reduced motion: time stands still, so only the latest file shows its name. */
  reduced?: boolean;
  /** Top of the subtitle area in CSS pixels. */
  labelBottom?: number;
  /** 0 = work view … 1 = settled behind the announcement (files gone, core lower and centred). */
  announce?: number;
  /** No diamond over the core (cinema style): it stays larger behind the announcement. */
  roomy?: boolean;
  /** The announcement of a failure: everything turns red. */
  failure?: boolean;
}

export interface Surface { canvas: { width: number; height: number }; ctx: CanvasRenderingContext2D }
export type MakeSurface = (w: number, h: number) => Surface | null;
export interface Drawer { resize(w: number, h: number, dpr: number): void; draw(f: Frame): void }

export const BAND_WORDS = "Sapientia · Memoria · Veritas · Lumen · Ratio · Analysis · Scientia · Omnia · Calculus · Harmonia · ";
export const PLATES: [string, string] = ["叡智解析演算", "記憶観測並列"];
const LABEL_SECONDS = 3;
const TAU = Math.PI * 2;

export const browserSurface: MakeSurface = (w, h) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  return ctx ? { canvas, ctx } : null;
};

interface Ray { a: number; r1: number; r2: number; w: number; color: string; alpha: number; group: number }
interface Tile { orbit: number; a: number; w: number; h: number; tilt: number; fill: boolean; color: string }
interface Feather { a: number; dur: number; delay: number; rx: number; ry: number }
interface Sprites { theme: Theme; failure: boolean; veil: Surface | null; core: Surface | null; bands: Array<Surface | null>; bandsBuilt: number }

function poly(n: number, r: number, rot: number, sy = 1): Array<[number, number]> {
  return Array.from({ length: n }, (_, k) => [Math.cos(rot + (k * TAU) / n) * r, Math.sin(rot + (k * TAU) / n) * r * sy]);
}

/** Canvas 2D drawing of the work scene. Blurred and textual parts are rendered once per theme and size. */
export class CanvasDrawer implements Drawer {
  private L: Layout = layout(1, 1);
  private dpr = 1;
  private idle = false;
  /** Per theme and tint ("sage", "raphael:failure"…), for the current size. */
  private sprites = new Map<string, Sprites>();
  private readonly rays: Ray[];
  private readonly tiles: Tile[];
  private readonly feathers: Feather[];
  /** Item id + revision + status → time it lit up, so its label shows for a few seconds. */
  private readonly lit = new Map<string, number>();

  constructor(private readonly target: Surface, private readonly make: MakeSurface = browserSurface) {
    const rnd = mulberry32(20260927);
    this.rays = Array.from({ length: 110 }, (_, i) => ({
      a: rnd() * TAU, r1: 60 + rnd() * 160, r2: 420 + rnd() * 530, w: 0.5 + rnd() * 2.7, color: "", alpha: 0.3 + rnd() * 0.7, group: i % 2,
    }));
    this.tiles = [[22, 340, 0.42], [16, 250, 0.62], [12, 175, 0.9]].flatMap(([n, , tilt], orbit) =>
      Array.from({ length: n }, (_, k) => {
        const w = 14 + rnd() * 20;
        return { orbit, a: (k / n) * TAU + (rnd() - 0.5) * 0.2, w, h: w * (0.45 + rnd() * 0.3), tilt, fill: rnd() > 0.35, color: "" };
      }));
    this.feathers = Array.from({ length: 22 }, () => ({ a: rnd() * TAU, dur: 5 + rnd() * 4, delay: rnd() * 6, rx: 10 + rnd() * 12, ry: 2 + rnd() * 2 }));
  }

  resize(w: number, h: number, dpr: number): void {
    if (!this.idle) {
      this.target.canvas.width = Math.round(w * dpr);
      this.target.canvas.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
    this.L = layout(w, h);
    this.releaseSprites(); // recomputed for the new size
  }

  private releaseSprites(): void {
    for (const sp of this.sprites.values()) for (const sf of [sp.veil, sp.core, ...sp.bands]) {
      if (sf) { sf.canvas.width = 0; sf.canvas.height = 0; }
    }
    this.sprites.clear();
  }

  draw(f: Frame): void {
    if (f.alpha <= 0) {
      if (!this.idle) {
        this.target.canvas.width = 0; this.target.canvas.height = 0;
        this.releaseSprites();
        this.lit.clear();
        this.idle = true;
      }
      return;
    }
    if (this.idle) {
      this.idle = false;
      this.target.canvas.width = Math.round(this.L.w * this.dpr);
      this.target.canvas.height = Math.round(this.L.h * this.dpr);
    }
    const { ctx } = this.target;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.L.w, this.L.h);
    const failure = f.failure === true;
    const P = paletteOf(f.theme, failure);
    const sp = this.ensure(f.theme, failure, f.reduced === true);
    const { cx, cy, w, h } = this.L;
    const a = f.announce ?? 0;
    ctx.save();
    ctx.globalAlpha = f.alpha;
    if (sp.veil) ctx.drawImage(sp.veil.canvas as CanvasImageSource, 0, 0, w, h);
    else { ctx.fillStyle = P.veil; ctx.fillRect(0, 0, w, h); }
    // behind the announcement the core moves to the centre of the screen, a little lower and smaller
    const k = f.scale * (1 - (f.roomy ? 0.25 : 0.5) * a); // its rings then fit inside the diamond
    ctx.translate(cx + (w / 2 - cx) * a, cy - h * 0.085 * a);
    ctx.scale(k, k);
    ctx.translate(-cx, -cy);
    this.drawRays(ctx, f.t, P);
    if (f.theme === "sage") this.drawSage(ctx, f.t, P, sp);
    else this.drawRaphael(ctx, f.t, P, sp);
    if (a < 1) {
      ctx.save();
      ctx.globalAlpha *= 1 - a; // the files fade away as the announcement takes over
      this.drawEffects(ctx, f, P);
      this.drawItems(ctx, f, P);
      ctx.restore();
    }
    ctx.restore();
  }

  // ---- sprites (drawn once per theme and size) ----

  private ensure(theme: Theme, failure: boolean, completeBands = false): Sprites {
    const key = `${theme}${failure ? ":failure" : ""}`;
    const cached = this.sprites.get(key);
    if (cached) {
      this.buildBands(cached, completeBands);
      return cached;
    }
    const P = paletteOf(theme, failure);
    const { w, h, s } = this.L;
    const veil = this.make(w, h);
    if (veil) {
      const c = veil.ctx;
      c.fillStyle = P.veil;
      c.fillRect(0, 0, w, h);
      for (const [color, x, y, r] of P.clouds) {
        const g = c.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * Math.max(w, h));
        g.addColorStop(0, color);
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
      }
    }
    const coreR = 210 * s;
    const core = this.make(coreR * 2, coreR * 2);
    if (core) {
      const g = core.ctx.createRadialGradient(coreR, coreR, 0, coreR, coreR, coreR);
      g.addColorStop(0, P.core[0]);
      g.addColorStop(0.35, P.core[1]);
      g.addColorStop(0.62, P.core[2]);
      g.addColorStop(1, P.core[3]);
      core.ctx.fillStyle = g;
      core.ctx.fillRect(0, 0, coreR * 2, coreR * 2);
    }
    const made: Sprites = { theme, failure, veil, core, bands: theme === "raphael" ? [null, null, null] : [], bandsBuilt: 0 };
    this.sprites.set(key, made);
    this.buildBands(made, completeBands);
    return made;
  }

  private buildBands(sp: Sprites, complete: boolean): void {
    if (sp.theme !== "raphael") return;
    const P = paletteOf(sp.theme, sp.failure);
    const { s } = this.L;
    const specs: Array<[number, number, string, number]> = [
      [455, 46, P.rings[0], 0.75],
      [395, 34, P.rings[1], 0.45],
      [330, 22, P.rings[0], 0.6],
    ];
    const limit = complete ? specs.length : Math.min(specs.length, sp.bandsBuilt + 1);
    while (sp.bandsBuilt < limit) {
      const [r, size, color, alpha] = specs[sp.bandsBuilt];
      sp.bands[sp.bandsBuilt] = this.band(r * s, size * s, color, alpha);
      sp.bandsBuilt++;
    }
  }

  /** A ring of calligraphy (our own Latin words), outlined with a soft glow. */
  private band(r: number, size: number, color: string, alpha: number): Surface | null {
    const half = r + size * 1.5;
    const sf = this.make(half * 2 * this.dpr, half * 2 * this.dpr);
    if (!sf) return null;
    const c = sf.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.translate(half, half);
    c.font = `${size}px Zapfino, "Snell Roundhand", "Apple Chancery", cursive`;
    c.strokeStyle = color;
    c.globalAlpha = alpha;
    c.lineWidth = Math.max(1, size / 30);
    c.shadowColor = color;
    c.shadowBlur = size * this.dpr / 6;
    let a = 0;
    for (let guard = 0; a < TAU && guard < 2000; guard++) {
      const ch = BAND_WORDS[guard % BAND_WORDS.length];
      const cw = c.measureText(ch).width;
      c.save();
      c.rotate(a + cw / (2 * r));
      c.strokeText(ch, -cw / 2, -r);
      c.restore();
      a += cw / r;
    }
    return sf;
  }

  // ---- live layers ----

  private drawRays(ctx: CanvasRenderingContext2D, t: number, P: Palette): void {
    const { cx, cy, s } = this.L;
    ctx.save();
    ctx.lineCap = "round";
    this.rays.forEach((ray, i) => {
      const speed = ray.group ? -TAU / 180 : TAU / 120;
      const a = ray.a + t * speed;
      const flick = 0.7 + 0.3 * Math.sin(t * (ray.group ? 2.2 : 3.1) + i);
      ctx.strokeStyle = P.rays[i % P.rays.length];
      ctx.lineWidth = ray.w * s;
      const alpha = ray.alpha * flick * 0.55;
      ctx.save();
      ctx.globalAlpha = ctx.globalAlpha * alpha;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ray.r1 * s, cy + Math.sin(a) * ray.r1 * s);
      ctx.lineTo(cx + Math.cos(a) * ray.r2 * s, cy + Math.sin(a) * ray.r2 * s);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();
  }

  private glowStroke(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha *= 0.25;
    ctx.lineWidth = width * 2.2;
    ctx.beginPath(); path(); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath(); path(); ctx.stroke();
    ctx.restore();
  }

  private drawCore(ctx: CanvasRenderingContext2D, t: number, sp: Sprites, P: Palette): void {
    const { cx, cy, s } = this.L;
    const pulse = 1 + 0.08 * Math.sin((t * TAU) / 2.6);
    const r = 210 * s * pulse;
    if (sp.core) ctx.drawImage(sp.core.canvas as CanvasImageSource, cx - r, cy - r, r * 2, r * 2);
    else { ctx.fillStyle = P.core[1]; ctx.beginPath(); ctx.arc(cx, cy, 60 * s, 0, TAU); ctx.fill(); }
  }

  private drawSage(ctx: CanvasRenderingContext2D, t: number, P: Palette, sp: Sprites): void {
    const { cx, cy, s } = this.L;
    // holographic tiles on three tilted orbits
    const radii = [340, 250, 175], speeds = [TAU / 70, -TAU / 55, TAU / 45];
    this.tiles.forEach((tile, i) => {
      const a = tile.a + t * speeds[tile.orbit];
      const x = cx + Math.cos(a) * radii[tile.orbit] * s, y = cy + Math.sin(a) * radii[tile.orbit] * s * tile.tilt;
      const color = P.tiles[i % P.tiles.length];
      ctx.save();
      ctx.globalAlpha *= 0.8;
      if (tile.fill) { ctx.fillStyle = color; ctx.fillRect(x - (tile.w * s) / 2, y - (tile.h * s) / 2, tile.w * s, tile.h * s); }
      else { ctx.strokeStyle = color; ctx.lineWidth = 1.4 * s; ctx.strokeRect(x - (tile.w * s) / 2, y - (tile.h * s) / 2, tile.w * s, tile.h * s); }
      ctx.restore();
    });
    // hexagonal frame (green)
    const hex = poly(6, 150 * s, Math.PI / 6 - Math.PI / 12, 190 / 150);
    this.glowStroke(ctx, P.frame, 10 * s, () => hex.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y))));
    // gyroscope rings (turquoise, blue) that flatten and rise as if turning in 3D, with red / cyan fringes
    const ring = (rx: number, rot: number, period: number, min: number, width: number, color: string) => {
      const ry = rx * (min + (1 - min) * (0.5 + 0.5 * Math.cos((t * TAU) / period)));
      const path = (dx: number) => () => ctx.ellipse(cx + dx, cy, rx, ry, rot, 0, TAU);
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.lineWidth = width;
      ctx.strokeStyle = "#ff4d6d"; ctx.beginPath(); path(-3 * s)(); ctx.stroke();
      ctx.strokeStyle = "#4dd8ff"; ctx.beginPath(); path(3 * s)(); ctx.stroke();
      ctx.restore();
      this.glowStroke(ctx, color, width, path(0));
    };
    ring(250 * s, (-20 * Math.PI) / 180, 9, 0.36, 26 * s, P.rings[0]);
    ring(205 * s, (40 * Math.PI) / 180, 12, 0.29, 14 * s, P.rings[1]);
    this.drawCore(ctx, t, sp, P);
  }

  private drawRaphael(ctx: CanvasRenderingContext2D, t: number, P: Palette, sp: Sprites): void {
    const { cx, cy, s } = this.L;
    // calligraphy bands turning in opposite directions
    const turns = [TAU / 140, -TAU / 110, TAU / 80];
    sp.bands.forEach((band, i) => {
      if (!band) return;
      const half = band.canvas.width / (2 * this.dpr);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * turns[i]);
      ctx.drawImage(band.canvas as CanvasImageSource, -half, -half, half * 2, half * 2);
      ctx.restore();
    });
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.5; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.arc(cx, cy, 455 * s, 0, TAU); ctx.stroke(); ctx.restore();
    // upright golden diamond, double frame, breathing
    const breathe = 1 + 0.015 * Math.sin((t * TAU) / 4);
    const diamond = (r: number) => () => poly(4, r * s * breathe, -Math.PI / 2).forEach(([x, y], k) =>
      (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y)));
    ctx.save(); ctx.strokeStyle = P.deep; ctx.lineWidth = 30 * s; ctx.beginPath(); diamond(330)(); ctx.closePath(); ctx.stroke(); ctx.restore();
    this.glowStroke(ctx, P.frame, 3 * s, () => { diamond(330)(); ctx.closePath(); });
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.85; ctx.lineWidth = 2 * s; ctx.beginPath(); diamond(272)(); ctx.closePath(); ctx.stroke(); ctx.restore();
    // side plates with vertical characters
    PLATES.forEach((text, i) => {
      const x = cx + (i ? 1 : -1) * 333 * s * breathe;
      ctx.save();
      ctx.fillStyle = P.deep; ctx.strokeStyle = P.frame; ctx.lineWidth = 1.2 * s;
      ctx.fillRect(x - 17 * s, cy - 60 * s, 34 * s, 120 * s); ctx.strokeRect(x - 17 * s, cy - 60 * s, 34 * s, 120 * s);
      ctx.fillStyle = P.frame; ctx.font = `${13 * s}px "Hiragino Mincho ProN", serif`; ctx.textAlign = "center";
      [...text].forEach((ch, k) => ctx.fillText(ch, x, cy - 42 * s + k * 17 * s));
      ctx.restore();
    });
    // dotted depth circles
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.33; ctx.setLineDash([3 * s, 6 * s]); ctx.lineWidth = 1 * s;
    for (const r of [175, 245]) { ctx.beginPath(); ctx.arc(cx, cy, r * s, 0, TAU); ctx.stroke(); }
    ctx.restore();
    // lavender light feathers flying outward
    for (const f of this.feathers) {
      const p = ((t + f.delay) % f.dur) / f.dur;
      const r = (120 + 580 * p) * s;
      ctx.save();
      ctx.globalAlpha *= p < 0.1 ? p * 8.5 : 0.85 * (1 - p);
      ctx.fillStyle = P.feather;
      ctx.translate(cx + Math.cos(f.a) * r, cy + Math.sin(f.a) * r);
      ctx.rotate(f.a + p * 0.7);
      ctx.beginPath(); ctx.ellipse(0, 0, f.rx * s, f.ry * s, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // white-gold burst and the incandescent 12-sided ring
    this.drawCore(ctx, t, sp, P);
    const dodeca = poly(12, 100 * s, Math.PI / 12);
    this.glowStroke(ctx, "#fff6d6", 11 * s, () => { dodeca.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y))); ctx.closePath(); });
  }

  private drawEffects(ctx: CanvasRenderingContext2D, f: Frame, P: Palette): void {
    const { cx, cy, s } = this.L;
    const outer = RADII[f.theme][2] * s;
    for (const e of f.scene.effects) {
      const start = f.effectStart.get(e.id);
      if (start === undefined) continue;
      const age = f.t - start;
      ctx.save();
      if (e.kind === "wave" && age >= 0 && age < 1.2) {
        const p = age / 1.2;
        ctx.globalAlpha *= 1 - p; ctx.strokeStyle = P.wave; ctx.lineWidth = 3 * s;
        ctx.beginPath(); ctx.ellipse(cx, cy, (0.15 + 0.95 * p) * outer, (0.15 + 0.95 * p) * outer * TILT[f.theme][2], 0, 0, TAU); ctx.stroke();
      } else if (e.kind === "pulse" && age >= 0 && age < 0.8) {
        const p = age / 0.8;
        ctx.globalAlpha *= 1 - p; ctx.strokeStyle = P.edit; ctx.lineWidth = 8 * s;
        ctx.beginPath(); ctx.arc(cx, cy, (0.9 + 0.6 * p) * 110 * s, 0, TAU); ctx.stroke();
      } else if (e.kind === "spark" && age >= 0 && age < 0.6) {
        const a = (e.id * 2.39996) % TAU, r = 120 * s;
        ctx.globalAlpha *= 1 - age / 0.6; ctx.fillStyle = P.node;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 * s, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawItems(ctx: CanvasRenderingContext2D, f: Frame, P: Palette): void {
    const { cx, cy, s } = this.L;
    const seen = new Set<string>();
    f.scene.items.forEach((item, i) => {
      const key = `${item.id}:${item.revision ?? 0}:${item.status}`;
      seen.add(key);
      if (!this.lit.has(key)) this.lit.set(key, f.t);
      const { x, y } = itemPosition(item, this.L, f.theme);
      const color = item.status === "edit" ? P.edit : item.status === "denied" ? P.denied : P.node;
      ctx.save();
      ctx.globalAlpha *= fadeOf(i, f.scene.items.length);
      ctx.strokeStyle = P.node; ctx.globalAlpha *= 0.9; ctx.lineWidth = 1.3 * s;
      if (item.kind === "web") ctx.setLineDash([4 * s, 5 * s]);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
      this.drawNode(ctx, item, x, y, color, f.theme, s);
      ctx.restore();
    });
    this.drawLabels(ctx, f, P);
    for (const key of this.lit.keys()) if (!seen.has(key)) this.lit.delete(key); // no growth over a long session
  }

  /** The names, over every node: the newest is placed first, and a name that finds no free line near its node is left out. */
  private drawLabels(ctx: CanvasRenderingContext2D, f: Frame, P: Palette): void {
    const { cx, s } = this.L;
    const items = f.scene.items;
    const taken = items.map((item): [number, number, number, number] => { // the cards first: no name is written over one
      const { x, y } = itemPosition(item, this.L, f.theme);
      return [x - 24 * s, y - 15 * s, x + 24 * s, y + 15 * s];
    });
    const floor = Math.min(f.labelBottom ?? this.L.h, this.L.h);
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!;
      const lit = this.lit.get(`${item.id}:${item.revision ?? 0}:${item.status}`) ?? f.t;
      if (f.reduced ? i !== items.length - 1 : f.t - lit >= LABEL_SECONDS) continue;
      const { x, y } = itemPosition(item, this.L, f.theme);
      ctx.save();
      ctx.globalAlpha *= fadeOf(i, items.length) * 0.9;
      ctx.font = `${15 * s}px Menlo, monospace`;
      const width = ctx.measureText(item.label).width;
      // names go on the outer side, and never under the panel: a right-hand name that would reach it goes left of its node
      const left = x < cx || x + 30 * s + width > this.L.w - PANEL_SPACE;
      const lx = x + (left ? -30 : 30) * s;
      const [x0, x1] = left ? [lx - width, lx] : [lx, lx + width];
      const baseline = Math.max(35 * s, Math.min(y + 5 * s, floor - 35 * s));
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
        const ly = baseline + step * 20 * s;
        const box: [number, number, number, number] = [x0 - 4 * s, ly - 14 * s, x1 + 4 * s, ly + 5 * s];
        if (Math.abs(step) > 1 && (ly < 15 * s || ly > floor - 15 * s)) continue;
        if (taken.some(([a, b, c, d]) => box[0] < c && box[2] > a && box[1] < d && box[3] > b)) continue;
        taken.push(box);
        ctx.textAlign = left ? "right" : "left";
        ctx.lineWidth = 4 * s; ctx.strokeStyle = P.labelStroke; ctx.fillStyle = P.label;
        ctx.strokeText(item.label, lx, ly);
        ctx.fillText(item.label, lx, ly); // canvas text: never interpreted as HTML
        break;
      }
      ctx.restore();
    }
  }

  private drawNode(ctx: CanvasRenderingContext2D, item: SceneItem, x: number, y: number, color: string, theme: Theme, s: number): void {
    ctx.fillStyle = color; ctx.strokeStyle = color;
    if (item.kind === "web") {
      ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.arc(x, y, 8 * s, 0, TAU); ctx.stroke();
    } else if (theme === "sage") {
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillRect(x - 26 * s, y - 17 * s, 52 * s, 34 * s); ctx.restore();
      ctx.fillRect(x - 22 * s, y - 14 * s, 44 * s, 28 * s);
    } else {
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.beginPath(); ctx.arc(x, y, 12 * s, 0, TAU); ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.arc(x, y, 7 * s, 0, TAU); ctx.fill();
    }
    if (item.status === "denied") {
      ctx.strokeStyle = "#ff5a6e"; ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(x - 9 * s, y - 9 * s); ctx.lineTo(x + 9 * s, y + 9 * s);
      ctx.moveTo(x + 9 * s, y - 9 * s); ctx.lineTo(x - 9 * s, y + 9 * s); ctx.stroke();
    }
  }
}
