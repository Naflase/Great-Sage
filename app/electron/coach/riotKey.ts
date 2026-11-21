// The user's own Riot development key, for the players' profiles. It lives in the macOS Keychain (the `security` tool,
// through the same Runner as core/dataKey.ts: arguments as an array, never a shell) and in memory after the first read.
// It is never logged, shown, returned in an error or written to a file: the `security` output is read only to take the
// key out of it and never leaves this module otherwise. Fake mode and tests use the memory store, which runs nothing.
import { RIOT_KEY_SHAPE } from "../../core/coach/riotWebData.js";
import type { Runner } from "../../core/dataKey.js";

export const RIOT_KEY_SERVICE = "Grand Sage — Riot";
export const RIOT_KEY_ACCOUNT = "cle-riot";
/** The longest clipboard text looked at: a key is 42 characters, a little room for spaces around it. */
const CLIPBOARD_MAX = 64;
/** `security` exit code for errSecItemNotFound. */
const NOT_FOUND = 44;

export interface RiotKeyStore {
  /** The key: the memory copy, else one Keychain read (no network). Null when there is none or it is unreadable. */
  get(): Promise<string | null>;
  /** Saves a well-shaped key; false for a malformed key (nothing run) or a Keychain refusal. */
  set(key: string): Promise<boolean>;
  /** Deletes the Keychain item and forgets the memory copy; true when no key is left (deleted, or there was none). */
  clear(): Promise<boolean>;
  /** True after a successful get or set, false after clear. */
  known(): boolean;
}

const isKey = (v: unknown): v is string => typeof v === "string" && RIOT_KEY_SHAPE.test(v);

export function createRiotKeyStore(o: { run: Runner } | { memory: true }): RiotKeyStore {
  let key: string | null = null;
  let generation = 0;   // bumped by set and clear: a Keychain read that started before them never overwrites their result
  if ("memory" in o && o.memory === true) {
    return {
      get: async () => key,
      set: async (k) => { if (!isKey(k)) return false; key = k; return true; },
      clear: async () => { key = null; return true; },
      known: () => key !== null,
    };
  }
  const run = (o as { run: Runner }).run;
  /** The answer of `security`, or null when it could not run. Its output never leaves this module. */
  const security = async (args: string[]): Promise<{ code: number; out: string } | null> => {
    try {
      const r = await run("security", args);
      return { code: r.code, out: typeof r.out === "string" ? r.out : "" };
    } catch {
      return null;
    }
  };
  const item = ["-s", RIOT_KEY_SERVICE, "-a", RIOT_KEY_ACCOUNT];
  return {
    async get() {
      if (key !== null) return key;
      const asked = generation;
      const r = await security(["find-generic-password", ...item, "-w"]);
      if (r === null || r.code !== 0 || asked !== generation) return key;
      const found = r.out.trim();
      if (!isKey(found)) return null;
      key = found;
      return key;
    },
    async set(k) {
      if (!isKey(k)) return false;
      const mine = ++generation;
      const r = await security(["add-generic-password", "-U", ...item, "-w", k]);
      if (r === null || r.code !== 0) return false;
      if (mine === generation) key = k;   // a clear or another set after this one has the last word in memory
      return true;
    },
    async clear() {
      key = null;   // forgotten first: a key the user deleted is never sent again, even if the Keychain refuses
      generation++;
      const r = await security(["delete-generic-password", ...item]);
      return r !== null && (r.code === 0 || r.code === NOT_FOUND);
    },
    known: () => key !== null,
  };
}

/** The key in a pasted text: a string of at most 64 characters that, trimmed, has the key's shape; anything else is null. */
export function keyFromClipboard(text: unknown): string | null {
  if (typeof text !== "string" || text.length > CLIPBOARD_MAX) return null;
  const k = text.trim();
  return isKey(k) ? k : null;
}
