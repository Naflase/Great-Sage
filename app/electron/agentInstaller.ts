import { createHash } from "node:crypto";
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, openSync, readSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { addOurHooks, hasOurHooks, lineDiff, removeOurHooks, type HookFileKind, type HookRefusal } from "../core/agentHooks.js";

export interface AgentFiles { claude: string; codex: string; state: string }
export const defaultAgentFiles = (home: string, supportDir: string): AgentFiles =>
  ({ claude: join(home, ".claude", "settings.json"), codex: join(home, ".codex", "hooks.json"), state: join(supportDir, "agents.json") });
export const BACKUP_SUFFIX = ".grand-sage-backup";
/** Our own refusals plus the planner's (HookRefusal); every one has a ui.agents.refusal.<reason> message. */
export type PlanError = "lien" | "json" | "forme" | "taille" | "lecture" | "absent" | Exclude<HookRefusal, "json" | "forme" | "taille">;
export interface Plan { kind: HookFileKind; op: "connecter" | "deconnecter"; file: string; before: string | null; after: string | null; diff: string; restore: boolean }
/** empreinte: hash of what we wrote; sauvegarde: hash of the backup we made (absent when the file did not exist before). */
interface Written { empreinte: string; absentAvant: boolean; sauvegarde?: string }
interface State { version: 1; ecrit: Partial<Record<HookFileKind, Written>> }

const MAX_FILE = 1_048_576;
const MAX_STATE = 16_384;
const sha = (s: string | null): string => (s === null ? "absent" : createHash("sha256").update(s).digest("hex"));

type Read = { text: string | null; mode: number } | { error: PlanError };

/**
 * One open, never through a link (O_NOFOLLOW) nor blocking on a FIFO (O_NONBLOCK); every check on that descriptor:
 * a regular file of this user, at most `max` bytes, read with a bounded buffer. A link (dotfiles managers) is never
 * followed nor replaced: the user gets the entries to paste by hand instead.
 */
function readFile(file: string, max: number, privateOnly = false): Read {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    return code === "ENOENT" ? { text: null, mode: 0o600 } : code === "ELOOP" ? { error: "lien" } : { error: "lecture" };
  }
  try {
    const st = fstatSync(fd);
    const uid = process.getuid?.();
    if (!st.isFile()) return { error: "lien" };
    if ((uid !== undefined && st.uid !== uid) || (privateOnly && (st.mode & 0o077) !== 0)) return { error: "lecture" };
    if (st.size > max) return { error: "taille" };
    const buf = Buffer.alloc(max + 1);
    let size = 0;
    for (let n = 1; n > 0 && size < buf.length; size += n) n = readSync(fd, buf, size, buf.length - size, null);
    if (size > max) return { error: "taille" };
    return { text: buf.subarray(0, size).toString("utf8"), mode: st.mode & 0o777 };
  } catch {
    return { error: "lecture" };
  } finally {
    closeSync(fd);
  }
}

/** The agent's folder must exist (else the agent is not installed); the file itself may be missing. */
function readTarget(file: string): Read {
  try {
    if (!statSync(dirname(file)).isDirectory()) return { error: "absent" };
  } catch {
    return { error: "absent" };
  }
  return readFile(file, MAX_FILE);
}

function readState(file: string): State {
  const empty = (): State => ({ version: 1, ecrit: {} });
  const r = readFile(file, MAX_STATE, true);
  if ("error" in r || r.text === null) return empty();
  try {
    const raw = JSON.parse(r.text) as Partial<State>;
    if (raw.version !== 1 || typeof raw.ecrit !== "object" || raw.ecrit === null || Array.isArray(raw.ecrit)) return empty();
    const ecrit: State["ecrit"] = {};
    for (const kind of ["claude", "codex"] as const) {
      const w = (raw.ecrit as Record<string, unknown>)[kind] as Partial<Written> | undefined;
      if (w && typeof w.empreinte === "string" && typeof w.absentAvant === "boolean") {
        ecrit[kind] = { empreinte: w.empreinte, absentAvant: w.absentAvant, ...(typeof w.sauvegarde === "string" ? { sauvegarde: w.sauvegarde } : {}) };
      }
    }
    return { version: 1, ecrit };
  } catch {
    return empty();
  }
}

