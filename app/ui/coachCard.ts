import { cardViewOf } from "../core/coach/card.js";
import { showCard } from "./coachCardView.js";

declare global {
  interface Window { coachCard: { onCard(cb: (v: unknown) => void): void } }
}

window.coachCard.onCard((v) => showCard(document.body, cardViewOf(v)));
