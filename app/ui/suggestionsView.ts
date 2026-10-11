import { t } from "../core/i18n.js";
import type { Etat, Suggestion } from "../core/suggestions.js";

const ETAT_KEYS = {
  nouvelle: "ui.suggestions.state.nouvelle", acceptee: "ui.suggestions.state.acceptee", refusee: "ui.suggestions.state.refusee",
  faite: "ui.suggestions.state.faite", echouee: "ui.suggestions.state.echouee",
} as const satisfies Record<Etat, string>;

const bound = new WeakSet<Element>();

export function renderSuggestions(doc: Document, items: Suggestion[],
  act: { accept(id: string): void; refuse(id: string): void; next?(): void }): void {
  const next = doc.getElementById("prochaine");
  if (next && act.next && !bound.has(next)) {
    bound.add(next);
    next.addEventListener("click", () => act.next?.());
  }
  const ul = doc.getElementById("liste");
  if (!ul) return;
  if (!items.length) {
    const li = doc.createElement("li");
    li.className = "vide";
    li.textContent = t("ui.suggestions.empty");
    ul.replaceChildren(li);
    return;
  }
  ul.replaceChildren(...items.map((s) => {
    const li = doc.createElement("li");
    const cell = (cls: string, text: string) => {
      const e = doc.createElement("span");
      e.className = cls;
      e.textContent = text; // suggestion text is data, never HTML
      return e;
    };
    li.append(cell("titre", s.titre), cell("etat", Object.hasOwn(ETAT_KEYS, s.etat) ? t(ETAT_KEYS[s.etat]) : s.etat), cell("detail", s.detail));
    if (s.etat === "nouvelle") {
      const actions = doc.createElement("span");
      actions.className = "actions";
      for (const [cls, label, fn] of [["accepter", t("ui.suggestions.accept"), act.accept], ["refuser", t("ui.suggestions.refuse"), act.refuse]] as const) {
        const b = doc.createElement("button");
        b.type = "button";
        b.className = cls;
        b.textContent = label;
        b.addEventListener("click", () => fn(s.id));
        actions.append(b);
      }
      li.append(actions);
    }
    return li;
  }));
}
