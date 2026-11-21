import { coachBounds, type Rect } from "../core/coach/placement.js";
import type { CoachPosition } from "../core/coach/settings.js";
import { chipOf, lineOf, type ChipView, type LineView } from "../core/coach/view.js";
import { clickThroughWindow, type BrowserWindowCtor } from "./clickThroughWindow.js";

export type { BrowserWindowCtor };

export interface CoachWindowPort {
  show(): void; hide(): void; place(p: CoachPosition): void;
  line(v: LineView | null): void; chip(v: ChipView | null): void; destroy(): void;
}

/** A dedicated click-through window: never focusable, never clickable, created at the first game. */
export function createCoachWindow(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachWindowPort {
  const w = clickThroughWindow(d);
  return {
    show: () => w.show(),
    hide: () => w.hide(),
    place(p) { w.setBounds(coachBounds(d.display(), p)); },
    line(v) { if (v === null) w.send("coach-line", null); else { const ok = lineOf(v); if (ok) w.send("coach-line", ok); } },
    chip(v) { if (v === null) w.send("coach-chip", null); else { const ok = chipOf(v); if (ok) w.send("coach-chip", ok); } },
    destroy: () => w.destroy(),
  };
}
