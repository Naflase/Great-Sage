import { localeOf, t } from "../core/i18n.js";
import { initWindowLanguage } from "./i18nDom.js";

/** Recovery window: sends the phrase, shows a short answer in the window's language. The phrase never leaves the input except through the bridge. */
type Answer =
  | { ok: true }
  | { ok: false; reason: "phrase"; left: number }
  | { ok: false; reason: "attente"; seconds: number }
  | { ok: false; reason: "format" | "trousseau" | "occupe" | "refuse" };

declare global {
  interface Window { recuperation: { submit(phrase: string): Promise<Answer> } }
}

export function answerText(a: Answer): string {
  if (a.ok) return t("ui.recovery.found", { name: t("app.name") });
  switch (a.reason) {
    case "phrase": return t(new Intl.PluralRules(localeOf()).select(a.left) === "one" ? "ui.recovery.wrongOne" : "ui.recovery.wrongOther", { left: a.left });
    case "attente": return t("ui.recovery.wait", { seconds: a.seconds });
    case "format": return t("ui.recovery.format");
    case "trousseau": return t("ui.recovery.keychain");
    case "occupe": return t("ui.recovery.busy");
    default: return t("ui.recovery.refused");
  }
}

/** Why the window is open (query `cas`, set by main.ts): the Keychain item is gone, or it holds a key that opens none of the data. */
export function introFor(search: string): { title: string; text: string } | null {
  if (new URLSearchParams(search).get("cas") !== "differente") return null; // the page's own text covers « perdue »
  return { title: t("ui.recovery.differentTitle"), text: t("ui.recovery.differentText") };
}

initWindowLanguage(document);
const intro = typeof location === "undefined" ? null : introFor(location.search);
if (intro) {
  const h = document.querySelector("h1");
  const p = document.querySelector("main > p");
  if (h) h.textContent = intro.title;
  if (p) p.textContent = intro.text;
}

const form = document.getElementById("form") as HTMLFormElement | null;
const input = document.getElementById("phrase") as HTMLInputElement | null;
const msg = document.getElementById("msg");
const go = document.getElementById("go") as HTMLButtonElement | null;
document.getElementById("quit")?.addEventListener("click", () => window.close());
form?.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!input || !msg || !go || go.disabled) return;
  go.disabled = true;
  msg.textContent = t("ui.recovery.checking");
  void window.recuperation.submit(input.value).then((a) => {
    msg.textContent = answerText(a);
    if (!a.ok) {
      go.disabled = false;
      input.focus();
    }
  }, () => {
    msg.textContent = t("ui.recovery.refused");
    go.disabled = false;
  });
});
input?.focus();
