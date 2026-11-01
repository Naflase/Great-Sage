import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { resolveRoot } from "../core/sageRoot.js";
import { fileURLToPath } from "node:url";
import { isProvider, type ProviderId } from "./provider.js";

// rootFrom and resolveRoot live in core/sageRoot.ts (no side effect at import: the agent hook command uses them too).
export { resolveRoot, rootFrom } from "../core/sageRoot.js";

export const ROOT = resolveRoot(dirname(fileURLToPath(import.meta.url)));

export type Confirmation = "toujours" | "risque" | "auto";

export interface BrainSettings {
  projectDir: string;
  provider: ProviderId;
  confirmation: Confirmation;
  model?: string;
  maxTurns: number;
  confirmTimeoutMs: number;
  longTaskMs: number;
}

export const DEFAULTS: BrainSettings = {
  projectDir: ROOT,
  provider: "claude",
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
  if (isProvider(section.provider)) s.provider = section.provider;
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
