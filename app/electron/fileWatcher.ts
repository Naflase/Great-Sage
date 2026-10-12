import { execFile } from "node:child_process";
import { realpathSync, watch } from "node:fs";
import { homedir } from "node:os";
import { sep } from "node:path";
import { safeProject } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { FallbackGate, fallbackBeat, fallbackPath, type HookRecency } from "../core/fallbackBeats.js";
import { rootAllowed } from "../core/protectedRoots.js";
import { GIT_TIMEOUT_MS, checkIgnoreArgs, gitEnv, probeArgs } from "./gitCheck.js";

/** `onError` is called once if the OS watcher dies on its own (folder removed, too many handles). */
export type Watch = (dir: string, on: (rel: string) => void, onError?: () => void) => { close(): void };

/** fs.watch recursive (FSEvents on macOS): names only, never a file read. */
export const fsWatch: Watch = (dir, on, onError) => {
  const w = watch(dir, { recursive: true, persistent: false }, (_event, name) => { if (typeof name === "string") on(name.split("\\").join("/")); });
  w.on("error", () => { w.close(); onError?.(); });
  return w;
};

export interface WatcherDeps {
  watch: Watch; now(): number; sink(beats: Beat[]): void; recency: HookRecency; paused(): boolean;
  /** Canonical path with the real disk casing and no symlink (default: fs.realpathSync.native). A throw drops the path. */
  real?(path: string): string;
  /** The home folder (default: os.homedir()), canonicalised with `real`. */
  home?: string;
  /** true: the project's git rules ignore this file, or the check failed (fail-closed). Default: gitIgnoredAsync. */
  ignored?(root: string, rel: string): boolean | Promise<boolean>;
}

/** The app's real resolver: symlinks followed by the kernel, true casing of the disk. */
export const realPath = (p: string): string => realpathSync.native(p);

export const MAX_EVENTS_PER_SECOND = 200;
export const RESTART_AFTER_ERROR_MS = 30_000;
/** git check-ignore processes running at once; an event over the bound is dropped (fail-closed), never queued. */
export const MAX_GIT_CHECKS = 4;
/** A failed git probe (no Command Line Tools) is tried again at most this often: no prompt storm, and installing git is picked up. */
const PROBE_RETRY_MS = 10 * 60_000;

type ExecFile = (cmd: string, args: string[], o: { cwd: string; timeout: number; shell: false; windowsHide: true; env: NodeJS.ProcessEnv },
  cb: (err: { code?: unknown } | null) => void) => unknown;

/**
 * `git check-ignore -q -- rel` in the project (gitCheck.ts: no shell, no inherited GIT_*, no fsmonitor or hooks): exit 0
 * ignored (true), 1 not ignored (false); any other status, error or timeout (no repository) is true: a file the Sage
 * cannot clear is never credited. git is probed first (`git --version`, shared by concurrent calls); while it is missing
 * every file is dropped and git is not run again before PROBE_RETRY_MS.
 */
export function makeGitIgnoredAsync(exec: ExecFile = execFile as unknown as ExecFile, now: () => number = Date.now): (root: string, rel: string) => Promise<boolean> {
  const code = (args: string[], cwd: string): Promise<unknown> => new Promise((resolve) => {
    try {
      exec("git", args, { cwd, timeout: GIT_TIMEOUT_MS, shell: false, windowsHide: true, env: gitEnv() }, (err) => resolve(err ? err.code ?? "erreur" : 0));
    } catch {
      resolve("erreur");
    }
  });
  let probe: { at: number; ok: Promise<boolean> } | null = null;
  return async (root, rel) => {
    const t = now();
    if (!probe || (t - probe.at >= PROBE_RETRY_MS && !(await probe.ok))) probe = { at: t, ok: code([...probeArgs], root).then((c) => c === 0) };
    if (!(await probe.ok)) return true;
    return (await code(checkIgnoreArgs(rel), root)) !== 1;
  };
}

export const gitIgnoredAsync = makeGitIgnoredAsync();

interface Entry { close(): void; root: string; closed: boolean }

export class FallbackWatcher {
  private readonly watchers = new Map<string, Entry>();
  private readonly failedAt = new Map<string, number>();
  private readonly gate = new FallbackGate();
  private pending: { project: string; beat: Beat }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private second = { start: 0, count: 0 };
  private readonly real: (p: string) => string;
  private readonly ignored: (root: string, rel: string) => boolean | Promise<boolean>;
  private readonly checks = new Map<string, Promise<void>>();
  /** `maxDelayMs`: longest a beat waits before the batch is sent (the timer starts at the first one, it is not reset). */
  constructor(private readonly d: WatcherDeps, private readonly maxDelayMs = 2_000) {
    this.real = d.real ?? realPath;
    this.ignored = d.ignored ?? gitIgnoredAsync;
  }

