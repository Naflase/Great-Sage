import { renameSync } from "node:fs";
import { basename } from "node:path";
import { EMPTY_JOURNAL, ENTRY_TYPES, MAX_ENTRIES, commandText, type JournalData, type JournalEntry } from "./journal.js";
import { readProtected, writeProtected } from "./protectedStore.js";


const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validDate = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(new Date(v).getTime());

/** Keeps only well-formed entries (hand-edited file), at most the 2000 most recent. */
function coerce(raw: unknown): JournalData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const entries = (Array.isArray(raw.entries) ? raw.entries : [])
    .filter((e): e is JournalEntry => isObject(e) && validDate(e.date) && ENTRY_TYPES.includes(e.type as never) && typeof e.texte === "string")
    .map((e) => ({ date: e.date, type: e.type, texte: e.type === "tache" ? commandText(e.texte) : e.texte,
      ...(typeof e.projet === "string" ? { projet: e.projet } : {}),
      ...(e.issue === "reussie" || e.issue === "echouee" || e.issue === "arretee" ? { issue: e.issue } : {}),
      ...(Number.isInteger(e.tentatives) && (e.tentatives as number) > 1 ? { tentatives: e.tentatives as number } : {}) }))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    .slice(-MAX_ENTRIES);
  const r = isObject(raw.remarques) ? raw.remarques : {};
  const pending = (Array.isArray(r.pending) ? r.pending : [])
    .filter((p): p is { type: "echecs" | "cap"; n: number; date: string } => isObject(p) && (p.type === "echecs" || p.type === "cap")
      && validDate(p.date)
      && typeof p.n === "number" && Number.isSafeInteger(p.n) && p.n >= 0)
    .map(({ type, n, date }) => ({ type, n, date }));
  const remarques = {
    ...(pending.length ? { pending: [...new Map(pending.map((p) => [p.type, p])).values()] } : {}),
    derniere: validDate(r.derniere) ? r.derniere : null,
    jour: typeof r.jour === "string" ? r.jour : "",
    types: Array.isArray(r.types) ? r.types.filter((t): t is string => typeof t === "string") : [],
  };
  return { version: 1, entries, remarques };
}

/** locked: the file cannot be decrypted; it is left as it is and saveJournal writes nothing until the next start. */
export function loadJournal(path: string, now: Date = new Date()): { data: JournalData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_JOURNAL), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_JOURNAL), locked: true,
    warning: `Journal verrouillé : ${basename(path)} ne peut pas être déchiffré (clé incorrecte ou fichier modifié) ; il est laissé tel quel et rien n'y sera enregistré.` };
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
    return { data: structuredClone(EMPTY_JOURNAL), warning: `Journal illisible ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_JOURNAL), warning: `Journal illisible, mis de côté dans ${basename(aside)}.` };
}

/** Encrypted at rest (secureFile); a no-op while the file is locked (returns false: nothing written). */
export function saveJournal(path: string, data: JournalData): boolean {
  return writeProtected(path, JSON.stringify(data) + "\n");
}
