import { renameSync } from "node:fs";
import { basename } from "node:path";
import { cleanName, cleanReading } from "./onboarding.js";
import { readProtected, writeProtected } from "./protectedStore.js";

/**
 * The user's name and whether the Sage may say it. Lives in ONE private file OUTSIDE the project tree (Electron's
 * userData, resolved in main), so no Claude task, backup or beat can reach it. Never throws.
 */
export interface Identity {
  name: string | null;
  sayName: boolean;
  /** Katakana reading of the name for the Japanese voice (Nom reçu); absent when none was given. */
  reading?: string | null;
}

const NOBODY = (): Identity => ({ name: null, sayName: false });

function coerce(raw: unknown): Identity | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== 1) return null;
  const reading = cleanReading(o.reading);
  return { name: cleanName(o.name), sayName: o.sayName === true, ...(reading ? { reading } : {}) };
}

/**
 * A damaged file is renamed aside and the user is read as nobody (the intro's name step can ask again).
 * locked: the file cannot be decrypted; it is left as it is and saveIdentity writes nothing until the next start.
 */
export function loadIdentity(path: string, now: Date = new Date()): { identity: Identity; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { identity: NOBODY(), warning: null };
  if (read.kind === "locked") return { identity: NOBODY(), locked: true,
    warning: `Identité verrouillée : ${basename(path)} ne peut pas être déchiffré (clé incorrecte ou fichier modifié) ; il est laissé tel quel et rien n'y sera enregistré.` };
  if (read.kind === "unreadable") return { identity: NOBODY(), warning: `Identité illisible : ${basename(path)} est laissé tel quel.` };
  try {
    const identity = coerce(JSON.parse(read.text));
    if (identity) return { identity, warning: null };
  } catch {
    // unreadable JSON: set aside below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
    return { identity: NOBODY(), warning: `Identité illisible, mise de côté dans ${basename(aside)}.` };
  } catch {
    return { identity: NOBODY(), warning: `Identité illisible ; impossible de la mettre de côté : ${basename(path)} est laissé tel quel.` };
  }
}

/** Cleaned, then encrypted at rest (0600 in every case), temporary file and rename. False when nothing was written (locked or fs error). */
export function saveIdentity(path: string, identity: Identity): boolean {
  try {
    const reading = cleanReading(identity.reading);
    const body = { version: 1, name: cleanName(identity.name), sayName: identity.sayName === true, ...(reading ? { reading } : {}) };
    return writeProtected(path, JSON.stringify(body, null, 2) + "\n", { private: true });
  } catch {
    return false;
  }
}

/**
 * For the one-time move out of an old onboarding.json. True when the identity file holds a name afterwards or the
 * legacy file had none, i.e. when the legacy copy may be dropped; an existing identity always wins over the legacy one.
 */
export function migrateLegacy(path: string): (legacy: Identity) => boolean {
  return (legacy) => {
    if (loadIdentity(path).identity.name !== null || legacy.name === null) return true;
    return saveIdentity(path, legacy);
  };
}
