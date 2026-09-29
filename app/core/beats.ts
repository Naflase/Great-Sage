import { BRANCH, DEP_NAME, EDITOR, FUTURE_MS, LANGUAGE_ID, MAX_BATCH, RETENTION_DAYS, isSensitivePath, orderPath, safeProject, safeRelPath, secretPath } from "./beatRules.js";
import { looksSecret } from "./learning.js";

/** One heartbeat from the editor: where the user works, never what they type. */
export interface Beat { time: number; project: string; file: string; language: string; branch: string | null; isWrite: boolean; editor: string }

export const BEAT_KEYS = ["time", "project", "file", "language", "branch", "isWrite", "editor"] as const;

export interface Dependencies { project: string; actif: boolean; noms: string[] }

const MAX_DEPS = 300;
const DAY_MS = 86_400_000;

type Raw = Record<string, unknown>;

/** A plain object with exactly these own keys (a JSON « __proto__ » key is an own key, hence an extra one). */
function exactly(raw: unknown, keys: readonly string[]): raw is Raw {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const own = Object.keys(raw);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(raw, k));
}

/** Heartbeats come from outside the app: every field is checked, the result is built key by key. */
export function validateBeat(raw: unknown, now: number): Beat | null {
  if (!exactly(raw, BEAT_KEYS)) return null;
  const { time, project, file, language, branch, isWrite, editor } = raw;
  if (typeof time !== "number" || !Number.isInteger(time) || time <= now - RETENTION_DAYS * DAY_MS || time > now + FUTURE_MS) return null;
  if (typeof project !== "string" || !safeProject(project)) return null;
  if (typeof file !== "string" || !safeRelPath(file)) return null;
  // The project itself may be a protected folder (~/.ssh, ~/.aws, …/.git): check the full path too.
  if (isSensitivePath(`${project}/${file}`)) return null;
  if (typeof language !== "string" || !LANGUAGE_ID.test(language.toLowerCase())) return null;
  if (typeof isWrite !== "boolean") return null;
  if (typeof editor !== "string" || !EDITOR.test(editor)) return null;
  const keptBranch = typeof branch === "string" && BRANCH.test(branch) && !secretPath(branch) && !orderPath(branch) ? branch : null;
  return { time, project, file, language: language.toLowerCase(), branch: keptBranch, isWrite, editor };
}

/** The body of POST /battement: null when it is not { battements: [...] } with 1 to MAX_BATCH items. */
export function validateBeats(raw: unknown, now: number): { beats: Beat[]; refused: number } | null {
  if (!exactly(raw, ["battements"])) return null;
  const list = raw.battements;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_BATCH) return null;
  const beats: Beat[] = [];
  for (const item of list) {
    const beat = validateBeat(item, now);
    if (beat) beats.push(beat);
  }
  return { beats, refused: list.length - beats.length };
}

/** The body of POST /dependances: bad names are dropped, the rest lower-cased, deduplicated and sorted. */
export function validateDependencies(raw: unknown): Dependencies | null {
  if (!exactly(raw, ["project", "actif", "noms"])) return null;
  const { project, actif, noms } = raw;
  if (typeof project !== "string" || !safeProject(project) || typeof actif !== "boolean") return null;
  if (!Array.isArray(noms) || noms.length > MAX_DEPS) return null;
  if (!actif) return { project, actif, noms: [] };
  const kept = new Set<string>();
  for (const n of noms) {
    if (typeof n !== "string") continue;
    const name = n.toLowerCase();
    if (DEP_NAME.test(name) && !name.includes("..") && !looksSecret(name)) kept.add(name);
  }
  return { project, actif, noms: [...kept].sort() };
}
