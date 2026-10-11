import { t } from "./i18n.js";
import { abilities } from "./themes.js";

/** What the Sage knows of the user's name for this one use; the caller reads it from the protected identity store. */
export interface NameCall {
  name: string | null;
  sayName: boolean;
  /** Katakana reading, when the user gave one. */
  reading?: string | null;
}

/** The Sage greets by name at most once in this delay: it never nags. */
export const NAME_CALL_GAP_MS = 5 * 60_000;

/**
 * What the Sage says when it starts listening, or null. Only with the birth skill Nom reçu (ability « nom-dit »)
 * AND the user's consent (sayName). The Japanese line exists only with a katakana reading: a Latin-letter name would
 * be spelled letter by letter by the engine, so without a reading the line is a subtitle only.
 */
export function wakeLine(c: NameCall, owned: ReadonlySet<string>): { fr: string; jp: string | null } | null {
  if (!c.name || c.sayName !== true || !abilities(owned).has("nom-dit")) return null;
  return { fr: t("nameCall.wake", { name: c.name }), jp: c.reading ? `${c.reading}、聞いています。` : null };
}
