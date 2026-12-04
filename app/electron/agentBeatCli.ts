import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, posix } from "node:path";
import { agentName, beatsFor, locate, readHook, stopBeat, type PathProbe, type Recent } from "../core/agentBeat.js";
import { hasOurHooks } from "../core/agentHooks.js";
import { GAP_MS, LANGUAGE_ID, safeProject, safeRelPath } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { TOKEN_FILE } from "../core/beatTransport.js";
import { defaultPickedFile, resolveRoot } from "../core/sageRoot.js";
import { GIT_TIMEOUT_MS, checkIgnoreArgs, gitEnv, probeArgs } from "./gitCheck.js";

export const RECENTS_FILE = join(dirname(TOKEN_FILE), "agents-recents.json");
export const MAX_STDIN = 1_048_576;
export const DEADLINE_MS = 2_000;
const MAX_RECENTS = 20;
const MAX_RECENTS_BYTES = 16_384;
/** A recent dated further ahead than this (a clock set back) is dropped, never kept forever. */
const MAX_FUTURE_MS = 60_000;

export interface RecentStore { get(key: string): Recent | undefined; set(key: string, r: Recent): void }
/** `real`: the path with every link resolved (realpath), null when it does not exist. Absent: paths are taken as written (tests). */
export interface CliProbe extends PathProbe { real?(path: string): string | null }
export interface CliDeps {
  readStdin(max: number, ms: number): Promise<string | null>;
  readToken(): Promise<{ port: number; jeton: string } | null>;
  post(url: string, token: string, body: string): Promise<number>;
  probe: CliProbe; home: string; now(): number; recents: RecentStore;
  /** true: the project's git rules ignore the file, or the check failed (fail-closed); at most `timeoutMs`. Real one: makeGitIgnored(). */
  ignored(project: string, rel: string, timeoutMs: number): boolean;
  /** Absolute time (same clock as now()) the process must be gone by: its start + DEADLINE_MS. */
  deadlineAt: number;
  /** The agent's hooks are still in its real configuration (agentConnected): after a Disconnect, a running session sends nothing. */
  connected(agent: string): boolean;
  /** « Pause des agents » (app.agents.pause in the app's settings.json): nothing sent, nothing recorded. */
  paused(): boolean;
}

/** The session id is never stored as it is. */
export const recentKey = (agent: string, session: string): string => createHash("sha256").update(`${agent}\n${session}`).digest("hex").slice(0, 32);

const MAX_LEVELS = 40;
/** Under this much time left before the deadline, no git check is started: the files left are dropped (fail-closed). */
const GIT_FLOOR_MS = 100;
const MAX_CONFIG = 1_048_576;
const MAX_SETTINGS = 262_144;

/**
 * The file's closest existing ancestor with its links resolved, then the rest of the path as written (a file just created,
 * or not yet). locate() is lexical: without this, an alias of the home folder or of ~/.ssh would pass its guards.
 */
function resolvedAncestors(n: string, real: (p: string) => string | null): string | null {
  const tail = [posix.basename(n)];
  let dir = posix.dirname(n);
  for (let i = 0; i < MAX_LEVELS; i++) {
    const r = real(dir);
    if (r !== null) return r.startsWith("/") ? posix.join(r, ...tail) : null;
    if (dir === "/") return null;
    tail.unshift(posix.basename(dir));
    dir = posix.dirname(dir);
  }
  return null;
}

/**
 * The path every guard runs on. A file that exists is resolved whole (its own link too: proj/src/alias.ts -> ~/.ssh/id_rsa)
 * and must stay in the project its written path belongs to; a file not created yet keeps the ancestor resolution.
 */
function resolvedFile(file: string, cwd: string, real: (p: string) => string | null, probe: PathProbe, home: string): string | null {
  const n = posix.normalize(file.startsWith("/") ? file : `${cwd}/${file}`);
  if (!n.startsWith("/")) return null;
  const path = resolvedAncestors(n, real);
  if (path === null) return null;
  const leaf = real(path);
  if (leaf === null) return path; // not created yet: nothing to follow
  if (!leaf.startsWith("/")) return null;
  const as = locate(path, "/", probe, home); // the project the written path is in
  const to = locate(leaf, "/", probe, home); // the project (and protection) of the real target
  return as && to && as.project === to.project ? leaf : null;
}

