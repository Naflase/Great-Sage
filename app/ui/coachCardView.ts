import type { CardView } from "../core/coach/card.js";
import { LANGUAGES, translate } from "../core/i18n.js";

// The rune offer's row and the import's outcome in its place, in every language: set apart from the facts above them.
const MARK = "\u0000";
const OFFER_FORMS: ReadonlyArray<readonly string[]> = LANGUAGES.flatMap((lang) =>
  (["coach.plan.runesOffer", "coach.plan.runesImported", "coach.plan.runesNoSlot", "coach.plan.runesFailed"] as const)
    .map((key) => translate(lang, key, { keystone: MARK }).split(MARK)));
/** A row the offer's templates make: their fixed text, the keystone in its place. */
const isOffer = (row: string): boolean =>
  OFFER_FORMS.some(([pre, post]) => (post === undefined ? row === pre : row.length > pre.length + post.length && row.startsWith(pre) && row.endsWith(post)));

const fill = (el: HTMLElement | null, rows: readonly string[], mark?: (row: string) => boolean): void => {
  if (!el) return;
  el.replaceChildren(...rows.map((text) => {
    const d = document.createElement("div");
    d.textContent = text;
    if (mark?.(text)) d.className = "offer";
    return d;
  }));
};

/** Paints a card; text only, never HTML. null (or a card of the other kind) leaves nothing painted. */
export function showCard(root: HTMLElement, v: CardView | null): void {
  const plan = root.querySelector<HTMLElement>("#plan");
  const loading = root.querySelector<HTMLElement>("#loading");
  const head = root.querySelector<HTMLElement>("#head");
  fill(plan, v?.kind === "plan" ? v.rows : [], isOffer);
  if (head) head.textContent = v?.kind === "loading" ? v.head ?? "" : "";
  fill(root.querySelector<HTMLElement>("#allies"), v?.kind === "loading" ? v.allies : []);
  fill(root.querySelector<HTMLElement>("#enemies"), v?.kind === "loading" ? v.enemies : []);
  if (plan) plan.hidden = v?.kind !== "plan";
  if (loading) loading.hidden = v?.kind !== "loading";
}
