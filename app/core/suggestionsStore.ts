import { renameSync } from "node:fs";
import { basename } from "node:path";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "./suggestions.js";
import { readProtected, writeProtected } from "./protectedStore.js";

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

/** locked: the file cannot be decrypted; it is left as it is and saveSuggestions writes nothing until the next start. */
export function loadSuggestions(path: string, now: Date = new Date()): { data: SuggestionsData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_SUGGESTIONS), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_SUGGESTIONS), locked: true,
    warning: `Suggestions verrouillées : ${basename(path)} ne peut pas être déchiffré (clé incorrecte ou fichier modifié) ; il est laissé tel quel et rien n'y sera enregistré.` };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text)) : null;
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

/** Encrypted at rest (secureFile); a no-op while the file is locked (returns false: nothing written). */
export function saveSuggestions(path: string, data: SuggestionsData): boolean {
  return writeProtected(path, JSON.stringify(data, null, 2) + "\n");
}
