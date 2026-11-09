import { t } from "./i18n.js";
import { renameSync } from "node:fs";
import { basename } from "node:path";
import { EMPTY_SUGGESTIONS, SITES_MAX, SITE_WINDOW_DAYS, type SuggestionsData } from "./suggestions.js";
import { readProtected, writeProtected } from "./protectedStore.js";

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

function coerce(raw: unknown, now: Date): SuggestionsData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const items = (Array.isArray(raw.items) ? raw.items : []).filter((s: unknown) => isObject(s)
    && typeof s.id === "string" && typeof s.cle === "string" && typeof s.titre === "string" && typeof s.etat === "string"
    && isObject(s.action) && typeof s.action.type === "string");
  const o = isObject(raw.observations) ? raw.observations : {};
  const dates = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const cutoff = now.getTime() - SITE_WINDOW_DAYS * 86_400_000;
  const sites = Object.fromEntries(Object.entries(isObject(o.sites) ? o.sites : {})
    .map(([k, v]) => [k, dates(v).filter((x) => new Date(x).getTime() >= cutoff)] as const)
    .filter(([, v]) => v.length).slice(-SITES_MAX));
  return {
    version: 1, items,
    observations: {
      variantes: Object.fromEntries(Object.entries(isObject(o.variantes) ? o.variantes : {}).map(([k, v]) => [k, dates(v)])),
      coupures: dates(o.coupures),
      confirmations: (Array.isArray(o.confirmations) ? o.confirmations : [])
        .filter((c: unknown) => isObject(c) && typeof c.date === "string" && typeof c.ok === "boolean"),
      ...(Object.keys(sites).length ? { sites } : {}),
    },
    voix: {
      derniere: typeof raw.voix?.derniere === "string" ? raw.voix.derniere : null,
      derniereCode: typeof raw.voix?.derniereCode === "string" ? raw.voix.derniereCode : null,
    },
  };
}

/** locked: the file cannot be decrypted; it is left as it is and saveSuggestions writes nothing until the next start. */
export function loadSuggestions(path: string, now: Date = new Date()): { data: SuggestionsData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_SUGGESTIONS), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_SUGGESTIONS), locked: true,
    warning: t("suggestionsStore.locked", { file: basename(path) }) };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text), now) : null;
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch { // read-only data folder: start empty, the damaged file is left as it is
    return { data: structuredClone(EMPTY_SUGGESTIONS), warning: t("suggestionsStore.cannotSetAside", { file: basename(path) }) };
  }
  return { data: structuredClone(EMPTY_SUGGESTIONS), warning: t("suggestionsStore.setAside", { file: basename(aside) }) };
}

/** Encrypted at rest (secureFile); a no-op while the file is locked (returns false: nothing written). */
export function saveSuggestions(path: string, data: SuggestionsData): boolean {
  return writeProtected(path, JSON.stringify(data, null, 2) + "\n");
}
