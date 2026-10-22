import { BRANCH, DEP_NAME, EDITOR, FUTURE_MS, LANGUAGE_ID, MAX_BATCH, RESERVED_EDITORS, RETENTION_DAYS, orderPath, safeProject, safeRelPath, secretPath } from "./beatRules.js";
import { cleanAppName } from "./untrusted.js";
import { looksSecret } from "./learning.js";

/** One heartbeat: where someone works, never what they type. `acteur` is present only for an AI agent; absent means the human. */
export interface Beat { time: number; project: string; file: string; language: string; branch: string | null; isWrite: boolean; editor: string; acteur?: "agent" }

export type Actor = "humain" | "agent";
export const BEAT_KEYS = ["time", "project", "file", "language", "branch", "isWrite", "editor"] as const;

export const OPTIONAL_BEAT_KEYS = ["acteur"] as const;
export const actorOf = (b: Pick<Beat, "acteur">): Actor => (b.acteur === "agent" ? "agent" : "humain");

export interface OpenProject { project: string | null; editor: string }

export interface Dependencies { project: string; actif: boolean; noms: string[] }

const MAX_DEPS = 300;
const DAY_MS = 86_400_000;

type Raw = Record<string, unknown>;

/** A plain object with exactly these own keys plus any of `optional` (a JSON « __proto__ » key is an own key, hence an extra one). */
function exactly(raw: unknown, keys: readonly string[], optional: readonly string[] = []): raw is Raw {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const own = Object.keys(raw);
  const extra = optional.filter((k) => Object.hasOwn(raw, k)).length;
  return own.length === keys.length + extra && keys.every((k) => Object.hasOwn(raw, k));
}

/** Heartbeats come from outside the app: every field is checked, the result is built key by key. */
export function validateBeat(raw: unknown, now: number): Beat | null {
  if (!exactly(raw, BEAT_KEYS, OPTIONAL_BEAT_KEYS)) return null;
  const { time, project, file, language, branch, isWrite, editor } = raw;
  const acteur = Object.hasOwn(raw, "acteur") ? raw.acteur : "humain";
  if (acteur !== "humain" && acteur !== "agent") return null;
  if (typeof time !== "number" || !Number.isInteger(time) || time <= now - RETENTION_DAYS * DAY_MS || time > now + FUTURE_MS) return null;
  if (typeof project !== "string" || !safeProject(project)) return null;
  if (typeof file !== "string" || !safeRelPath(file)) return null;
  if (typeof language !== "string" || !LANGUAGE_ID.test(language.toLowerCase())) return null;
  if (typeof isWrite !== "boolean") return null;
  if (typeof editor !== "string" || !EDITOR.test(editor)) return null;
  if (acteur === "agent" && RESERVED_EDITORS.has(editor)) return null; // an agent never passes for the human's editor
  const keptBranch = typeof branch === "string" && BRANCH.test(branch) && !secretPath(branch) && !orderPath(branch) ? branch : null;
  return { time, project, file, language: language.toLowerCase(), branch: keptBranch, isWrite, editor, ...(acteur === "agent" ? { acteur: "agent" as const } : {}) };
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

/** The body of POST /projet: only the open folder and a cleaned editor name. */
export function validateOpenProject(raw: unknown): OpenProject | null {
  if (!exactly(raw, ["project", "editor"])) return null;
  const { project } = raw;
  if (project !== null && (typeof project !== "string" || !project.startsWith("/") || project.length > 1024 ||
    /[\p{Cc}\p{Cf}\u2028\u2029\u034f]/u.test(project) || project.split(/[\\/]/).includes(".."))) return null;
  const editor = cleanAppName(raw.editor);
  if (!editor || editor.length > 40) return null;
  return { project, editor };
}
