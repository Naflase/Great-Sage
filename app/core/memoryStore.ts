import { renameSync } from "node:fs";
import { basename } from "node:path";
import { BASE_BONUSES } from "./bonuses.js";
import type { Habits } from "./habits.js";
import { habitOfCommand } from "./habits.js";
import { readProtected, writeProtected } from "./protectedStore.js";

export interface Lesson { texte: string; projet: string | null; date: string }

/** data/memoire.json (spec mémoire §4): local only, never versioned. */
export interface MemoryData {
  version: 1;
  projets: Record<string, { resume: string; maj: string }>;
  lecons: Lesson[];
  habitudes: Habits;
}

export const EMPTY_MEMORY: MemoryData = { version: 1, projets: {}, lecons: [], habitudes: {} };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";

/** Keeps only well-formed entries: a hand-edited file never crashes the Sage. */
function coerce(raw: unknown): MemoryData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const projets = Object.fromEntries(Object.entries(isObject(raw.projets) ? raw.projets : {})
    .filter((e): e is [string, { resume: string; maj: string }] => isObject(e[1]) && str(e[1].resume) && str(e[1].maj))
    .map(([k, v]) => [k, { resume: v.resume, maj: v.maj }]));
  const lecons = (Array.isArray(raw.lecons) ? raw.lecons : [])
    .filter((l): l is Lesson => isObject(l) && str(l.texte) && str(l.date) && (l.projet === null || str(l.projet)))
    .map((l) => ({ texte: l.texte, projet: l.projet, date: l.date }));
  const habitudes = Object.fromEntries(Object.entries(isObject(raw.habitudes) ? raw.habitudes : {})
    .filter((e): e is [string, { libelle: string; fois: unknown }] => isObject(e[1]) && str(e[1].libelle) && Array.isArray(e[1].fois))
    // a command habit kept before the filter existed (secret, bare « oui ») is dropped
    .filter(([k]) => !k.startsWith("tache:") || habitOfCommand(k.slice(6)) !== null)
    .map(([k, v]) => [k, { libelle: v.libelle, fois: (v.fois as unknown[]).filter(str) }]));
  return { version: 1, projets, lecons, habitudes };
}

/** locked: the file cannot be decrypted; it is left as it is and saveMemory writes nothing until the next start. */
export function loadMemory(path: string, now: Date = new Date(), limits = { lecons: BASE_BONUSES.lecons }): { data: MemoryData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_MEMORY), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_MEMORY), locked: true,
    warning: `Mémoire verrouillée : ${basename(path)} ne peut pas être déchiffré (clé incorrecte ou fichier modifié) ; il est laissé tel quel et rien n'y sera enregistré.` };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text)) : null;
    if (data) return { data: { ...data, lecons: data.lecons.slice(-limits.lecons) }, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch { // read-only data folder: start empty, the damaged file is left as it is
    return { data: structuredClone(EMPTY_MEMORY), warning: `Mémoire illisible ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_MEMORY), warning: `Mémoire illisible, mise de côté dans ${basename(aside)}.` };
}

/** Encrypted at rest (secureFile); a no-op while the file is locked (returns false: nothing written). */
export function saveMemory(path: string, data: MemoryData): boolean {
  return writeProtected(path, JSON.stringify(data, null, 2) + "\n");
}