/** One hook call: at most one POST /battement; nothing on stdout or stderr; never rejects (a hook must never fail its agent). */
export async function runAgentBeat(argv: string[], d: CliDeps): Promise<void> {
  try {
    const i = argv.indexOf("--agent");
    const agent = i >= 0 ? agentName(argv[i + 1]) : null;
    if (!agent) return;
    const text = await d.readStdin(MAX_STDIN, DEADLINE_MS);
    if (text === null) return;
    let payload: unknown;
    try { payload = JSON.parse(text); } catch { return; }
    const ev = readHook(agent, payload);
    if (!ev) return;
    // Disconnected (its hooks are gone from its configuration, a session started before still runs them) or paused: nothing.
    if (!d.connected(agent) || d.paused()) return;
    const now = d.now();
    let beats: Beat[];
    if (ev.kind === "stop") {
      const beat = ev.session ? stopBeat(agent, d.recents.get(recentKey(agent, ev.session)), now) : null;
      beats = beat ? [beat] : [];
    } else {
      const real = d.probe.real?.bind(d.probe);
      // Guards (home folder, protected folders, .git by lstat) all run on the resolved paths; the project is named by its real folder.
      const home = real ? real(d.home) ?? d.home : d.home;
      beats = real
        ? beatsFor(agent, { ...ev, files: ev.files.flatMap((f) => resolvedFile(f, ev.cwd, real, d.probe, home) ?? []) }, d.probe, home, now)
        : beatsFor(agent, ev, d.probe, home, now);
      // Last, and only for what passed every filter: the project's git rules (a process each, within what is left of the 2 s).
      const kept: Beat[] = [];
      for (const b of beats) {
        const left = d.deadlineAt - d.now();
        if (left < GIT_FLOOR_MS) break;
        if (!d.ignored(b.project, b.file, Math.min(GIT_TIMEOUT_MS, left))) kept.push(b);
      }
      beats = kept;
    }
    if (!beats.length) return;
    const t = await d.readToken();
    if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65_535) return; // port 0: the Sage is off, the token goes nowhere
    // Only once the Sage is known to be on: with the Sage off, no project path or file name is kept on disk.
    const last = beats.at(-1);
    if (ev.kind !== "stop" && last && ev.session) d.recents.set(recentKey(agent, ev.session), { project: last.project, file: last.file, language: last.language, at: now });
    await d.post(`http://127.0.0.1:${t.port}/battement`, t.jeton, JSON.stringify({ battements: beats }));
  } catch {
    // silent by design
  }
}

/** At most `max` bytes within `ms`, else null (slow or oversized input). `stream` is injectable for the tests. */
export function readStdin(max: number, ms: number, stream: NodeJS.ReadableStream = process.stdin): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (v: string | null): void => { if (done) return; done = true; clearTimeout(timer); stream.pause(); resolve(v); };
    const timer = setTimeout(() => finish(null), ms);
    stream.on("data", (c: Buffer) => { size += c.length; if (size > max) finish(null); else chunks.push(c); });
    stream.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", () => finish(null));
  });
}

type Spawn = (cmd: string, args: string[], o: { cwd: string; timeout: number; stdio: "ignore"; shell: false; env: NodeJS.ProcessEnv }) =>
  { status: number | null; error?: Error };

/**
 * `git check-ignore -q -- rel` in the project (gitCheck.ts: no shell, no inherited GIT_*, no fsmonitor or hooks), within
 * `timeoutMs`: exit 0 ignored (true), 1 not ignored (false); any other status, a signal, a timeout or an error (no
 * repository) is true: a file not cleared is never sent. git itself is probed once per process (`git --version`):
 * without it (a Mac without the Command Line Tools, whose shim exits non-zero) every file is dropped and no more git runs.
 */
export function makeGitIgnored(run: Spawn = spawnSync as unknown as Spawn): (project: string, rel: string, timeoutMs: number) => boolean {
  let available: boolean | undefined;
  const call = (args: string[], cwd: string, timeout: number): number | null => {
    try {
      const r = run("git", args, { cwd, timeout, stdio: "ignore", shell: false, env: gitEnv() });
      return r.error !== undefined ? null : r.status;
    } catch {
      return null;
    }
  };
  return (project, rel, timeoutMs) => {
    available ??= call([...probeArgs], project, timeoutMs) === 0;
    return !available || call(checkIgnoreArgs(rel), project, timeoutMs) !== 1;
  };
}

