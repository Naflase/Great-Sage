import { t } from "../core/i18n.js";
import type { Note } from "../core/notes.js";

export interface NoteActions {
  close(id: string): void;
  answer(id: string, ok: boolean, all: boolean): void;
}

function button(doc: Document, label: string, onClick: () => void): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function build(doc: Document, n: Note, act: NoteActions): HTMLLIElement {
  const li = doc.createElement("li");
  li.className = "note";
  li.dataset.id = n.id;
  const jp = doc.createElement("div");
  jp.className = "jp";
  const fr = doc.createElement("div");
  fr.className = "fr";
  li.append(jp, fr);
  const c = n.confirm;
  if (c || n.important) {
    const row = doc.createElement("div");
    row.className = "btns";
    if (c) {
      row.append(button(doc, t("ui.notes.yes"), () => act.answer(n.id, true, false)));
      row.append(button(doc, t("ui.notes.no"), () => act.answer(n.id, false, false)));
      if (c.allowAll) row.append(button(doc, t("ui.notes.all"), () => act.answer(n.id, true, true)));
    } else {
      row.append(button(doc, t("ui.notes.close"), () => act.close(n.id)));
    }
    li.append(row);
  }
  return li;
}

/** Draws the written messages, oldest first so the newest sits at the bottom. Text only; nodes with a known id and the same shape are kept (no flash). */
export function showNotes(doc: Document, notes: readonly Note[], act: NoteActions): void {
  const list = doc.getElementById("notes");
  if (!list) return;
  list.setAttribute("aria-label", t("ui.notes.label", { name: t("app.name") }));
  const old = new Map<string, HTMLElement>();
  for (const el of Array.from(list.children) as HTMLElement[]) old.set(el.dataset.id ?? "", el);
  const next = notes.map((n) => {
    const shape = `${n.confirm ? `c${n.confirm.allowAll ? "a" : ""}` : n.important ? "i" : "o"}`;
    let el = old.get(n.id);
    if (!el || el.dataset.shape !== shape) {
      el = build(doc, n, act);
      el.dataset.shape = shape;
    }
    el.dataset.important = String(n.important || n.confirm !== undefined);
    el.querySelector(".jp")!.textContent = n.jp;
    el.querySelector(".fr")!.textContent = n.fr;
    return el;
  });
  list.replaceChildren(...next);
}
