import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

export const ROOT = resolveRoot(dirname(fileURLToPath(import.meta.url)));

export type Confirmation = "toujours" | "risque" | "auto";

export interface BrainSettings {
  projectDir: string;
  confirmation: Confirmation;
  model?: string;
  maxTurns: number;
  confirmTimeoutMs: number;
  longTaskMs: number;
}

export const DEFAULTS: BrainSettings = {
  projectDir: ROOT,
  confirmation: "toujours",
  maxTurns: 40,
  confirmTimeoutMs: 30_000,
  longTaskMs: 600_000,
};

/** Reads the "brain" section of settings.json; invalid values fall back to the (safe) defaults. */
export function loadBrainSettings(path: string = resolve(ROOT, "settings.json")): BrainSettings {
  const s: BrainSettings = { ...DEFAULTS };
  if (!existsSync(path)) return s;
  const section = (JSON.parse(readFileSync(path, "utf8")).brain ?? {}) as Record<string, unknown>;
  if (typeof section.projectDir === "string" && section.projectDir) s.projectDir = resolve(ROOT, section.projectDir);
  if (section.confirmation === "toujours" || section.confirmation === "risque" || section.confirmation === "auto") {
    s.confirmation = section.confirmation;
  }
  if (typeof section.model === "string" && section.model) s.model = section.model;
  for (const key of ["maxTurns", "confirmTimeoutMs", "longTaskMs"] as const) {
    const v = section[key];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) s[key] = v;
  }
  return s;
}

/** Skill bonuses (spec compétences §4): only longer tasks and a later « continuer ? » — never the confirmation or the project. */
export function applyFactors(s: BrainSettings, f?: { etapes?: number; continuer?: number }): BrainSettings {
  const k = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 3 ? v : 1);
  return { ...s, maxTurns: Math.round(s.maxTurns * k(f?.etapes)), longTaskMs: Math.round(s.longTaskMs * k(f?.continuer)) };
}
