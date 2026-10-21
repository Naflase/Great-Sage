import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { SecureFileError, readData, writeData } from "./secureFile.js";

/**
 * Shared read/write path of the personal-data stores (memoire, journal, travail, suggestions, identite, progression).
 *
 * A file the codec refuses (wrong key, modified envelope, encrypted but no key) is LOCKED for this process: it is never
 * set aside, never overwritten, and every save to it is a no-op until the next start. Only a JSON or shape problem is
 * treated as damage (set aside by the store, as before encryption existed).
 */

const locked = new Set<string>();
const checked = new Set<string>();

export type ProtectedRead =
  | { kind: "absent" }
  | { kind: "text"; text: string }
  /** fs error (EACCES, EISDIR…): handled by each store as before */
  | { kind: "unreadable" }
  /** refused by the codec: leave the file alone */
  | { kind: "locked" };

export function readProtected(path: string): ProtectedRead {
  const key = resolve(path);
  if (!existsSync(path)) {
    locked.delete(key);
    checked.add(key);
    return { kind: "absent" };
  }
  try {
    const text = readData(path);
    locked.delete(key);
    checked.add(key);
    return { kind: "text", text };
  } catch (e) {
    if (e instanceof SecureFileError) {
      locked.add(key);
      checked.add(key);
      return { kind: "locked" };
    }
    return { kind: "unreadable" };
  }
}

export function isLocked(path: string): boolean {
  return locked.has(resolve(path));
}

/**
 * Writes through the codec, atomically. Returns false (nothing written) when the file is locked; a save that comes
 * before any load probes the file first, so it can never clobber an envelope it cannot open. fs errors are thrown.
 */
export function writeProtected(path: string, text: string, opts: { private?: boolean } = {}): boolean {
  const key = resolve(path);
  if (!checked.has(key)) readProtected(path);
  if (locked.has(key)) return false;
  writeData(path, text, opts);
  return true;
}
