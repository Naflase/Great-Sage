import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { cleanName } from "./onboarding.js";

export type OnboardingParams = Record<string, string | number | boolean | null>;
export interface OnboardingData {
  version: 1;
  done: boolean;
  finishedAt: string | null;
  /** When a new user's window was first opened: marks the file as « a new user's », so a save written later does not make them look existing. */
  startedAt?: string;
  params: OnboardingParams | null;
  skills: string[];
  /**
   * The name the user gave and whether the Sage may say it. Stored ONLY here (never in a prompt, the memory,
   * the journal, a log or the backup: backup.ts skips this file). T8 may use it only for local subtitles
   * when sayName is true. Absent in files written before the name step.
   */
  name?: string | null;
  sayName?: boolean;
}

const MAX_SKILLS = 20;
const MAX_PARAMS = 20;
/** Saves whose presence means the user already lived with the Sage: the intro is never replayed for them. */
const MARKERS = ["croissance.json", "memoire.json", "journal.json"];
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const fresh = (): OnboardingData => ({ version: 1, done: false, finishedAt: null, params: null, skills: [] });
const skillIds = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_SKILLS) : []);

/** Only flat primitive values survive: the parameters feed a pure function, never code. */
function paramsOf(v: unknown): OnboardingParams | null {
  if (!isObject(v)) return null;
  const entries = Object.entries(v).filter((e): e is [string, string | number | boolean | null] =>
    e[1] === null || typeof e[1] === "boolean" || typeof e[1] === "string" || (typeof e[1] === "number" && Number.isFinite(e[1])));
  return Object.fromEntries(entries.slice(0, MAX_PARAMS)); // own properties only
}

function coerce(raw: unknown): OnboardingData | null {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.done !== "boolean") return null;
  const finishedAt = typeof raw.finishedAt === "string" && Number.isFinite(Date.parse(raw.finishedAt)) ? raw.finishedAt : null;
  const startedAt = typeof raw.startedAt === "string" && Number.isFinite(Date.parse(raw.startedAt)) ? { startedAt: raw.startedAt } : {};
  return { version: 1, done: raw.done, finishedAt, ...startedAt, params: paramsOf(raw.params), skills: skillIds(raw.skills), ...nameOf(raw) };
}

/** Old files have neither key and stay as they were; otherwise both are present and validated. */
function nameOf(o: { name?: unknown; sayName?: unknown }): Pick<OnboardingData, "name" | "sayName"> {
  return "name" in o || "sayName" in o ? { name: cleanName(o.name), sayName: o.sayName === true } : {};
}

/** Temporary file then rename, so an interruption never leaves a half-written state. */
function write(path: string, data: OnboardingData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

/**
 * First read decides: an existing user (a save sits next to the file) is marked done and written at once;
 * a new user stays `done: false` and nothing is written here (startOnboarding writes `startedAt` when the window opens). A damaged file is set aside.
 */
export function loadOnboarding(path: string, now: Date = new Date()): { data: OnboardingData; warning: string | null } {
  let warning: string | null = null;
  if (existsSync(path)) {
    try {
      const data = coerce(JSON.parse(readFileSync(path, "utf8")));
      if (data) return { data, warning: null };
    } catch {
      // unreadable JSON: handled below
    }
    const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
    try {
      renameSync(path, aside);
      warning = `Intro illisible, mise de côté dans ${basename(aside)}.`;
    } catch { // read-only data folder: the damaged file is left as it is
      warning = `Intro illisible ; impossible de la mettre de côté (dossier en lecture seule) : ${basename(path)} est laissé tel quel.`;
    }
  }
  const folder = dirname(path);
  if (MARKERS.some(name => existsSync(join(folder, name)))) {
    const data: OnboardingData = { ...fresh(), done: true, finishedAt: now.toISOString() };
    try {
      write(path, data);
    } catch { // not writable: still done for this session
    }
    return { data, warning };
  }
  return { data: fresh(), warning };
}

/** Idempotent: once a finish date exists, a later call keeps its date and skills and rewrites nothing needed. */
export function finishOnboarding(path: string, current: OnboardingData, params: unknown, skills: unknown, now: Date = new Date()): OnboardingData {
  const data: OnboardingData = current.finishedAt !== null
    ? { ...current, done: true }
    : { version: 1, done: true, finishedAt: now.toISOString(), ...(current.startedAt ? { startedAt: current.startedAt } : {}),
      params: paramsOf(params), skills: skillIds(skills), ...nameOf(current) };
  if (current.finishedAt !== null && current.done && existsSync(path)) return data;
  write(path, data);
  return data;
}

/**
 * Records the cleaned name (null if nothing remains) and sayName; the awards are untouched. During a replay the in-memory
 * `done` is false but the user has finished before (finishedAt): the disk keeps done:true, only memory stays on the replay.
 */
export function saveName(path: string, current: OnboardingData, name: unknown, sayName: boolean): OnboardingData {
  const data: OnboardingData = { ...current, name: cleanName(name), sayName: sayName === true };
  write(path, current.finishedAt !== null ? { ...data, done: true } : data);
  return data;
}

/**
 * "Rejouer l'intro": reopens the window by flipping `done` in memory only. Nothing is deleted or written,
 * and finishedAt/skills are kept so finishing again does not award the birth skills a second time.
 */
export function replayOnboarding(current: OnboardingData): OnboardingData {
  return { ...current, done: false };
}

/**
 * State at start-up. Real mode: the stored decision (existing users are done). Fake mode (demos, end-to-end
 * tests): untouched app unless `force` (SAGE_ONBOARDING=1), and then a missing file means a new user even if
 * other fake saves exist, while a written file is respected so a second launch does not replay the intro.
 */
export function startOnboarding(path: string, env: { fake: boolean; force: boolean }, now: Date = new Date()): OnboardingData {
  if (env.fake && !env.force) return { ...fresh(), done: true, finishedAt: now.toISOString() };
  const data = env.fake && !existsSync(path) ? fresh() : loadOnboarding(path, now).data;
  if (!data.done && !existsSync(path)) { // a new user whose window opens: remember it, so closing it early is not « an existing user »
    const started: OnboardingData = { ...data, startedAt: now.toISOString() };
    try {
      write(path, started);
    } catch { // not writable: the intro still opens for this session
    }
    return started;
  }
  return data;
}

export const shouldOpenOnboarding = (data: OnboardingData): boolean => !data.done;
