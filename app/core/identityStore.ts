import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { cleanName } from "./onboarding.js";

/**
 * The user's name and whether the Sage may say it. Lives in ONE private file OUTSIDE the project tree (Electron's
 * userData, resolved in main), so no Claude task, backup or beat can reach it. Never throws.
 */
export interface Identity {
  name: string | null;
  sayName: boolean;
}

const NOBODY = (): Identity => ({ name: null, sayName: false });

function coerce(raw: unknown): Identity | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== 1) return null;
  return { name: cleanName(o.name), sayName: o.sayName === true };
}

/** A damaged file is renamed aside and the user is read as nobody (the intro's name step can ask again). */
export function loadIdentity(path: string, now: Date = new Date()): { identity: Identity; warning: string | null } {
  if (!existsSync(path)) return { identity: NOBODY(), warning: null };
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch { // unreadable: left as it is
    return { identity: NOBODY(), warning: `Identité illisible : ${basename(path)} est laissé tel quel.` };
  }
  try {
    const identity = coerce(JSON.parse(text));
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

/** Cleaned, then temporary file (0600) and rename. Returns false when nothing could be written. */
export function saveIdentity(path: string, identity: Identity): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.tmp`;
    const body = { version: 1, name: cleanName(identity.name), sayName: identity.sayName === true };
    writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", { mode: 0o600 });
    chmodSync(tmp, 0o600); // a pre-existing temp file keeps its old mode otherwise
    renameSync(tmp, path);
    return true;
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
