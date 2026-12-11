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
export const NOTION_RETENTION_DAYS = 365;
const DAY_MS = 86_400_000;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const round = (n: number): number => Math.round(n * 100) / 100;

/** Keep the most recently seen notions, including when loading a hand-edited file. */
function bounded(notions: Record<string, NotionStat>, now: Date, recent: readonly string[] = []): Record<string, NotionStat> {
  const recentSet = new Set(recent);
  const maxDate = now.getTime();
  const cutoff = maxDate - NOTION_RETENTION_DAYS * DAY_MS;
  const retained = Object.entries(notions).flatMap(([name, stat]) => {
    const parsed = Date.parse(stat.dernier);
    if (!Number.isFinite(parsed)) return [];
    const at = Math.min(parsed, maxDate);
    return at < cutoff ? [] : [[name, { ...stat, dernier: new Date(at).toISOString() }] as const];
  });
  return Object.fromEntries(retained
    .sort((a, b) => {
      const date = Date.parse(b[1].dernier) - Date.parse(a[1].dernier);
      if (date !== 0) return date;
      const touched = Number(recentSet.has(b[0])) - Number(recentSet.has(a[0]));
      if (touched !== 0) return touched;
      return b[1].vues - a[1].vues;
    })
    .slice(0, MAX_NOTIONS));
}

function coerce(raw: unknown, now: Date): ProgressionData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const maxDate = now.getTime();
  const cutoff = maxDate - NOTION_RETENTION_DAYS * DAY_MS;
  const notions: Record<string, NotionStat> = {};
  for (const [key, value] of Object.entries(isObject(raw.notions) ? raw.notions : {})) {
    const nom = cleanNotion(key);
    if (nom === null || !isObject(value)) continue;
    const { vues, dernier, difficulte, somme } = value;
    if (typeof vues !== "number" || !Number.isSafeInteger(vues) || vues < 1 ||
        typeof dernier !== "string" || !Number.isFinite(Date.parse(dernier)) ||
        typeof difficulte !== "number" || !Number.isFinite(difficulte) || difficulte < 1 || difficulte > 3) continue;
    const at = Math.min(Date.parse(dernier), maxDate);
    if (at < cutoff) continue;
    const sum = typeof somme === "number" && Number.isFinite(somme) && somme >= vues && somme <= 3 * vues ? { somme } : {};
    notions[nom] = { vues, dernier: new Date(at).toISOString(), difficulte: round(difficulte), ...sum };
  }
  return { version: 1, notions: bounded(notions, now) };
}

/** Pure reducer; validate the untrusted tags before using their names as keys. */
export function recordNotions(d: ProgressionData, notions: Notion[], now: Date): ProgressionData {
  const next = Object.fromEntries(Object.entries(d.notions).map(([nom, stat]) => [nom, { ...stat }]));
  const recent: string[] = [];
  for (const { nom, difficulte } of cleanNotions(notions)) {
    const previous = next[nom];
    const vues = (previous?.vues ?? 0) + 1;
    const somme = (previous ? previous.somme ?? previous.difficulte * previous.vues : 0) + difficulte;
    next[nom] = { vues, dernier: now.toISOString(), difficulte: round(somme / vues), somme };
    recent.push(nom);
  }
  return { version: 1, notions: bounded(next, now, recent) };
}

/** A codec refusal locks the file; only damaged JSON or an invalid version is set aside. */
export function loadProgression(path: string, now: Date = new Date()): { data: ProgressionData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_PROGRESSION), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_PROGRESSION), locked: true,
    warning: t("memoryStore.locked", { file: basename(path) }) };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text), now) : null;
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
