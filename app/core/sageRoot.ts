import { readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

// Pure helpers, no work at import time: shared by brain/settings.ts (ROOT) and the agent hook command (its settings.json).

/** Repo root from this file's folder: app/brain in sources, app/dist/brain once compiled for Electron. */
export function rootFrom(dir: string): string {
  return resolve(dir, basename(dirname(dir)) === "dist" ? "../../.." : "../..");
}

const readOrNull = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** The file, in the app's userData folder, that holds the project folder the user picked at first launch. */
export const PICKED_ROOT_FILE = "project-root.json";
/** Electron's userData folder name: package.json "name", the same in development and in a packaged app. */
export const USER_DATA_NAME = "grand-sage-app";

/** The picked-root file outside Electron (the agent hook command): Electron's default userData folder on macOS. */
export const defaultPickedFile = (home: string): string =>
  join(home, "Library", "Application Support", USER_DATA_NAME, PICKED_ROOT_FILE);

export const pickedRootJson = (root: string): string => `${JSON.stringify({ root })}\n`;

/** The "root" string of a {"root": "..."} file, or null (missing, malformed or empty). */
function rootIn(text: string | null): string | null {
  if (!text) return null;
  try {
    const root = (JSON.parse(text) as { root?: unknown } | null)?.root;
    return typeof root === "string" && root ? root : null;
  } catch {
    return null;
  }
}

/** The folder stored by the first-launch folder picker (absolute only), or null. */
export function readPickedRoot(file: string, read: (file: string) => string | null = readOrNull): string | null {
  const root = rootIn(read(file));
  return root && isAbsolute(root) ? resolve(root) : null;
}

const kindOf = (path: string): "dir" | "file" | null => {
  try {
    const s = statSync(path);
    return s.isDirectory() ? "dir" : s.isFile() ? "file" : null;
  } catch {
    return null;
  }
};

/** A cloned Great-Sage folder: the voice runtime (voice/) and the settings (settings.json) are there. */
export function looksLikeRoot(dir: string, kind: (path: string) => "dir" | "file" | null = kindOf): boolean {
  if (!isAbsolute(dir)) return false;
  return kind(join(dir, "voice")) === "dir" && kind(join(dir, "settings.json")) === "file";
}

/** Code running from inside a macOS app bundle: the repository layout guess means nothing there. */
export const insideAppBundle = (dir: string): boolean => /\.app\/Contents\/Resources\//.test(`${dir}/`);

export type RootSource = "env" | "bundle" | "picked" | "repo";
export interface FoundRoot { root: string; source: RootSource }
export interface RootDeps {
  read?: (file: string) => string | null;
  /** userData file of the folder picked at first launch; without it, that step is skipped */
  pickedFile?: string;
  /** a picked folder must still hold the project (moved or deleted: the app asks again) */
  isRoot?: (dir: string) => boolean;
}

/**
 * Project folder (settings.json, data/, runtime/, voice/), in this order:
 * SAGE_ROOT; the folder a personal Grand Sage.app was built for (sage-root.json next to its package.json, npm run package);
 * the folder the user picked at first launch (userData); the repository layout when running from source.
 * Null inside a public app bundle where none of them is set: the app then asks for the folder.
 */
export function findRoot(dir: string, env: Record<string, string | undefined> = process.env, deps: RootDeps = {}): FoundRoot | null {
  const read = deps.read ?? readOrNull;
  if (env.SAGE_ROOT) return { root: resolve(env.SAGE_ROOT), source: "env" };
  const built = rootIn(read(resolve(dir, "../..", "sage-root.json")));
  if (built) return { root: resolve(built), source: "bundle" };
  if (deps.pickedFile) {
    const picked = readPickedRoot(deps.pickedFile, read);
    if (picked && (deps.isRoot ?? looksLikeRoot)(picked)) return { root: picked, source: "picked" };
  }
  if (!insideAppBundle(dir)) return { root: rootFrom(dir), source: "repo" };
  return null;
}

/** findRoot, or the repository layout guess when nothing is found (ROOT stays a path; main.ts asks for the folder first). */
export function resolveRoot(dir: string, env: Record<string, string | undefined> = process.env,
  read: (file: string) => string | null = readOrNull, pickedFile?: string, isRoot?: (dir: string) => boolean): string {
  return findRoot(dir, env, { read, pickedFile, isRoot })?.root ?? rootFrom(dir);
}
