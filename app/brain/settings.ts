import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Repo root from this file's folder: app/brain in sources, app/dist/brain once compiled for Electron. */
export function rootFrom(dir: string): string {
  return resolve(dir, basename(dirname(dir)) === "dist" ? "../../.." : "../..");
}

export const ROOT = rootFrom(dirname(fileURLToPath(import.meta.url)));

export type Confirmation = "toujours" | "risque";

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
  if (section.confirmation === "toujours" || section.confirmation === "risque") s.confirmation = section.confirmation;
  if (typeof section.model === "string" && section.model) s.model = section.model;
  for (const key of ["maxTurns", "confirmTimeoutMs", "longTaskMs"] as const) {
    const v = section[key];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) s[key] = v;
  }
  return s;
}
