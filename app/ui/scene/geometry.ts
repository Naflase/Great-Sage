import type { SceneItem } from "../../core/scene.js";

export type Theme = "sage" | "raphael";

/** Scene coordinates are thousandths: `s` converts them to pixels, the centre sits left of the panel. */
export interface Layout { w: number; h: number; cx: number; cy: number; s: number }

/** Width taken on the right by the execution panel (right: 40px; width: 620px) and its margin. */
export const PANEL_SPACE = 680;

/** The scene fills the space left of the panel: nothing it draws may slip under the panel. */
export function layout(w: number, h: number): Layout {
  const free = Math.max(300, w - PANEL_SPACE);
  return { w, h, cx: free / 2, cy: h * 0.5, s: Math.min(h, free) / 1000 };
}

/** Orbits 1–3 (depth) and 4 (beyond: the web), in scene units. */
export const RADII: Record<Theme, [number, number, number, number]> = { sage: [175, 250, 340, 430], raphael: [175, 245, 330, 480] };
/** Vertical squash of each orbit: tilted orbits for the Great Sage, flat circles for Raphael. */
export const TILT: Record<Theme, [number, number, number, number]> = { sage: [0.9, 0.62, 0.42, 0.42], raphael: [1, 1, 1, 1] };

export function itemPosition(item: Pick<SceneItem, "ring" | "angle">, L: Layout, theme: Theme): { x: number; y: number } {
  const r = RADII[theme][item.ring - 1] * L.s;
  return { x: L.cx + Math.cos(item.angle) * r, y: L.cy + Math.sin(item.angle) * r * TILT[theme][item.ring - 1] };
}

/** The 50 most recent items are fully lit; older ones fade before they leave the scene. */
export function fadeOf(index: number, count: number): number {
  const age = count - 1 - index;
  return age < 50 ? 1 : Math.max(0.15, 1 - (age - 49) / 12);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
