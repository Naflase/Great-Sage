import { renameSync } from "node:fs";
import { basename } from "node:path";
import { t } from "./i18n.js";
import { readProtected, writeProtected } from "./protectedStore.js";
import { cleanNotion, cleanNotions, type Notion } from "./untrusted.js";

/** `somme` (sum of the difficulties received) keeps the mean exact; files written before it rebuild it from the mean. */
export interface NotionStat { vues: number; dernier: string; difficulte: number; somme?: number }
export interface ProgressionData { version: 1; notions: Record<string, NotionStat> }

export const EMPTY_PROGRESSION: ProgressionData = { version: 1, notions: {} };
export const MAX_NOTIONS = 200;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const round = (n: number): number => Math.round(n * 100) / 100;

/** Keep the most recently seen notions, including when loading a hand-edited file. */
function bounded(notions: Record<string, NotionStat>): Record<string, NotionStat> {
  return Object.fromEntries(Object.entries(notions)
    .sort((a, b) => Date.parse(b[1].dernier) - Date.parse(a[1].dernier))
    .slice(0, MAX_NOTIONS));
}

function coerce(raw: unknown): ProgressionData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const notions: Record<string, NotionStat> = {};
  for (const [key, value] of Object.entries(isObject(raw.notions) ? raw.notions : {})) {
    const nom = cleanNotion(key);
    if (nom === null || !isObject(value)) continue;
    const { vues, dernier, difficulte, somme } = value;
    if (typeof vues !== "number" || !Number.isSafeInteger(vues) || vues < 1 ||
        typeof dernier !== "string" || !Number.isFinite(Date.parse(dernier)) ||
        typeof difficulte !== "number" || !Number.isFinite(difficulte) || difficulte < 1 || difficulte > 3) continue;
    const sum = typeof somme === "number" && Number.isFinite(somme) && somme >= vues && somme <= 3 * vues ? { somme } : {};
    notions[nom] = { vues, dernier: new Date(dernier).toISOString(), difficulte: round(difficulte), ...sum };
  }
  return { version: 1, notions: bounded(notions) };
}

/** Pure reducer; validate the untrusted tags before using their names as keys. */
export function recordNotions(d: ProgressionData, notions: Notion[], now: Date): ProgressionData {
  const next = Object.fromEntries(Object.entries(d.notions).map(([nom, stat]) => [nom, { ...stat }]));
  for (const { nom, difficulte } of cleanNotions(notions)) {
    const previous = next[nom];
    const vues = (previous?.vues ?? 0) + 1;
    const somme = (previous ? previous.somme ?? previous.difficulte * previous.vues : 0) + difficulte;
    next[nom] = { vues, dernier: now.toISOString(), difficulte: round(somme / vues), somme };
  }
  return { version: 1, notions: bounded(next) };
}

/** A codec refusal locks the file; only damaged JSON or an invalid version is set aside. */
export function loadProgression(path: string, now: Date = new Date()): { data: ProgressionData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_PROGRESSION), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_PROGRESSION), locked: true,
    warning: t("memoryStore.locked", { file: basename(path) }) };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text)) : null;
    if (data) return { data, warning: null };
  } catch {
    // Damaged JSON is handled below, like loadMemory.
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch {
    return { data: structuredClone(EMPTY_PROGRESSION), warning: t("memoryStore.cannotSetAside", { file: basename(path) }) };
  }
  return { data: structuredClone(EMPTY_PROGRESSION), warning: t("memoryStore.setAside", { file: basename(aside) }) };
}

/** Atomic write through the shared codec; false means the locked file was left untouched. */
export function saveProgression(path: string, d: ProgressionData): boolean {
  return writeProtected(path, JSON.stringify(d, null, 2) + "\n");
}
