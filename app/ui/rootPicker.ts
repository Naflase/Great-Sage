import { t } from "../core/i18n.js";
import { initWindowLanguage } from "./i18nDom.js";

/** First-launch folder picker (public build): one button opens the native dialog in main; only a short answer comes back. */
export type RootPickAnswer = { ok: true } | { ok: false; reason: "annule" | "invalide" | "ecriture" | "occupe" | "refuse" };

declare global {
  interface Window { racine: { choose(): Promise<RootPickAnswer> } }
}

/** The line under the text for an answer; "" for a cancelled dialog (nothing to say). */
export function answerText(a: RootPickAnswer): string {
  if (a.ok) return t("ui.root.ok");
  switch (a.reason) {
    case "annule": return "";
    case "invalide": return t("ui.root.invalid");
    case "ecriture": return t("ui.root.saveFailed");
    default: return t("ui.root.refused");
  }
}

/** Wires the page: the choose button asks main, the answer is shown in the hint (turquoise on success). */
export function initRootPicker(doc: Document, bridge: Window["racine"], close: () => void): void {
  initWindowLanguage(doc);
  const msg = doc.getElementById("msg");
  const choose = doc.getElementById("choose") as HTMLButtonElement | null;
  doc.getElementById("quit")?.addEventListener("click", close);
  choose?.addEventListener("click", () => {
    if (!msg || choose.disabled) return;
    choose.disabled = true;
    msg.className = "hint b";
    msg.textContent = t("ui.root.checking");
    const show = (a: RootPickAnswer) => {
      msg.className = a.ok ? "hint b" : "hint a";
      msg.textContent = answerText(a);
      if (!a.ok) {
        choose.disabled = false;
        choose.focus();
      }
    };
    bridge.choose().then(show, () => show({ ok: false, reason: "refuse" }));
  });
  choose?.focus();
}

if (typeof window !== "undefined" && "racine" in window) initRootPicker(document, window.racine, () => window.close());
