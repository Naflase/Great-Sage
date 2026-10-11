import { en } from "./locales/en.js";
import { fr, type MessageKey, type Messages } from "./locales/fr.js";

/**
 * Languages of the interface (spec 2026-10-11 « version anglaise »). The Sage's voice stays Japanese whatever is chosen;
 * only subtitles, menus, windows and documents follow. Pure: no file, no network, no Electron (the renderer bundles it too).
 */
export type Language = "fr" | "en";
/** settings.json app.language: "auto" follows the system (English when it is English, French otherwise). */
export type LanguageSetting = "auto" | Language;
export type Params = Record<string, string | number>;
export type { MessageKey, Messages };

export const LANGUAGES: readonly Language[] = ["fr", "en"];
export const MESSAGES: Readonly<Record<Language, Messages>> = { fr, en };
const LOCALES: Record<Language, string> = { fr: "fr-FR", en: "en-US" };

export const isLanguage = (v: unknown): v is Language => v === "fr" || v === "en";
export const isLanguageSetting = (v: unknown): v is LanguageSetting => v === "auto" || isLanguage(v);

/** The language to show: the explicit setting, or for "auto" the system's (a locale starting with "en" → English, else French). */
export function languageOf(setting: LanguageSetting, systemLocale: string | undefined): Language {
  if (isLanguage(setting)) return setting;
  return typeof systemLocale === "string" && systemLocale.toLowerCase().startsWith("en") ? "en" : "fr";
}

let current: Language = "fr";

/** Anything but "fr" / "en" is ignored (the active language never becomes invalid). */
export function setLanguage(lang: Language): void {
  if (isLanguage(lang)) current = lang;
}
export const getLanguage = (): Language => current;
export const localeOf = (lang: Language = current): string => LOCALES[lang];

/** French groups digits with narrow / non-breaking spaces: plain ones read and compare better in subtitles and tests. */
export const formatNumber = (n: number, lang: Language = current, options: Intl.NumberFormatOptions = {}): string =>
  n.toLocaleString(localeOf(lang), options).replace(/[  ]/g, " ");

/** Counts previously displayed without grouping keep that exact French spelling; English uses US separators. */
export const formatCount = (n: number, lang: Language = current): string =>
  formatNumber(n, lang, { useGrouping: lang !== "fr", maximumSignificantDigits: 21 });

/** Replaces {name} with its param (numbers formatted for `lang`); an unknown {name} stays visible rather than vanishing. */
export function interpolate(template: string, params: Params = {}, lang: Language = current): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(params, name)) return whole;
    const v = params[name];
    return typeof v === "number" ? formatNumber(v, lang) : String(v);
  });
}

/** A translate function over one dictionary (tests, future per-window text objects). */
export function createT<D extends Record<string, string>>(dictionary: D, lang: Language = current) {
  return (key: keyof D & string, params?: Params): string => {
    const template = Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
    return template === undefined ? key : interpolate(template, params, lang);
  };
}

/** The message in one given language, whatever the active one (the bilingual language screen). */
export function translate(lang: Language, key: MessageKey, params?: Params): string {
  const dict = MESSAGES[lang] ?? fr;
  const template = Object.hasOwn(dict, key) ? dict[key] : Object.hasOwn(fr, key) ? fr[key] : undefined;
  return template === undefined ? key : interpolate(template, params, lang);
}

/** The message in the active language. */
export const t = (key: MessageKey, params?: Params): string => translate(current, key, params);

/** Picks the form by the language's plural rules (French: 0 and 1 singular; English: only 1); {n} is the formatted count. */
export function plural(n: number, forms: { one: string; other: string }, lang: Language = current): string {
  const form = new Intl.PluralRules(localeOf(lang)).select(n) === "one" ? forms.one : forms.other;
  return interpolate(form, { n }, lang);
}

const unit = (value: number, u: "hour" | "minute" | "second", lang: Language) =>
  new Intl.NumberFormat(localeOf(lang), { style: "unit", unit: u, unitDisplay: "short" }).format(value).replace(/[  ]/g, " ");

/** « 2 h 5 min » / « 2 hr 5 min »; under a minute, seconds; nothing negative or invalid (then « 0 min »). */
export function formatDuration(ms: number, lang: Language = current): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  if (total > 0 && total < 60) return unit(total, "second", lang);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return unit(m, "minute", lang);
  return m === 0 ? unit(h, "hour", lang) : `${unit(h, "hour", lang)} ${unit(m, "minute", lang)}`;
}

export const formatDate = (d: Date, options: Intl.DateTimeFormatOptions, lang: Language = current): string =>
  new Intl.DateTimeFormat(localeOf(lang), options).format(d).replace(/[  ]/g, " ");

/** Code-time cards historically omit “min” after hours in French, and round to hours from 10 h onward. */
export function formatCodeDuration(seconds: number, lang: Language = current): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  if (lang !== "fr") return formatDuration(minutes * 60_000, lang);
  if (!hours) return unit(minutes, "minute", lang);
  return hours < 10 && minutes % 60
    ? `${unit(hours, "hour", lang)} ${formatCount(minutes % 60, lang)}`
    : unit(hours, "hour", lang);
}
