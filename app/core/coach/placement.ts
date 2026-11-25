import type { Category } from "../activity.js";
import type { CoachPosition } from "./settings.js";

export interface Rect { x: number; y: number; width: number; height: number }

/** Offsets from the display's top-right corner; an estimate from the mock-up, tuned in T17. */
export const DEFAULT_POSITION: CoachPosition = { droite: 0.004, haut: 0.03 };
/** Size of the coach block, as fractions of the display. */
export const BLOCK = { width: 0.30, height: 0.065 };
export const NUDGE = 0.004;

const MAX_OFFSET = 0.5;
const clamp = (n: number) => Math.min(MAX_OFFSET, Math.max(0, n));

export function coachBounds(display: Rect, p: CoachPosition): Rect {
  const width = Math.round(BLOCK.width * display.width);
  const height = Math.round(BLOCK.height * display.height);
  return {
    x: display.x + display.width - width - Math.round(p.droite * display.width),
    y: display.y + Math.round(p.haut * display.height),
    width,
    height,
  };
}

export function nudge(p: CoachPosition, dir: "up" | "down" | "left" | "right"): CoachPosition {
  // Right/left move the block toward / away from the right edge; up/down toward / away from the top.
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  switch (dir) {
    case "up": return { ...p, haut: clamp(round(p.haut - NUDGE)) };
    case "down": return { ...p, haut: clamp(round(p.haut + NUDGE)) };
    case "right": return { ...p, droite: clamp(round(p.droite - NUDGE)) };
    case "left": return { ...p, droite: clamp(round(p.droite + NUDGE)) };
  }
}

export function shouldShow(s: { live: boolean; hidden: boolean; front: Category }): boolean {
  return s.live && !s.hidden && s.front === "jeu";
}

/** The pre-game card, as fractions of the primary display: centred, near the top, above the League client (centred at 1280 x 720 by default). */
export const CARD = { width: 0.36, height: 0.13, top: 0.035 };

/** A centred band near the top of the display, as fractions of it: the card's and the report's one formula. */
function bandBounds(display: Rect, band: { width: number; height: number; top: number }): Rect {
  const width = Math.round(band.width * display.width);
  const height = Math.round(band.height * display.height);
  return {
    x: display.x + Math.round((display.width - width) / 2),
    y: display.y + Math.round(band.top * display.height),
    width,
    height,
  };
}

export function cardBounds(display: Rect): Rect {
  return bandBounds(display, CARD);
}

export function shouldShowCard(s: { staged: boolean; hidden: boolean; front: Category }): boolean {
  return s.staged && !s.hidden && s.front === "jeu";
}

/** The post-game report, as fractions of the primary display: half the width (the curve beside its rows), the card's height and top, so it also clears the League client's top. */
export const REPORT = { width: 0.5, height: 0.13, top: 0.035 };

export function reportBounds(display: Rect): Rect {
  return bandBounds(display, REPORT);
}

export function shouldShowReport(s: { open: boolean; hidden: boolean; front: Category }): boolean {
  return s.open && !s.hidden && s.front === "jeu";
}
