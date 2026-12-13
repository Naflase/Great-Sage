import { t, type MessageKey } from "../core/i18n.js";
import type { Note } from "../core/notes.js";
import { setRich } from "./rich.js";

export interface NoteActions {
  close(id: string): void;
  answer(id: string, ok: boolean, all: boolean): void;
}

function button(doc: Document, key: "yes" | "no" | "all" | "close", onClick: () => void): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.dataset.key = key;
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
      row.append(button(doc, "yes", () => act.answer(n.id, true, false)));
      row.append(button(doc, "no", () => act.answer(n.id, false, false)));
      if (c.allowAll) row.append(button(doc, "all", () => act.answer(n.id, true, true)));
    } else {
      row.append(button(doc, "close", () => act.close(n.id)));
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
    // a question shows its command exactly as it is
    setRich(el.querySelector(".jp")!, n.jp, n.confirm !== undefined);
    setRich(el.querySelector(".fr")!, n.fr, n.confirm !== undefined);
    for (const b of Array.from(el.querySelectorAll("button"))) {
      const label = t(`ui.notes.${b.dataset.key}` as MessageKey); // follows the language on each refresh
      if (b.textContent !== label) b.textContent = label;
    }
    return el;
  });
  // reconcile in place: kept nodes are never detached, so keyboard focus survives a refresh
  const keep = new Set<Element>(next);
  for (const el of Array.from(list.children)) if (!keep.has(el)) el.remove();
  next.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null); });
}
