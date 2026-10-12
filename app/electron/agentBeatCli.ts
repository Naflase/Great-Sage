import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { agentName, beatsFor, readHook, stopBeat, type PathProbe, type Recent } from "../core/agentBeat.js";
import { GAP_MS, LANGUAGE_ID, safeProject, safeRelPath } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { TOKEN_FILE } from "../core/beatTransport.js";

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
}

/** The session id is never stored as it is. */
export const recentKey = (agent: string, session: string): string => createHash("sha256").update(`${agent}\n${session}`).digest("hex").slice(0, 32);

const MAX_LEVELS = 40;

/**
 * The file's closest existing ancestor with its links resolved, then the rest of the path as written (a file just created,
 * or not yet). locate() is lexical: without this, an alias of the home folder or of ~/.ssh would pass its guards.
 */
function resolvedFile(file: string, cwd: string, real: (p: string) => string | null): string | null {
  const n = posix.normalize(file.startsWith("/") ? file : `${cwd}/${file}`);
  if (!n.startsWith("/")) return null;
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
    const now = d.now();
    let beats: Beat[];
    if (ev.kind === "stop") {
      const beat = ev.session ? stopBeat(agent, d.recents.get(recentKey(agent, ev.session)), now) : null;
      beats = beat ? [beat] : [];
    } else {
      const real = d.probe.real?.bind(d.probe);
      // Guards (home folder, protected folders, .git by lstat) all run on the resolved paths; the project is named by its real folder.
      beats = real
        ? beatsFor(agent, { ...ev, files: ev.files.flatMap((f) => resolvedFile(f, ev.cwd, real) ?? []) }, d.probe, real(d.home) ?? d.home, now)
        : beatsFor(agent, ev, d.probe, d.home, now);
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

// Synchronous file system calls (a stuck network mount) are not cut by the entry's exit timer:
// bounded by the 5 s hook timeout configured by the installer.
export const gitProbe: CliProbe = {
  real: (p) => { try { return realpathSync(p); } catch { return null; } },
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
