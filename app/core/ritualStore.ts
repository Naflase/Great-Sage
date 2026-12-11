import { readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readProtected, writeProtected } from "./protectedStore.js";
import { dataCodec, makeCodec, setDataCodec, type DataCodec } from "./secureFile.js";
import type { HabitQuestion, RitualStamps } from "./rituals.js";
import { TASKS_PER_SOURCE, type Strike, type Task } from "./tasks.js";
import { SCHEDULES_MAX, SCHEDULE_TEXT_MAX, type Schedule } from "./schedules.js";
import { cleanCity, cleanTaskText, cleanTitle, cleanTopic, TOPICS_MAX } from "./untrusted.js";

export interface RitualPrefs { meteo: boolean | null; meteoSoir: boolean | null; actus: string[] | null; ville: string | null; soir: boolean | null }
export interface ProjectTasks { dictees: Task[]; rayees: Strike[]; refusees: string[] }
export interface RitualData { version: 1; prefs: RitualPrefs; asked: HabitQuestion[]; stamps: RitualStamps; bonjours: string[]; taches: Record<string, ProjectTasks>; planifiees: Schedule[] }

export const RECENT_GREETINGS = 5;
export const EMPTY_RITUALS: RitualData = {
  version: 1, prefs: { meteo: null, meteoSoir: null, actus: null, ville: null, soir: null }, asked: [],
  stamps: { bonjour: null, rebonjour: null, soir: null, nuit: null, question: null, reprise: {} }, bonjours: [], taches: {}, planifiees: [],
};
const PROJECTS_MAX = 30;
const STRIKES_MAX = 200;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const boolean = (v: unknown): boolean | null => typeof v === "boolean" ? v : null;
const timestamp = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
const question = (v: unknown): v is HabitQuestion => v === "meteo" || v === "actus" || v === "soir";
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9]{1,128}$/.test(v);
const id = (v: unknown): v is string => typeof v === "string" && cleanTaskText(v) === v;
const projectKey = (v: string): boolean => v.length > 0 && v.length <= 4096 && !(v in Object.prototype)
  && !/[\p{Cc}\p{Cf}\u2028\u2029\u034F\p{Cs}]/u.test(v);

function day(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const at = Date.parse(v);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === v ? v : null;
}

function tasks(raw: Record<string, unknown>): ProjectTasks {
  const dictees: Task[] = [];
  for (const v of array(raw.dictees)) {
    if (!isObject(v) || !id(v.id) || v.source !== "dictee") continue;
    const texte = cleanTaskText(v.texte);
    if (texte !== null) dictees.push({ id: v.id, texte, source: "dictee" });
    if (dictees.length === TASKS_PER_SOURCE) break;
  }
  const rayees: Strike[] = [];
  for (const v of array(raw.rayees)) {
    if (!isObject(v) || !id(v.id) || !hash(v.commit) || typeof v.at !== "string"
        || !Number.isFinite(Date.parse(v.at)) || typeof v.auto !== "boolean") continue;
    rayees.push({ id: v.id, commit: v.commit, at: v.at, auto: v.auto });
  }
  const refusees = array(raw.refusees).filter((v): v is string => {
    if (typeof v !== "string") return false;
    const split = v.lastIndexOf("|");
    return split > 0 && id(v.slice(0, split)) && hash(v.slice(split + 1));
  });
  return { dictees, rayees: rayees.slice(-STRIKES_MAX), refusees: [...new Set(refusees)] };
}

function schedules(raw: unknown): Schedule[] {
  const out: Schedule[] = [];
  for (const v of array(raw)) {
    if (!isObject(v) || typeof v.id !== "string" || !/^[a-z0-9]{1,32}$/.test(v.id) || out.some(o => o.id === v.id)) continue;
    const days = array(v.jours);
    if (days.length < 1 || days.length > 7 || !days.every(d => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)
        || new Set(days).size !== days.length) continue;
    if (!Number.isInteger(v.heure) || (v.heure as number) < 0 || (v.heure as number) > 23) continue;
    if (!Number.isInteger(v.minute) || (v.minute as number) < 0 || (v.minute as number) > 59) continue;
    const commande = cleanTaskText(v.commande);
    if (commande === null || commande !== v.commande || Array.from(commande).length > SCHEDULE_TEXT_MAX) continue;
    if (typeof v.execution !== "boolean") continue;
    if (v.derniere !== null && (typeof v.derniere !== "string" || !Number.isFinite(Date.parse(v.derniere)))) continue;
    out.push({ id: v.id, jours: [...(days as number[])], heure: v.heure as number, minute: v.minute as number, commande,
      execution: v.execution, derniere: v.derniere });
    if (out.length === SCHEDULES_MAX) break;
  }
  return out;
}