  /** Resolves once no git check is running (tests, and close). */
  async settled(): Promise<void> {
    while (this.checks.size) await Promise.all([...this.checks.values()]);
  }

  private drop(project: string): void {
    const w = this.watchers.get(project);
    if (w) { w.closed = true; w.close(); this.watchers.delete(project); }
    const root = w?.root;
    this.pending = this.pending.filter((p) => p.project !== root); // consent withdrawn: nothing waiting survives
    if (!this.pending.length && this.timer) { clearTimeout(this.timer); this.timer = null; }
  }

  set(projects: string[]): void {
    for (const p of [...this.watchers.keys()]) if (!projects.includes(p)) this.drop(p);
    for (const p of [...this.failedAt.keys()]) if (!projects.includes(p)) this.failedAt.delete(p);
    let home: string;
    try { home = this.real(this.d.home ?? homedir()); } catch { return; } // home unknown: watch nothing
    const now = this.d.now();
    for (const p of projects) {
      if (this.watchers.has(p) || !safeProject(p)) continue;
      const failed = this.failedAt.get(p);
      if (failed !== undefined && now >= failed && now - failed < RESTART_AFTER_ERROR_MS) continue;
      try {
        const root = this.real(p);
        if (!rootAllowed(root, home) || [...this.watchers.values()].some((e) => e.root === root)) continue; // two aliases: one watch
        const entry: Entry = { close: () => undefined, root, closed: false };
        // the checked canonical root is watched, never `p` again: a link swapped after the realpath cannot redirect it.
        // Its beats are named by that root too: the same project string as the hooks (realpath), one identity everywhere.
        const w = this.d.watch(root, (rel) => { if (!entry.closed) this.event(entry, rel); }, () => {
          if (entry.closed) return;
          entry.closed = true;
          if (this.watchers.get(p) === entry) this.watchers.delete(p);
          this.failedAt.set(p, this.d.now()); // set() may recreate it, at most once per 30 s
        });
        entry.close = () => w.close();
        this.watchers.set(p, entry);
      } catch { /* folder gone or unreadable: not watched */ }
    }
  }

  private event(entry: Entry, rel: string): void {
    const root = entry.root;
    const project = root;
    if (!fallbackPath(rel) || this.d.paused()) return; // cheap textual filter first: a node_modules burst costs nothing
    const now = this.d.now();
    if (now - this.second.start >= 1_000 || now < this.second.start) this.second = { start: now, count: 0 };
    if (++this.second.count > MAX_EVENTS_PER_SECOND) return; // a storm: the excess is dropped before any disk access
    if (!this.gate.peek(project, rel, now)) return; // quota spent or file too recent: no realpath either
    let target: string;
    try { target = this.real(root + sep + rel); } catch { return; } // deleted or unreadable: no beat
    if (!target.startsWith(root + sep)) return; // a symlink leading outside the project
    const resolved = target.slice(root.length + 1).split(sep).join("/");
    if (!fallbackPath(resolved)) return; // an alias to .env, node_modules...: the full filter again, on the real path
    // Last and costliest: the project's git rules (a process). Only paths that passed everything above get here.
    const key = `${root}\n${resolved}`;
    if (this.checks.has(key) || this.checks.size >= MAX_GIT_CHECKS) return; // a burst: dropped, not queued
    const done = (ignored: boolean): void => {
      if (ignored || entry.closed || this.d.paused()) return; // consent withdrawn or paused while git ran
      const t = this.d.now(); // completion time: answers out of order never move the gate's clock backwards
      const beat = fallbackBeat(project, resolved, t, this.d.recency); // before the gate: a rejected path must not use the quota
      if (!beat || !this.gate.accept(project, resolved, t)) return;
      this.pending.push({ project, beat });
      this.timer ??= setTimeout(() => this.flush(), this.maxDelayMs);
    };
    let answer: boolean | Promise<boolean>;
    try { answer = this.ignored(root, resolved); } catch { return; }
    if (typeof answer === "boolean") return done(answer);
    const run = answer.then(done, () => {}).finally(() => { this.checks.delete(key); });
    this.checks.set(key, run);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const beats = this.pending.splice(0).map((p) => p.beat);
    if (beats.length && !this.d.paused()) this.d.sink(beats);
  }

  close(): void {
    this.flush();
    for (const p of [...this.watchers.keys()]) this.drop(p);
  }
}
