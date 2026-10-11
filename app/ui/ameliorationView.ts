import { t } from "../core/i18n.js";
import type { ImprovementView } from "../core/orchestrator.js";

export type ImprovementState = "pret" | "applique" | "publie" | "nonpublie" | "echec";
const STATUTS = {
  pret: "ui.amelioration.status.pret",
  applique: "ui.amelioration.status.applique",
  publie: "ui.amelioration.status.publie",
  nonpublie: "ui.amelioration.status.nonpublie",
  echec: "ui.amelioration.status.echec",
} as const satisfies Record<ImprovementState, string>;

const bound = new WeakSet<Element>();

export function renderImprovement(doc: Document, v: ImprovementView,
  act: { accept(): void; refuse(): void; publish(): void; finish(): void }, state: ImprovementState): void {
  const set = (id: string, text: string) => { const e = doc.getElementById(id); if (e) e.textContent = text; };
  set("titre", v.titre);
  set("resume", v.resume);
  set("statut", t(STATUTS[state]));
  const diff = v.diff.split("\n").map((line) => {
    if (!line.startsWith("diff --git ")) return line;
    const paths = line.slice(11).match(/"(?:\\.|[^"\\])*"|\S+/g) ?? [];
    const isTest = paths.some((path) => /(^|\/)tests\/|(^|\/)[^/]+\.test\.[^/]+$|(^|\/)test_[^/]+\.py$/.test(path.replace(/^"|"$/g, "")));
    return isTest ? `[test] ${line}` : line;
  }).join("\n");
  set("diff", diff); // labels and changes shown as text, never interpreted
  const button = (id: string, fn: () => void, visible: boolean) => {
    const b = doc.getElementById(id) as HTMLButtonElement | null;
    if (!b) return;
    b.hidden = !visible;
    if (!bound.has(b)) {
      bound.add(b);
      b.addEventListener("click", () => fn());
    }
  };
  button("accepter", act.accept, state === "pret");
  button("refuser", act.refuse, state === "pret");
  button("publier", act.publish, state === "applique" || state === "nonpublie");
  button("terminer", act.finish, state === "applique" || state === "publie" || state === "nonpublie");
}