function coerce(raw: unknown): RitualData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const prefs = isObject(raw.prefs) ? raw.prefs : {};
  const stamps = isObject(raw.stamps) ? raw.stamps : {};
  const actus = Array.isArray(prefs.actus)
    ? [...new Set(prefs.actus.map(cleanTopic).filter((v): v is string => v !== null))].slice(0, TOPICS_MAX) : null;
  const reprise = Object.fromEntries(Object.entries(isObject(stamps.reprise) ? stamps.reprise : {})
    .filter(([key, value]) => projectKey(key) && day(value) !== null).slice(-PROJECTS_MAX));
  const taches = Object.fromEntries(Object.entries(isObject(raw.taches) ? raw.taches : {})
    .filter(([key, value]) => projectKey(key) && isObject(value)).slice(-PROJECTS_MAX)
    .map(([key, value]) => [key, tasks(value as Record<string, unknown>)]));
  return {
    version: 1, prefs: { meteo: boolean(prefs.meteo), meteoSoir: boolean(prefs.meteoSoir), actus, ville: cleanCity(prefs.ville), soir: boolean(prefs.soir) },
    asked: [...new Set(array(raw.asked).filter(question))],
    stamps: { bonjour: day(stamps.bonjour), rebonjour: timestamp(stamps.rebonjour), soir: day(stamps.soir),
      nuit: timestamp(stamps.nuit), question: day(stamps.question), reprise: reprise as Record<string, string> },
    bonjours: array(raw.bonjours).map(cleanTitle).filter((v): v is string => v !== null).slice(-RECENT_GREETINGS), taches,
    planifiees: schedules(raw.planifiees),
  };
}

export class RitualStore {
  private readonly codec: DataCodec | undefined;

  constructor(private readonly file: string, key?: Buffer) {
    this.codec = key === undefined ? undefined : makeCodec(key);
  }

  /** An explicit key uses the same protected-file path without changing the app's shared codec. */
  private withCodec<T>(run: () => T): T {
    const previous = dataCodec();
    if (this.codec) setDataCodec(this.codec);
    try { return run(); } finally { if (this.codec) setDataCodec(previous); }
  }

  load(): RitualData {
    return this.withCodec(() => {
      const read = readProtected(this.file);
      if (read.kind === "absent" || read.kind === "locked") return structuredClone(EMPTY_RITUALS);
      try {
        const data = read.kind === "text" ? coerce(JSON.parse(read.text)) : null;
        if (data) return data;
      } catch {
        // Only damaged JSON or schema is set aside, never a codec refusal.
      }
      const aside = `${this.file}.corrompu-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      try { renameSync(this.file, aside); } catch { /* leave an unreadable file untouched */ }
      return structuredClone(EMPTY_RITUALS);
    });
  }

  save(d: RitualData): boolean {
    return this.withCodec(() => {
      // Probe with this store's codec even if another store has already checked the path.
      if (readProtected(this.file).kind === "locked") return false;
      return writeProtected(this.file, JSON.stringify(coerce(d) ?? structuredClone(EMPTY_RITUALS), null, 2) + "\n");
    });
  }

  /**
   * « Tout oublier »: the file is emptied and every `rituels.json.corrompu-*` copy next to it is removed (they may hold the
   * city, the topics and the tasks). False, and nothing touched, when the file is locked (wrong key).
   */
  forget(): boolean {
    return this.withCodec(() => {
      if (readProtected(this.file).kind === "locked") return false;
      writeProtected(this.file, JSON.stringify(structuredClone(EMPTY_RITUALS), null, 2) + "\n");
      const dir = dirname(this.file);
      let ok = true;
      try {
        for (const e of readdirSync(dir)) {
          if (!e.startsWith(`${basename(this.file)}.corrompu-`)) continue;
          try { rmSync(join(dir, e), { force: true }); } catch { ok = false; }
        }
      } catch { ok = false; }
      return ok;
    });
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
