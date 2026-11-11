import type { ChipView, LineView } from "../core/coach/view.js";

const ARROW = { up: " ▲", down: " ▼", flat: "" } as const;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showLine(root: HTMLElement, v: LineView | null): void {
  const el = root.querySelector<HTMLElement>("#ligne");
  if (!el) return;
  clearTimeout(timer);
  el.textContent = v ? v.text : "";
  if (v) timer = setTimeout(() => { el.textContent = ""; }, v.ms);
}

export function showChip(root: HTMLElement, v: ChipView | null): void {
  const el = root.querySelector<HTMLElement>("#pastille");
  if (!el) return;
  el.textContent = v ? v.text + ARROW[v.trend] : "";
  el.hidden = !v;
}
