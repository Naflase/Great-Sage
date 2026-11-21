import type { CardView } from "../core/coach/card.js";

const fill = (el: HTMLElement | null, rows: readonly string[], offer: number | null = null): void => {
  if (!el) return;
  el.replaceChildren(...rows.map((text, i) => {
    const d = document.createElement("div");
    d.textContent = text;
    // The rune offer's row, or the import's outcome in its place, as the card view names it: set apart from the facts.
    if (i === offer) d.className = "offer";
    return d;
  }));
};

/** Paints a card; text only, never HTML. null (or a card of the other kind) leaves nothing painted. */
export function showCard(root: HTMLElement, v: CardView | null): void {
  const plan = root.querySelector<HTMLElement>("#plan");
  const loading = root.querySelector<HTMLElement>("#loading");
  const head = root.querySelector<HTMLElement>("#head");
  fill(plan, v?.kind === "plan" ? v.rows : [], v?.kind === "plan" ? v.offer : null);
  if (head) head.textContent = v?.kind === "loading" ? v.head ?? "" : "";
  fill(root.querySelector<HTMLElement>("#allies"), v?.kind === "loading" ? v.allies : []);
  fill(root.querySelector<HTMLElement>("#enemies"), v?.kind === "loading" ? v.enemies : []);
  if (plan) plan.hidden = v?.kind !== "plan";
  if (loading) loading.hidden = v?.kind !== "loading";
}
