import { t } from "./i18n.js";
import type { Line } from "./lines.js";

/** Lowercase, no accents, punctuation (hyphens, apostrophes) as spaces. */
export const norm = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim();

// "lance-moi YouTube", "ouvre le site YouTube", "open YouTube", "launch the Discord app"… and nothing more in the sentence.
const OPEN = /^(?:(?:lance|lancer|ouvre|ouvrir|demarre|demarrer)(?: moi)?(?: (?:le|la|l|les))?(?: (?:site|application|appli|app))?(?: (?:de|d))?|(?:open|launch|start)(?: (?:the|my))?(?: (?:site|website|application|app))?) (.+)$/;

/** A shortcut from the user's list, or null (the request then goes to Claude). */
export function matchQuick(command: string, shortcuts: Record<string, string>): { name: string; target: string } | null {
  const m = OPEN.exec(norm(command));
  if (!m) return null;
  const wanted = m[1].replace(/ (?:app|application|site|website)$/, "").replace(/ /g, "");
  for (const [name, target] of Object.entries(shortcuts)) {
    if (norm(name).replace(/ /g, "") === wanted) return { name, target };
  }
  return null;
}

export const quickLine = (name: string): Line => ({ jp: `了。${name}を開きます。`, fr: t("quick.open", { name: name }) });

/** « ferme » / « close »: only meaningful while the growth panel is shown (the state decides), never a Claude request there. */
const PANEL_CLOSE = /^(?:ferme|fermer|close)(?: (?:le|la|l|ce|cet|cette|the|this|it))?(?: (?:panneau|panel|fenetre|window|ca|cela|it))?$/;
export const isPanelClose = (text: string): boolean => PANEL_CLOSE.test(norm(text));
