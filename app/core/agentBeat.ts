import { posix } from "node:path";
import type { Beat } from "./beats.js";
import { EDITOR, GAP_MS, safeProject, safeRelPath } from "./beatRules.js";
import { languageOfFile } from "./languages.js";

/** Editor ids of the human side (extension, file watcher): an agent may not borrow them. */
export const RESERVED_EDITORS: ReadonlySet<string> = new Set(["vscode", "cursor", "vscodium", "fichiers"]);
export const CLAUDE_EDIT_TOOLS: ReadonlySet<string> = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
export const MAX_HOOK_FILES = 10;
const MAX_PATH_IN = 1_024;
const MAX_PATCH = 512 * 1024;
const MAX_LEVELS = 40;

export type HookEvent = { kind: "edit"; cwd: string; session: string | null; files: string[] } | { kind: "stop"; cwd: string; session: string | null };
export interface PathProbe { /** <dir>/.git exists as a folder or a file (worktree), read with lstat: never through a link, never run. */ hasGit(dir: string): boolean }
export interface Recent { project: string; file: string; language: string; at: number }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const field = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const str = (v: unknown, max = MAX_PATH_IN): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
/** A folder as APFS compares it: case-insensitive, Unicode form insensitive, no trailing slash. */
const key = (p: string) => posix.normalize(p).replace(/(.)\/+$/, "$1").normalize("NFC").toLowerCase();

export function agentName(raw: string | undefined): string | null {
  return raw !== undefined && EDITOR.test(raw) && !RESERVED_EDITORS.has(raw) ? raw : null;
}

/** Paths named by a Codex apply_patch text: added, updated and moved-to files; a deleted file is not work on a file. */
export function patchFiles(patch: string): string[] {
  if (patch.length > MAX_PATCH) return [];
  const out: string[] = [];
  for (const line of patch.split("\n")) {
    const m = /^\*\*\* (?:Add File|Update File|Move to): (.+)$/.exec(line.trimEnd());
    if (m && !out.includes(m[1])) out.push(m[1]);
    if (out.length >= MAX_HOOK_FILES) break;
  }
  return out;
}

/** apply_patch's input, whichever shape the hook gives (open question Q1). */
function codexPatch(input: unknown): string | null {
  if (typeof input === "string") return input;
  const o = obj(input);
  if (!o) return null;
  for (const k of ["input", "patch"]) {
    const s = field(o, k);
    if (typeof s === "string") return s;
  }
  const cmd = field(o, "command");
  return Array.isArray(cmd) && cmd.length === 2 && cmd[0] === "apply_patch" && typeof cmd[1] === "string" ? cmd[1] : null;
}

/** Reads only the event, the tool name, the touched path(s), cwd and the session id; prompts, contents and outputs are never looked at. */
export function readHook(agent: string, payload: unknown): HookEvent | null {
  const p = obj(payload);
  if (!p) return null;
  const cwd = str(field(p, "cwd"));
  if (!cwd || !cwd.startsWith("/")) return null;
  const session = str(field(p, "session_id"), 200);
  const event = field(p, "hook_event_name");
  if (event === "Stop") return { kind: "stop", cwd, session };
  if (agent === "claude-code") {
    const tool = field(p, "tool_name");
    if (event !== "PostToolUse" || typeof tool !== "string" || !CLAUDE_EDIT_TOOLS.has(tool)) return null;
    const input = obj(field(p, "tool_input"));
    const file = input ? str(field(input, "file_path")) ?? str(field(input, "notebook_path")) : null;
    return file ? { kind: "edit", cwd, session, files: [file] } : null;
  }
  if (agent === "codex") {
    if (event !== "PostToolUse" || field(p, "tool_name") !== "apply_patch") return null;
    const patch = codexPatch(field(p, "tool_input"));
    const files = patch ? patchFiles(patch).filter((f) => f.length <= MAX_PATH_IN) : [];
    return files.length ? { kind: "edit", cwd, session, files } : null;
  }
  const file = str(field(p, "file_path")); // generic entry: { cwd, file_path } (docs/agents.md)
  return file ? { kind: "edit", cwd, session, files: [file] } : null;
}

/** The closest folder up with a .git (never home itself, never past it), safe; and the safe path relative to it. */
export function locate(file: string, cwd: string, probe: PathProbe, home: string): { project: string; rel: string } | null {
  if (!home.startsWith("/") || key(home) === "/") return null;
  const abs = posix.normalize(file.startsWith("/") ? file : posix.join(cwd, file));
  if (!abs.startsWith("/")) return null;
  let dir = posix.dirname(abs);
  for (let i = 0; i < MAX_LEVELS && dir !== "/"; i++, dir = posix.dirname(dir)) {
    if (key(dir) === key(home)) return null; // a dotfiles repository makes home a git root: home is never a project
    if (probe.hasGit(dir)) {
      const rel = abs.slice(dir.length + 1);
      return safeProject(dir) && safeRelPath(rel) ? { project: dir, rel } : null;
    }
  }
  return null;
}

export function beatsFor(agent: string, ev: Extract<HookEvent, { kind: "edit" }>, probe: PathProbe, home: string, now: number): Beat[] {
  const out: Beat[] = [];
  for (const f of ev.files.slice(0, MAX_HOOK_FILES)) {
    const where = locate(f, ev.cwd, probe, home);
    const language = where ? languageOfFile(where.rel) : null;
    if (where && language) out.push({ time: now, project: where.project, file: where.rel, language, branch: null, isWrite: true, editor: agent, acteur: "agent" });
  }
  return out;
}

/** End of an agent turn: the last file it touched in this session, again, so the time spent since then is credited. */
export function stopBeat(agent: string, recent: Recent | undefined, now: number): Beat | null {
  if (!recent || now <= recent.at || now - recent.at >= GAP_MS) return null;
  return { time: now, project: recent.project, file: recent.file, language: recent.language, branch: null, isWrite: false, editor: agent, acteur: "agent" };
}
