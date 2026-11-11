import { chipOf, lineOf } from "../core/coach/view.js";
import { showChip, showLine } from "./coachView.js";

declare global {
  interface Window { coach: { onLine(cb: (v: unknown) => void): void; onChip(cb: (v: unknown) => void): void } }
}

window.coach.onLine((v) => showLine(document.body, lineOf(v)));
window.coach.onChip((v) => showChip(document.body, chipOf(v)));
