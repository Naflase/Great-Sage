import { t } from "./i18n.js";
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
  /** The provider choice was shown (full onboarding finished, or the one-time offer to an existing install). Absent = false in old files. */
  providerAsked?: boolean;
  params: OnboardingParams | null;
  skills: string[];
}

/** What an old onboarding.json may still carry: handed to the identity store once, then removed from the file. */
export interface LegacyIdentity { name: string | null; sayName: boolean }
/** Moves a legacy name to the private identity file; true when the file now holds it (or already had one), so it may be dropped. */
export type MigrateIdentity = (legacy: LegacyIdentity) => boolean;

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

/** Only old files carry the keys; null when neither is there. */
function legacyOf(raw: unknown): LegacyIdentity | null {
  if (!isObject(raw) || !("name" in raw || "sayName" in raw)) return null;
  return { name: cleanName(raw.name), sayName: raw.sayName === true };
}

function coerce(raw: unknown): OnboardingData | null {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.done !== "boolean") return null;
  const finishedAt = typeof raw.finishedAt === "string" && Number.isFinite(Date.parse(raw.finishedAt)) ? raw.finishedAt : null;
  const startedAt = typeof raw.startedAt === "string" && Number.isFinite(Date.parse(raw.startedAt)) ? { startedAt: raw.startedAt } : {};
  const providerAsked = typeof raw.providerAsked === "boolean" ? { providerAsked: raw.providerAsked } : {};
  return { version: 1, done: raw.done, finishedAt, ...startedAt, ...providerAsked, params: paramsOf(raw.params), skills: skillIds(raw.skills) };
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
export function loadOnboarding(path: string, now: Date = new Date(), migrate?: MigrateIdentity): { data: OnboardingData; warning: string | null } {
  let warning: string | null = null;
  if (existsSync(path)) {
    try {
      const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
      const data = coerce(raw);
      if (data) {
        const legacy = migrate ? legacyOf(raw) : null;
        if (legacy && migrate!(legacy)) {
          try {
            write(path, data); // rewritten without the name: it must never live in both places
          } catch { // not writable: the next start migrates again
          }
        }
        return { data, warning: null };
      }
    } catch {
      // unreadable JSON: handled below
    }
    const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
    try {
      renameSync(path, aside);
      warning = t("onboardingStore.setAside", { file: basename(aside) });
    } catch { // read-only data folder: the damaged file is left as it is
      warning = t("onboardingStore.cannotSetAside", { file: basename(path) });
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
    ? { ...current, done: true, providerAsked: true }
    : { version: 1, done: true, finishedAt: now.toISOString(), ...(current.startedAt ? { startedAt: current.startedAt } : {}), providerAsked: true,
      params: paramsOf(params), skills: skillIds(skills) };
  if (current.finishedAt !== null && current.done && current.providerAsked === true && existsSync(path)) return data;
  write(path, data);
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
export function startOnboarding(path: string, env: { fake: boolean; force: boolean; providerOffer?: boolean; migrate?: MigrateIdentity }, now: Date = new Date()): OnboardingData {
  if (env.fake && !env.force) {
    const untouched: OnboardingData = { ...fresh(), done: true, finishedAt: now.toISOString() };
    // a fake provider offer (SAGE_PROVIDER_OFFER=1) reads only the flag written by markProviderAsked: offered once, like the real app
    return env.providerOffer && storedProviderAsked(path) ? { ...untouched, providerAsked: true } : untouched;
  }
  const data = env.fake && !existsSync(path) ? fresh() : loadOnboarding(path, now, env.migrate).data;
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

function storedProviderAsked(path: string): boolean {
  try {
    return (JSON.parse(readFileSync(path, "utf8")) as { providerAsked?: unknown } | null)?.providerAsked === true;
  } catch {
    return false;
  }
}

export const shouldOpenOnboarding = (data: OnboardingData): boolean => !data.done;

/** The one-time provider offer to an install that already finished its intro; the file's done/finishedAt are never touched. */
export function shouldOfferProvider(data: OnboardingData, env: { fake: boolean; force: boolean; quiet: boolean; providerOffer?: boolean }): boolean {
  if (!env.providerOffer && (env.quiet || (env.fake && !env.force))) return false;
  return data.done && data.finishedAt !== null && data.providerAsked !== true;
}

/** Records that the choice was shown (set when the window opens, so it is never offered twice); only adds the flag. */
export function markProviderAsked(path: string, current: OnboardingData): OnboardingData {
  const data: OnboardingData = { ...current, providerAsked: true };
  try {
    write(path, data);
  } catch { // not writable: not offered again for this session
  }
  return data;
}
