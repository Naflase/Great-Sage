import { cardViewOf, type CardView } from "../core/coach/card.js";
import { cardBounds, type Rect } from "../core/coach/placement.js";
import { clickThroughWindow } from "./clickThroughWindow.js";
import type { BrowserWindowCtor } from "./coachWindow.js";

export interface CoachCardPort { show(): void; hide(): void; card(v: CardView | null): void; destroy(): void }

/**
 * The pre-game card window: a click-through window above the League client, created at the first card or the
 * first show, placed on the primary display each time it is shown, sent only what `cardViewOf` accepts.
 */
export function createCoachCard(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachCardPort {
  const w = clickThroughWindow(d);
  return {
    show() { w.setBounds(cardBounds(d.display())); w.show(); },
    hide() { w.hide(); },
    card(v) {
      if (v === null) { w.send("coach-card", null); return; }
      const ok = cardViewOf(v);
      if (ok) w.send("coach-card", ok);
    },
    destroy() { w.destroy(); },
  };
}
