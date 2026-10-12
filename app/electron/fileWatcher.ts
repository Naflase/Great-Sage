import { realpathSync, watch } from "node:fs";
import { homedir } from "node:os";
import { sep } from "node:path";
import { SENSITIVE_PATH, safeProject } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { FallbackGate, fallbackBeat, fallbackPath, type HookRecency } from "../core/fallbackBeats.js";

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
}

/** The app's real resolver: symlinks followed by the kernel, true casing of the disk. */
export const realPath = (p: string): string => realpathSync.native(p);

export const MAX_EVENTS_PER_SECOND = 200;
export const RESTART_AFTER_ERROR_MS = 30_000;
const PROTECTED_HOME = /^(\.ssh|\.aws|\.gnupg|\.config|Library|\.claude|\.codex)(\/|$)/i;

/** A canonical project root: never «/», the home folder, a parent of it, nor a protected or secret place. */
export function rootAllowed(root: string, home: string): boolean {
  if (!root.startsWith("/") || root === "/") return false;
  if (home === root || home.startsWith(root + "/")) return false;
  if (SENSITIVE_PATH.test(root) || !safeProject(root)) return false;
  if (root.startsWith(home + "/") && PROTECTED_HOME.test(root.slice(home.length + 1))) return false;
  return true;
}

interface Entry { close(): void; root: string; closed: boolean }

export class FallbackWatcher {
  private readonly watchers = new Map<string, Entry>();
  private readonly failedAt = new Map<string, number>();
  private readonly gate = new FallbackGate();
  private pending: { project: string; beat: Beat }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private second = { start: 0, count: 0 };
  private readonly real: (p: string) => string;
  /** `maxDelayMs`: longest a beat waits before the batch is sent (the timer starts at the first one, it is not reset). */
  constructor(private readonly d: WatcherDeps, private readonly maxDelayMs = 2_000) { this.real = d.real ?? realPath; }

  private drop(project: string): void {
    const w = this.watchers.get(project);
    if (w) { w.closed = true; w.close(); this.watchers.delete(project); }
    this.pending = this.pending.filter((p) => p.project !== project); // consent withdrawn: nothing waiting survives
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
        if (!rootAllowed(root, home)) continue;
        const entry: Entry = { close: () => undefined, root, closed: false };
        // the checked canonical root is watched, never `p` again: a link swapped after the realpath cannot redirect it
        const w = this.d.watch(root, (rel) => { if (!entry.closed) this.event(p, entry.root, rel); }, () => {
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

  private event(project: string, root: string, rel: string): void {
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
    const beat = fallbackBeat(project, resolved, now, this.d.recency); // before the gate: a rejected path must not use the quota
    if (!beat || !this.gate.accept(project, resolved, now)) return;
    this.pending.push({ project, beat });
    this.timer ??= setTimeout(() => this.flush(), this.maxDelayMs);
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