/** A bounded read (a regular file, at most `max` bytes, never blocking on a FIFO), else null. Links are followed: read only. */
function readBounded(file: string, max: number): string | null {
  let fd: number;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK); } catch { return null; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(max + 1);
    let size = 0;
    for (let n = 1; n > 0 && size < buf.length; size += n) n = readSync(fd, buf, size, buf.length - size, null);
    return size > max ? null : buf.subarray(0, size).toString("utf8");
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Where each agent the app connects keeps its hooks (agentInstaller.defaultAgentFiles); other agents are wired by hand. */
const AGENT_CONFIG: Readonly<Record<string, readonly string[]>> = { "claude-code": [".claude", "settings.json"], codex: [".codex", "hooks.json"] };

/** Claude Code and Codex: our hooks are still in their real configuration (1 MiB at most). Any other agent: true (the app decides). */
export function agentConnected(home: string, agent: string): boolean {
  const parts = Object.hasOwn(AGENT_CONFIG, agent) ? AGENT_CONFIG[agent] : null;
  if (!parts) return true;
  const text = readBounded(join(home, ...parts), MAX_CONFIG);
  return text !== null && hasOurHooks(text);
}

/**
 * The app's settings.json, found from the command's own folder exactly like the app finds it
 * (SAGE_ROOT, sage-root.json, the folder picked at first launch, repository).
 */
export const appSettingsFile = (scriptDir: string, env: Record<string, string | undefined> = process.env,
  pickedFile: string = defaultPickedFile(homedir())): string =>
  join(resolveRoot(scriptDir, env, undefined, pickedFile), "settings.json");

/** app.agents.pause === true; a missing, oversized or invalid file is not a pause (the app still drops agent beats on arrival). */
export function readPause(file: string): boolean {
  const text = readBounded(file, MAX_SETTINGS);
  if (text === null) return false;
  try {
    const app = (JSON.parse(text) as { app?: { agents?: { pause?: unknown } } } | null)?.app;
    return app?.agents?.pause === true;
  } catch {
    return false;
  }
}

// Synchronous file system calls (a stuck network mount) are not cut by the entry's exit timer:
// bounded by the 5 s hook timeout configured by the installer.
export const gitProbe: CliProbe = {
  // the native realpath: the disk's own casing, the same project string as the file watcher (one identity)
  real: (p) => { try { return realpathSync.native(p); } catch { return null; } },
  hasGit: (dir) => { try { const st = lstatSync(join(dir, ".git")); return st.isDirectory() || st.isFile(); } catch { return false; } },
};

const validRecent = (r: unknown): r is Recent => {
  const o = r as Partial<Recent> | null;
  return !!o && typeof o.project === "string" && safeProject(o.project) && typeof o.file === "string" && safeRelPath(o.file)
    && typeof o.language === "string" && LANGUAGE_ID.test(o.language) && typeof o.at === "number" && Number.isFinite(o.at);
};

/**
 * One open, never through a link (O_NOFOLLOW), never blocking on a FIFO (O_NONBLOCK); every check on that descriptor (fstat),
 * then a bounded read of it: a private regular file of this user, at most MAX_RECENTS_BYTES, else null.
 */
function readPrivate(file: string): string | null {
  let fd: number;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return null; }
  try {
    const st = fstatSync(fd);
    const uid = process.getuid?.();
    if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0 || st.size > MAX_RECENTS_BYTES) return null;
    const buf = Buffer.alloc(MAX_RECENTS_BYTES + 1);
    let size = 0;
    for (let n = 1; n > 0 && size < buf.length; size += n) n = readSync(fd, buf, size, buf.length - size, null);
    return size > MAX_RECENTS_BYTES ? null : buf.subarray(0, size).toString("utf8");
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** agents-recents.json: last file per (agent, hashed session), mode 0600, read only from a private regular file, never created with its folder. */
export function fileRecents(file: string, now: () => number = Date.now): RecentStore {
  const read = (): Record<string, Recent> => {
    try {
      const text = readPrivate(file);
      if (text === null) return {};
      const raw = JSON.parse(text) as { version?: unknown; recents?: unknown };
      if (raw.version !== 1 || typeof raw.recents !== "object" || raw.recents === null) return {};
      const limit = now() + MAX_FUTURE_MS;
      return Object.fromEntries(Object.entries(raw.recents).filter((e): e is [string, Recent] => /^[0-9a-f]{32}$/.test(e[0]) && validRecent(e[1]) && e[1].at <= limit));
    } catch { return {}; }
  };
  return {
    get: (key) => { const all = read(); return Object.hasOwn(all, key) ? all[key] : undefined; },
    set: (key, r) => {
      const t = now();
      const kept = Object.entries({ ...read(), [key]: r }).filter(([, v]) => t - v.at < GAP_MS && v.at <= t + MAX_FUTURE_MS).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_RECENTS);
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        rmSync(tmp, { force: true });
        writeFileSync(tmp, JSON.stringify({ version: 1, recents: Object.fromEntries(kept) }) + "\n", { mode: 0o600, flag: "wx" });
        renameSync(tmp, file);
      } catch {
        rmSync(tmp, { force: true });
      }
    },
  };
}
