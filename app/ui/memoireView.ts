import type { MemoryKind, MemoryView } from "../core/knowledge.js";

export interface MemoryActions {
  forget(kind: MemoryKind, id: string): void;
  forgetAll(): void;
}

function list(doc: Document, id: string, rows: Array<{ text: string; kind: MemoryKind; id: string; auto?: boolean }>, act: MemoryActions): void {
  const ul = doc.getElementById(id);
  if (!ul) return;
  if (!rows.length) {
    const li = doc.createElement("li");
    li.className = "vide";
    li.textContent = "Rien pour l'instant.";
    ul.replaceChildren(li);
    return;
  }
  ul.replaceChildren(...rows.map((r) => {
    const li = doc.createElement("li");
    if (r.auto) li.classList.add("auto");
    const span = doc.createElement("span");
    span.className = "texte";
    span.textContent = r.text; // learned text is shown as text, never as HTML
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.textContent = "Oublier";
    btn.addEventListener("click", () => act.forget(r.kind, r.id));
    li.append(span, btn);
    return li;
  }));
}

let armedTimer: ReturnType<typeof setTimeout> | undefined;

export function renderMemory(doc: Document, v: MemoryView, act: MemoryActions): void {
  const etat = doc.getElementById("etat");
  if (etat) etat.textContent = v.etat ? `État : ${v.etat}` : "";
  list(doc, "faits", v.faits.map((f) => ({ text: f.texte, kind: "fait" as const, id: f.id, auto: f.auto })), act);
  list(doc, "projets", v.projets.map((p) => ({ text: `${p.id} — ${p.resume}`, kind: "projet" as const, id: p.id })), act);
  list(doc, "lecons", v.lecons.map((l) => ({ text: l.texte, kind: "lecon" as const, id: l.id })), act);
  list(doc, "habitudes", v.habitudes.map((h) => ({ text: `${h.libelle} — ${h.fois} fois`, kind: "habitude" as const, id: h.id })), act);
  const all = doc.getElementById("tout");
  if (all && !all.dataset.bound) {
    all.dataset.bound = "1";
    all.addEventListener("click", () => {
      if (all.dataset.armed === "1") {
        clearTimeout(armedTimer);
        all.dataset.armed = "";
        all.textContent = "Tout oublier";
        act.forgetAll();
        return;
      }
      all.dataset.armed = "1";
      all.textContent = "Confirmer : tout oublier ?";
      armedTimer = setTimeout(() => { all.dataset.armed = ""; all.textContent = "Tout oublier"; }, 4000);
    });
  }
}
