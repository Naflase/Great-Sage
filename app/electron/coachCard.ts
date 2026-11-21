import { cardViewOf, type CardView } from "../core/coach/card.js";
import { cardBounds, type Rect } from "../core/coach/placement.js";
import { clickThroughWindow, type BrowserWindowCtor } from "./clickThroughWindow.js";

export interface CoachCardPort { show(): void; hide(): void; card(v: CardView | null): void; destroy(): void }

/**
 * The pre-game card window: a click-through window above the League client, created at the first card or the
 * first show, placed on the primary display each time it is shown, sent only what `cardViewOf` accepts (null otherwise).
 */
export function createCoachCard(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachCardPort {
  const w = clickThroughWindow(d);
  return {
    show() { w.setBounds(cardBounds(d.display())); w.show(); },
    hide() { w.hide(); },
    card(v) {
      // A refused view is sent as null: the page clears, never keeps the last card (an old rune offer) painted (A-M5).
      w.send("coach-card", v === null ? null : cardViewOf(v));
    },
    destroy() { w.destroy(); },
  };
}
