import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_GROWTH, type GrowthData } from "./growth.js";

// Same rule as settings.json shortcuts: only an https site or an app name.
const SAFE_TARGET = /^https:\/\/\S+$|^app:[\w .-]+$/;
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function coerce(raw: unknown): GrowthData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, any>;
  if (r.version !== 1 || typeof r.points !== "number") return null;
  const raccourcis = r.raccourcis && typeof r.raccourcis === "object"
    ? Object.fromEntries(Object.entries(r.raccourcis).filter((e): e is [string, string] => typeof e[1] === "string" && SAFE_TARGET.test(e[1])))
    : {};
  return {
    ...EMPTY_GROWTH, points: r.points, journal: list(r.journal),
    compteurs: { ...EMPTY_GROWTH.compteurs, ...(r.compteurs && typeof r.compteurs === "object" ? r.compteurs : {}) },
    fichiers: list(r.fichiers), competences: list(r.competences), preferences: list(r.preferences), raccourcis,
    evolution: typeof r.evolution === "string" ? r.evolution : null,
    evolutionReportee: typeof r.evolutionReportee === "string" && !Number.isNaN(Date.parse(r.evolutionReportee)) ? r.evolutionReportee : null,
  };
}

/** Never deletes anything: an unreadable file is renamed aside and a fresh progression starts. */
export function loadGrowth(path: string, now: Date = new Date()): { data: GrowthData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_GROWTH), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch { // read-only data folder: start empty, the damaged file is left as it is
    return { data: structuredClone(EMPTY_GROWTH), warning: `Progression illisible ; impossible de le mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.` };
  }
  return { data: structuredClone(EMPTY_GROWTH), warning: `Progression illisible, mise de côté dans ${basename(aside)}.` };
}

/** Temporary file then rename, so an interruption never leaves a half-written progression. */
export function saveGrowth(path: string, data: GrowthData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
