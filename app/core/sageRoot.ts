import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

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

/**
 * Project folder (settings.json, data/, runtime/): SAGE_ROOT, else the folder a packaged Grand Sage.app was built
 * for (sage-root.json next to its package.json), else the repository layout.
 */
export function resolveRoot(dir: string, env: Record<string, string | undefined> = process.env,
  read: (file: string) => string | null = readOrNull): string {
  if (env.SAGE_ROOT) return resolve(env.SAGE_ROOT);
  const text = read(resolve(dir, "../..", "sage-root.json"));
  if (text) {
    try {
      const root = (JSON.parse(text) as { root?: unknown }).root;
      if (typeof root === "string" && root) return resolve(root);
    } catch {
      // malformed: fall back to the repository layout
    }
  }
  return rootFrom(dir);
}