/** tmp created exclusively (never through a planted link), mode forced past the umask, synced, then renamed over the target. */
function atomicWrite(file: string, text: string, mode: number): void {
  const tmp = `${file}.grand-sage-tmp`;
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, mode);
  try {
    fchmodSync(fd, mode);
    const buf = Buffer.from(text, "utf8");
    for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off, buf.length - off);
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw e;
  }
  closeSync(fd);
  try {
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Exact diff or nothing: a pair the planner did not check (a restore) falls back to the caller's other path. */
function safeDiff(before: string, after: string): string | null {
  try { return lineDiff(before, after); } catch { return null; }
}

export function planConnect(kind: HookFileKind, files: AgentFiles, command: string): Plan | null | { error: PlanError } {
  const t = readTarget(files[kind]);
  if ("error" in t) return t;
  const r = addOurHooks(kind, t.text, command);
  if (!r.ok) return { error: r.reason };
  if (!r.changed) return null;
  // addOurHooks already checked that this exact pair diffs (else reason "diff"), so lineDiff cannot throw here.
  return { kind, op: "connecter", file: files[kind], before: t.text, after: r.text, diff: lineDiff(t.text ?? "", r.text), restore: false };
}

export function planDisconnect(kind: HookFileKind, files: AgentFiles): Plan | null | { error: PlanError } {
  const t = readTarget(files[kind]);
  if ("error" in t) return t;
  if (t.text === null || !hasOurHooks(t.text)) return null;
  const mine = readState(files.state).ecrit[kind];
  if (mine && mine.empreinte === sha(t.text)) { // untouched since we wrote it: back to exactly what it was
    let original: string | null | undefined;
    if (mine.absentAvant) original = null;
    else {
      // A missing, linked or edited backup is never restored: a missing one is not « the file did not exist »
      // (that would delete the user's settings) and a stale one would overwrite their edits.
      const backup = readFile(files[kind] + BACKUP_SUFFIX, MAX_FILE);
      if (!("error" in backup) && backup.text !== null && mine.sauvegarde === sha(backup.text)) original = backup.text;
    }
    const diff = original === undefined ? null : safeDiff(t.text, original ?? "");
    if (original !== undefined && diff !== null) return { kind, op: "deconnecter", file: files[kind], before: t.text, after: original, diff, restore: true };
  }
  const r = removeOurHooks(t.text);
  if (!r.ok) return { error: r.reason };
  if (!r.changed) return null;
  return { kind, op: "deconnecter", file: files[kind], before: t.text, after: r.text, diff: lineDiff(t.text, r.text), restore: false };
}

/** Re-reads the file and throws Error("change") if it moved since the plan; writes the backup only before our first write. */
export function applyPlan(plan: Plan, files: AgentFiles): void {
  const now = readTarget(plan.file);
  if ("error" in now || sha(now.text) !== sha(plan.before)) throw new Error("change");
  const state = readState(files.state);
  const backup = plan.file + BACKUP_SUFFIX;
  if (plan.op === "connecter") {
    if (plan.after === null) throw new Error("change");
    const prev = state.ecrit[plan.kind];
    // Refreshing our own untouched write (new app path): keep the first backup, it holds the user's original.
    const refresh = prev !== undefined && prev.empreinte === sha(plan.before);
    if (!refresh) {
      if (plan.before !== null) atomicWrite(backup, plan.before, 0o600);
      else rmSync(backup, { force: true });
    }
    atomicWrite(plan.file, plan.after, now.text === null ? 0o600 : now.mode);
    state.ecrit[plan.kind] = refresh
      ? { ...prev, empreinte: sha(plan.after) }
      : { empreinte: sha(plan.after), absentAvant: plan.before === null, ...(plan.before !== null ? { sauvegarde: sha(plan.before) } : {}) };
  } else {
    if (plan.after === null) rmSync(plan.file, { force: true });
    else atomicWrite(plan.file, plan.after, now.mode);
    rmSync(backup, { force: true });
    delete state.ecrit[plan.kind];
  }
  atomicWrite(files.state, JSON.stringify(state) + "\n", 0o600);
}

/** true / false per agent, null when the agent is not installed (its folder is missing). */
export function agentStatus(files: AgentFiles): Record<HookFileKind, boolean | null> {
  const one = (kind: HookFileKind): boolean | null => {
    const t = readTarget(files[kind]);
    if ("error" in t) return t.error === "absent" ? null : false;
    return hasOurHooks(t.text);
  };
  return { claude: one("claude"), codex: one("codex") };
}
