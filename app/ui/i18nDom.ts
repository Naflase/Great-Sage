import { isLanguage, setLanguage, t, type Language, type MessageKey } from "../core/i18n.js";

/** A leaf of a text table: computed on each read, so the table follows the active language (the renderer bundles core/i18n). */
type Leaf = () => string;
export type Live<S> = S extends Leaf ? string : S extends string | readonly unknown[] ? S : { readonly [P in keyof S]: Live<S[P]> };

/** The leaf for a plain message (no parameters). */
export const msg = (key: MessageKey): Leaf => () => t(key);

/** Turns a table of leaves (and untranslated constants) into an object whose properties read the active language. */
export function live<S extends object>(spec: S): Live<S> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(spec)) {
    if (typeof value === "function") Object.defineProperty(out, name, { enumerable: true, get: value as Leaf });
    else if (value !== null && typeof value === "object" && !Array.isArray(value)) out[name] = live(value);
    else out[name] = value;
  }
  return out as Live<S>;
}

const ATTRIBUTES = ["aria-label", "placeholder", "title"] as const;

/** Fills every [data-i18n] (text) and [data-i18n-aria-label | -placeholder | -title] (attribute) with the active language; {name} is the product name. */
export function applyDom(doc: Document): void {
  const params = { name: t("app.name") };
  doc.querySelectorAll<HTMLElement>("[data-i18n]").forEach((e) => { e.textContent = t(e.dataset.i18n as MessageKey, params); });
  for (const attr of ATTRIBUTES) {
    doc.querySelectorAll<HTMLElement>(`[data-i18n-${attr}]`).forEach((e) => {
      e.setAttribute(attr, t(e.getAttribute(`data-i18n-${attr}`) as MessageKey, params));
    });
  }
}

/** The `lang` query a window is opened with (main passes it); null when absent or invalid. */
export function langFromSearch(search: string): Language | null {
  const v = new URLSearchParams(search).get("lang");
  return isLanguage(v) ? v : null;
}

/** Makes `lang` the language of this window: dictionary, <html lang>, static texts. Anything but "fr" / "en" is ignored. */
export function useLanguage(doc: Document, lang: unknown): boolean {
  if (!isLanguage(lang)) return false;
  setLanguage(lang);
  doc.documentElement.lang = lang;
  applyDom(doc);
  return true;
}

/** A secondary window starts in the language of its `?lang=` query (French without it) and fills its static texts. */
export function initWindowLanguage(doc: Document, search: string = typeof location === "undefined" ? "" : location.search): void {
  if (!useLanguage(doc, langFromSearch(search))) applyDom(doc);
}
