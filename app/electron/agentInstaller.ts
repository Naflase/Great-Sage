import { createHash, randomBytes } from "node:crypto";
import {
  closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { addOurHooks, hasOurHooks, lineDiff, removeOurHooks, type HookFileKind, type HookRefusal } from "../core/agentHooks.js";
import { actorOf, type Beat } from "../core/beats.js";

export interface AgentFiles { claude: string; codex: string; state: string }
export const defaultAgentFiles = (home: string, supportDir: string): AgentFiles =>
  ({ claude: join(home, ".claude", "settings.json"), codex: join(home, ".codex", "hooks.json"), state: join(supportDir, "agents.json") });
export const BACKUP_SUFFIX = ".grand-sage-backup";
/** Backups live in the app support folder (next to agents.json), never beside the dotfile, which may be versioned by git. */
export const backupPath = (files: AgentFiles, kind: HookFileKind): string => join(dirname(files.state), "agents-backups", `${kind}${BACKUP_SUFFIX}`);
/** Our own refusals plus the planner's (HookRefusal); every one has a ui.agents.refusal.<reason> message. */
export type PlanError = "lien" | "json" | "forme" | "taille" | "lecture" | "absent" | Exclude<HookRefusal, "json" | "forme" | "taille">;
export interface Plan { kind: HookFileKind; op: "connecter" | "deconnecter"; file: string; before: string | null; after: string | null; diff: string; restore: boolean }
/** hooks: our entries are in the file now; etat "a-reecrire": the file was written but agents.json could not be (the status stays truthful, it reads the file). */
export interface ApplyResult { hooks: boolean; etat: "ok" | "a-reecrire" }
/** Test seam: runs after the new text is written and synced, right before the last check and the rename. */
export interface ApplyHooks { beforeRename?: () => void }
/**
 * true / false: our entries are (not) in the file; "rafraichir": ours are there but not what Connect would write now
 * (another app path, an event missing): Connect refreshes them; null: the agent is not installed (folder missing);
 * error: the file cannot be connected.
 */
export type AgentStatus = boolean | null | "rafraichir" | { error: PlanError };
/** empreinte: hash of what we wrote; sauvegarde: hash of the backup this connection made (never set for a backup we did not create). */
interface Written { empreinte: string; absentAvant: boolean; sauvegarde?: string }
/** sauvegardeDe: hash of the file each existing backup was taken from; kept after a disconnect that did not restore it. */
interface State { version: 1; ecrit: Partial<Record<HookFileKind, Written>>; sauvegardeDe: Partial<Record<HookFileKind, string>> }

const MAX_FILE = 1_048_576;
const MAX_STATE = 16_384;
const sha = (s: string | null): string => (s === null ? "absent" : createHash("sha256").update(s).digest("hex"));
const uid = (): number | undefined => process.getuid?.();

type Read = { text: string | null; mode: number } | { error: PlanError };

/**
 * One open, never through a link (O_NOFOLLOW) nor blocking on a FIFO (O_NONBLOCK); every check on that descriptor:
 * a regular file of this user, at most `max` bytes, read with a bounded buffer. A link (dotfiles managers) is never
 * followed nor replaced ("lien"); a directory, FIFO or foreign file is "lecture". The user then pastes the entries by hand.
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
    const me = uid();
    if (!st.isFile() || (me !== undefined && st.uid !== me) || (privateOnly && (st.mode & 0o077) !== 0)) return { error: "lecture" };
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

/**
 * The agent's folder may be a link (stow and similar), but the folder it resolves to must be a directory of this user,
 * not writable by group or others (else anyone could swap the file under us): "lecture". Missing folder: "absent".
 */
function readTarget(file: string): Read {
  let d;
  try {
    d = statSync(dirname(file));
  } catch {
    return { error: "absent" };
  }
  if (!d.isDirectory()) return { error: "absent" };
  const me = uid();
  if ((me !== undefined && d.uid !== me) || (d.mode & 0o022) !== 0) return { error: "lecture" };
  return readFile(file, MAX_FILE);
}

function readState(file: string): State {
  const empty = (): State => ({ version: 1, ecrit: {}, sauvegardeDe: {} });
  if (!supportOk(file)) return empty();
  const r = readFile(file, MAX_STATE, true);
  if ("error" in r || r.text === null) return empty();
  try {
    const raw = JSON.parse(r.text) as Partial<State>;
    if (raw.version !== 1 || typeof raw.ecrit !== "object" || raw.ecrit === null || Array.isArray(raw.ecrit)) return empty();
    const ecrit: State["ecrit"] = {};
    const sauvegardeDe: State["sauvegardeDe"] = {};
    const de = (raw as { sauvegardeDe?: unknown }).sauvegardeDe as Record<string, unknown> | undefined;
    for (const kind of ["claude", "codex"] as const) {
      if (typeof de === "object" && de !== null && typeof de[kind] === "string") sauvegardeDe[kind] = de[kind] as string;
      const w = (raw.ecrit as Record<string, unknown>)[kind] as Partial<Written> | undefined;
      if (w && typeof w.empreinte === "string" && typeof w.absentAvant === "boolean") {
        ecrit[kind] = { empreinte: w.empreinte, absentAvant: w.absentAvant, ...(typeof w.sauvegarde === "string" ? { sauvegarde: w.sauvegarde } : {}) };
      }
    }
    return { version: 1, ecrit, sauvegardeDe };
  } catch {
    return empty();
  }
}

/** A temp file of our own: unique name (pid + random), created exclusively (never through a planted link), mode forced past the umask, synced. */
function writeTemp(file: string, text: string, mode: number): string {
  const tmp = `${file}.grand-sage-${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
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
  return tmp;
}

/**
 * Writes our temp file, then `check` (the last re-read of the target), then renames it over the target. Only our own
 * uniquely named temp file is ever removed or renamed. The window left between `check` and the rename (microseconds)
 * cannot be closed without a lock the agents do not take; it is accepted.
 */
function commit(file: string, text: string, mode: number, check: () => void = () => {}): void {
  const tmp = writeTemp(file, text, mode);
  try {
    check();
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** The support folder (dirname of agents.json) is checked like the agents' folders: this user's, not writable by group or others. */
function supportOk(state: string): boolean {
  try {
    const d = statSync(dirname(state));
    const me = uid();
    return d.isDirectory() && (me === undefined || d.uid === me) && (d.mode & 0o022) === 0;
  } catch {
    return false;
  }
}

/** The backup folder must be a private directory of this user (a link is refused): settings files may hold secrets. `create`: false only checks. */
function backupDirOk(dir: string, create = true): boolean {
  try {
    if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
    else if (!existsSync(dir)) return true; // made 0700 when the backup is
    const st = lstatSync(dir);
    const me = uid();
    return st.isDirectory() && (me === undefined || st.uid === me) && (st.mode & 0o077) === 0;
  } catch {
    return false;
  }
}

/**
 * Whether connecting `plan` makes a backup, and of what: never when refreshing our own untouched write, for a new file,
 * with a support folder others can write to, or from a text that already holds our entries (not the user's original);
 * an existing backup only when it is one we recorded (sauvegardeDe), intact, taken from another content.
 */
function backupFor(plan: Plan, files: AgentFiles, state: State, create: boolean): { path: string; recorded?: string; replace: boolean } | null {
  const prev = state.ecrit[plan.kind];
  if (plan.op !== "connecter" || plan.before === null || (prev && prev.empreinte === sha(plan.before))) return null;
  if (!supportOk(files.state) || hasOurHooks(plan.before)) return null;
  const path = backupPath(files, plan.kind);
  if (!backupDirOk(dirname(path), create)) return null;
  const old = readFile(path, MAX_FILE, true);
  if ("error" in old) return null;
  const recorded = state.sauvegardeDe[plan.kind];
  const replace = old.text !== null;
  if (replace && (recorded === undefined || sha(old.text) !== recorded || recorded === sha(plan.before))) return null;
  return { path, recorded, replace };
}

/** For the confirmation text: « a copy is kept » is said only when this connection really makes one. */
export const backupWillBeMade = (plan: Plan, files: AgentFiles): boolean => backupFor(plan, files, readState(files.state), false) !== null;

/**
 * A backup prepared before the write: our text in a private temp file of the backups folder, put in place only at the
 * commit step (placeBackup, after the last check), so an aborted write never touches an older backup.
 * replace: an existing backup this app recorded (sauvegardeDe) and still intact is to be replaced; aside: a hard link to
 * it, kept until the write succeeded so a failure can put it back.
 */
interface PendingBackup { path: string; tmp: string; text: string; recorded?: string; replace: boolean; aside?: string; placed: boolean }

/** Writes our text to a private temp file next to the backup; null when no backup is to be made (backupFor). */
function prepareBackup(plan: Plan, files: AgentFiles, state: State): PendingBackup | null {
  const b = backupFor(plan, files, state, true);
  if (!b || plan.before === null) return null;
  try { return { ...b, tmp: writeTemp(b.path, plan.before, 0o600), text: plan.before, placed: false }; } catch { return null; }
}

/** Puts the prepared backup in place: a new one by hard link (atomic, never overwrites), a replaced one by rename once the old one is set aside. */
function placeBackup(b: PendingBackup): void {
  try {
    if (!b.replace) { linkSync(b.tmp, b.path); b.placed = true; return; }
    const old = readFile(b.path, MAX_FILE, true); // the old one again, right before: still the one we recorded
    if ("error" in old || old.text === null || sha(old.text) !== b.recorded) return;
    const aside = `${b.path}.grand-sage-${process.pid}-${randomBytes(6).toString("hex")}.old`;
    linkSync(b.path, aside);
    b.aside = aside;
    renameSync(b.tmp, b.path);
    b.placed = true;
  } catch { /* not placed: no backup made, nothing of the older one changed */ }
}

/** The write failed after the backup was placed: removes only what this call made, and puts the older backup back. */
function undoBackup(b: PendingBackup): void {
  if (!b.placed) return;
  try {
    if (b.replace && b.aside) { renameSync(b.aside, b.path); b.aside = undefined; return; }
    const now = readFile(b.path, MAX_FILE, true);
    if (!("error" in now) && sha(now.text) === sha(b.text)) rmSync(b.path, { force: true });
  } catch { /* best effort: the older backup is still under its aside name */ }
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
    else if (mine.sauvegarde !== undefined) {
      // Restored only when it is the backup this connection made and holds none of our entries. A missing backup is
      // never « the file did not exist » (that would delete the user's settings); a stale one would overwrite their edits.
      const backup = supportOk(files.state) ? readFile(backupPath(files, kind), MAX_FILE, true) : { error: "lecture" as const };
      if (!("error" in backup) && backup.text !== null && mine.sauvegarde === sha(backup.text) && !hasOurHooks(backup.text)) original = backup.text;
    }
    const diff = original === undefined ? null : safeDiff(t.text, original ?? "");
    if (original !== undefined && diff !== null) return { kind, op: "deconnecter", file: files[kind], before: t.text, after: original, diff, restore: true };
  }
  const r = removeOurHooks(t.text);
  if (!r.ok) return { error: r.reason };
  if (!r.changed) return null;
  return { kind, op: "deconnecter", file: files[kind], before: t.text, after: r.text, diff: lineDiff(t.text, r.text), restore: false };
}

/**
 * Writes the plan. Throws Error("change") if the file moved since the plan, checked on entry and again as late as possible,
 * right before the rename (nothing is overwritten then). Other I/O failures (EACCES, ENOSPC) throw as is: the UI shows
 * ui.agents.erreur. The backup is prepared before the write and put in place only after the last check (an aborted write
 * leaves an older backup untouched); it is removed only once it has been restored.
 */
export function applyPlan(plan: Plan, files: AgentFiles, test: ApplyHooks = {}): ApplyResult {
  // The plan must be for the file this kind really maps to: a forged or stale plan writes nothing.
  if (plan.file !== files[plan.kind]) throw new Error("change");
  const unchanged = (): boolean => {
    const n = readTarget(plan.file);
    return !("error" in n) && sha(n.text) === sha(plan.before);
  };
  const lastCheck = (): void => {
    test.beforeRename?.();
    if (!unchanged()) throw new Error("change");
  };
  const now = readTarget(plan.file);
  if ("error" in now || sha(now.text) !== sha(plan.before)) throw new Error("change");
  const state = readState(files.state);
  const support = supportOk(files.state);
  const backup = backupPath(files, plan.kind);
  if (plan.op === "connecter") {
    if (plan.after === null) throw new Error("change");
    const prev = state.ecrit[plan.kind];
    const after = sha(plan.after);
    const refresh = prev !== undefined && prev.empreinte === sha(plan.before); // refreshing our untouched write: same original
    const pending = prepareBackup(plan, files, state); // the rules: backupFor
    try {
      commit(plan.file, plan.after, now.text === null ? 0o600 : now.mode, () => { lastCheck(); if (pending) placeBackup(pending); });
    } catch (e) {
      if (pending) undoBackup(pending); // withdraw only what this call made; an older backup goes back in place
      throw e;
    } finally {
      if (pending) { rmSync(pending.tmp, { force: true }); if (pending.aside) rmSync(pending.aside, { force: true }); }
    }
    const made = pending?.placed === true;
    if (made) state.sauvegardeDe[plan.kind] = sha(plan.before);
    const entry: Written = refresh ? { ...prev, empreinte: after }
      : plan.before === null ? { empreinte: after, absentAvant: true }
      : { empreinte: after, absentAvant: false, ...(made ? { sauvegarde: sha(plan.before) } : {}) };
    state.ecrit[plan.kind] = entry;
  } else {
    if (plan.after === null) {
      lastCheck();
      rmSync(plan.file, { force: true });
    } else {
      commit(plan.file, plan.after, now.mode, lastCheck);
      if (plan.restore) { rmSync(backup, { force: true }); delete state.sauvegardeDe[plan.kind]; }
    }
    delete state.ecrit[plan.kind];
  }
  const hooks = hasOurHooks(plan.after);
  if (!support) return { hooks, etat: "a-reecrire" }; // a support folder others can write to: nothing of ours is kept there
  try {
    commit(files.state, JSON.stringify(state) + "\n", 0o600);
    return { hooks, etat: "ok" };
  } catch {
    return { hooks, etat: "a-reecrire" };
  }
}

/**
 * Read from the files themselves, never from agents.json, so a lost state cannot misreport a connection. `commands`:
 * the line Connect would write now per kind; ours present but different (another app path) is "rafraichir".
 */
export function agentStatus(files: AgentFiles, commands: Partial<Record<HookFileKind, string>> = {}): Record<HookFileKind, AgentStatus> {
  const one = (kind: HookFileKind): AgentStatus => {
    const t = readTarget(files[kind]);
    if ("error" in t) return t.error === "absent" ? null : { error: t.error };
    if (!hasOurHooks(t.text)) return false;
    const command = commands[kind];
    if (command === undefined) return true;
    const r = addOurHooks(kind, t.text, command);
    return r.ok && r.changed ? "rafraichir" : true;
  };
  return { claude: one("claude"), codex: one("codex") };
}

const KIND_OF_EDITOR: Readonly<Record<string, HookFileKind>> = { "claude-code": "claude", codex: "codex" };

/**
 * Disconnect revokes ingestion: an agent beat from Claude Code or Codex is dropped when that agent's hooks are not in its
 * real configuration (status false or null), read at most every `ttlMs`. A configuration the app cannot read (a link,
 * a shared folder: wired by hand) is not a disconnection. Other agents (wired by hand, docs/agents.md) and human beats pass.
 */
export function makeIngestGate(files: AgentFiles, now: () => number = Date.now, ttlMs = 3_000): (beats: Beat[]) => Beat[] {
  let cache: { at: number; status: Record<HookFileKind, AgentStatus> } | null = null;
  const status = (): Record<HookFileKind, AgentStatus> => {
    const t = now();
    if (!cache || t - cache.at >= ttlMs || t < cache.at) {
      let s: Record<HookFileKind, AgentStatus>;
      try { s = agentStatus(files); } catch { s = { claude: false, codex: false }; }
      cache = { at: t, status: s };
    }
    return cache.status;
  };
  return (beats) => beats.filter((b) => {
    if (actorOf(b) !== "agent" || !Object.hasOwn(KIND_OF_EDITOR, b.editor)) return true;
    const s = status()[KIND_OF_EDITOR[b.editor]];
    return s !== false && s !== null;
  });
}
