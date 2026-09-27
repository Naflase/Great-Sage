import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "./suggestions.js";

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

function coerce(raw: unknown): SuggestionsData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const items = (Array.isArray(raw.items) ? raw.items : []).filter((s: unknown) => isObject(s)
    && typeof s.id === "string" && typeof s.cle === "string" && typeof s.titre === "string" && typeof s.etat === "string"
    && isObject(s.action) && typeof s.action.type === "string");
  const o = isObject(raw.observations) ? raw.observations : {};
  const dates = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    version: 1, items,
    observations: {
      variantes: Object.fromEntries(Object.entries(isObject(o.variantes) ? o.variantes : {}).map(([k, v]) => [k, dates(v)])),
      coupures: dates(o.coupures),
      confirmations: (Array.isArray(o.confirmations) ? o.confirmations : [])
        .filter((c: unknown) => isObject(c) && typeof c.date === "string" && typeof c.ok === "boolean"),
    },
    voix: {
      derniere: typeof raw.voix?.derniere === "string" ? raw.voix.derniere : null,
      derniereCode: typeof raw.voix?.derniereCode === "string" ? raw.voix.derniereCode : null,
    },
  };
}

export function loadSuggestions(path: string, now: Date = new Date()): { data: SuggestionsData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_SUGGESTIONS), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch { // read-only data folder: start empty, the damaged file is left as it is
    return { data: structuredClone(EMPTY_SUGGESTIONS), warning: `Suggestions illisibles ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_SUGGESTIONS), warning: `Suggestions illisibles, mises de côté dans ${basename(aside)}.` };
}

export function saveSuggestions(path: string, data: SuggestionsData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
