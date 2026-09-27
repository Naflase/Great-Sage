import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_JOURNAL, ENTRY_TYPES, type JournalData, type JournalEntry } from "./journal.js";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validDate = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(new Date(v).getTime());

/** Keeps only well-formed entries (hand-edited file), at most the 2000 most recent. */
function coerce(raw: unknown): JournalData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const entries = (Array.isArray(raw.entries) ? raw.entries : [])
    .filter((e): e is JournalEntry => isObject(e) && validDate(e.date) && ENTRY_TYPES.includes(e.type as never) && typeof e.texte === "string")
    .map((e) => ({ date: e.date, type: e.type, texte: e.texte,
      ...(typeof e.projet === "string" ? { projet: e.projet } : {}),
      ...(e.issue === "reussie" || e.issue === "echouee" || e.issue === "arretee" ? { issue: e.issue } : {}),
      ...(Number.isInteger(e.tentatives) && (e.tentatives as number) > 1 ? { tentatives: e.tentatives as number } : {}) }))
    .slice(-2000);
  const r = isObject(raw.remarques) ? raw.remarques : {};
  const remarques = {
    derniere: validDate(r.derniere) ? r.derniere : null,
    jour: typeof r.jour === "string" ? r.jour : "",
    types: Array.isArray(r.types) ? r.types.filter((t): t is string => typeof t === "string") : [],
  };
  return { version: 1, entries, remarques };
}

export function loadJournal(path: string, now: Date = new Date()): { data: JournalData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_JOURNAL), warning: null };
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
    return { data: structuredClone(EMPTY_JOURNAL), warning: `Journal illisible ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_JOURNAL), warning: `Journal illisible, mis de côté dans ${basename(aside)}.` };
}

export function saveJournal(path: string, data: JournalData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data) + "\n");
  renameSync(tmp, path);
}
