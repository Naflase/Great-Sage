/** Recovery window: sends the phrase, shows a short French answer. The phrase never leaves the input except through the bridge. */
type Answer =
  | { ok: true }
  | { ok: false; reason: "phrase"; left: number }
  | { ok: false; reason: "attente"; seconds: number }
  | { ok: false; reason: "format" | "trousseau" | "occupe" | "refuse" };

declare global {
  interface Window { recuperation: { submit(phrase: string): Promise<Answer> } }
}

export function answerText(a: Answer): string {
  if (a.ok) return "Clé retrouvée. Le Grand Sage redémarre…";
  switch (a.reason) {
    case "phrase": return `Phrase incorrecte. Encore ${a.left} essai${a.left > 1 ? "s" : ""} avant une pause.`;
    case "attente": return `Trop d'essais. Réessaie dans ${a.seconds} s.`;
    case "format": return "Saisis la phrase de secours (32 caractères).";
    case "trousseau": return "Phrase reconnue, mais le Trousseau macOS refuse d'enregistrer la clé. Déverrouille-le puis réessaie.";
    case "occupe": return "Vérification en cours…";
    default: return "Demande refusée.";
  }
}

/** Why the window is open (query `cas`, set by main.ts): the Keychain item is gone, or it holds a key that opens none of the data. */
export function introFor(search: string): { title: string; text: string } | null {
  if (new URLSearchParams(search).get("cas") !== "differente") return null; // the page's own text covers « perdue »
  return {
    title: "Clé des données différente",
    text: "Le Trousseau macOS contient une clé qui n'ouvre pas ta mémoire (données copiées depuis un autre Mac ?). Saisis la phrase de secours notée avec ces données pour retrouver la bonne clé. Rien n'est modifié tant qu'elle n'est pas reconnue ; « Quitter » ne touche à rien.",
  };
}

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
  msg.textContent = "Vérification…";
  void window.recuperation.submit(input.value).then((a) => {
    msg.textContent = answerText(a);
    if (!a.ok) {
      go.disabled = false;
      input.focus();
    }
  }, () => {
    msg.textContent = "Demande refusée.";
    go.disabled = false;
  });
});
input?.focus();
