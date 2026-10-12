import { realpathSync, watch } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { safeProject } from "../core/beatRules.js";
import type { Beat } from "../core/beats.js";
import { FallbackGate, fallbackBeat, fallbackPath, type HookRecency } from "../core/fallbackBeats.js";

export type Watch = (dir: string, on: (rel: string) => void) => { close(): void };

/** fs.watch recursive (FSEvents on macOS): names only, never a file read. */
export const fsWatch: Watch = (dir, on) => {
  const w = watch(dir, { recursive: true, persistent: false }, (_event, name) => { if (typeof name === "string") on(name.split("\\").join("/")); });
  w.on("error", () => w.close());
  return w;
};

export interface WatcherDeps {
  watch: Watch; now(): number; sink(beats: Beat[]): void; recency: HookRecency; paused(): boolean;
  /** Resolves symlinks (fs.realpathSync in the app). Absent: no resolution. A throw means the path is dropped. */
  real?(path: string): string;
  /** The home folder, never watched (fs.watch of ~ would see everything). */
  home?: string;
}

export class FallbackWatcher {
  private readonly watchers = new Map<string, { close(): void; root: string }>();
  private readonly gate = new FallbackGate();
  private pending: Beat[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly d: WatcherDeps, private readonly debounceMs = 2_000) {}

  set(projects: string[]): void {
    for (const [p, w] of this.watchers) if (!projects.includes(p)) { w.close(); this.watchers.delete(p); }
    const home = this.d.home ?? homedir();
    for (const p of projects) {
      if (this.watchers.has(p) || !safeProject(p)) continue;
      try {
        const root = this.d.real ? this.d.real(p) : p;
        if (p === home || root === home || !root.startsWith("/") || root === "/") continue; // the home folder is never a project
        const w = this.d.watch(p, (rel) => this.event(p, root, rel));
        this.watchers.set(p, { close: () => w.close(), root });
      } catch { /* folder gone or unreadable: not watched */ }
    }
  }

  private event(project: string, root: string, rel: string): void {
    if (this.d.paused() || !fallbackPath(rel)) return; // cheap checks first: a node_modules burst costs nothing
    if (this.d.real) {
      try {
        const target = this.d.real(join(project, rel));
        if (!target.startsWith(root + sep)) return; // a symlink leading outside the project
      } catch { return; } // deleted or unreadable: no beat
    }
    const now = this.d.now();
    const beat = fallbackBeat(project, rel, now, this.d.recency); // before the gate: a rejected path must not use the quota
    if (!beat || !this.gate.accept(project, rel, now)) return;
    this.pending.push(beat);
    this.timer ??= setTimeout(() => this.flush(), this.debounceMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const beats = this.pending.splice(0);
    if (beats.length && !this.d.paused()) this.d.sink(beats);
  }

  close(): void {
    this.flush();
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
  }
}

/** The app's real resolver: symlinks followed, once, by the kernel. */
export const realPath = (p: string): string => realpathSync(p);
