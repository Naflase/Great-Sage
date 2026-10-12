import type { Beat } from "./beats.js";
import { WRITE_THROTTLE_MS, safeProject, safeRelPath } from "./beatRules.js";
import { languageOfFile } from "./languages.js";
import type { WorkData } from "./work.js";

export const FALLBACK_EDITOR = "fichiers";
export const AGENT_WINDOW_MS = 60_000;
export const FALLBACK_PER_MINUTE = 30;
const IGNORED = /(^|\/)(\.git|node_modules|dist|build|out|\.next|\.venv|venv|__pycache__|target|coverage|\.cache)(\/|$)/i;
const MAX_TRACKED = 5_000;

export const fallbackPath = (rel: string): boolean => !IGNORED.test(rel) && safeRelPath(rel) && languageOfFile(rel) !== null;

/** Last beat per project that came through a hook (the beat server), never a fallback one: no chain can keep an agent forever. */
export class HookRecency {
  private readonly last = new Map<string, { time: number; editor: string }>();
  /** `now` is the reception time: a hook beat stamped in the future is clamped to it, and entries older than the window are dropped. */
  note(beats: Beat[], now?: number): void {
    if (now !== undefined) for (const [p, h] of this.last) if (now - h.time >= AGENT_WINDOW_MS) this.last.delete(p);
    for (const b of beats) {
      if (b.acteur !== "agent" || b.editor === FALLBACK_EDITOR) continue;
      const time = now === undefined ? b.time : Math.min(b.time, now);
      const prev = this.last.get(b.project);
      if (!prev || time >= prev.time) this.last.set(b.project, { time, editor: b.editor });
    }
  }
  get(project: string): { time: number; editor: string } | undefined { return this.last.get(project); }
}

/** The watcher cannot tell who wrote: an agent if one of its hooks beat in this project less than 60 s ago, the human otherwise. */
export function fallbackBeat(project: string, rel: string, now: number, recency: HookRecency): Beat | null {
  if (!safeProject(project) || !fallbackPath(rel)) return null;
  const hook = recency.get(project);
  const agent = hook && now >= hook.time && now - hook.time < AGENT_WINDOW_MS ? hook.editor : null;
  return { time: now, project, file: rel, language: languageOfFile(rel)!, branch: null, isWrite: true,
    editor: agent ?? FALLBACK_EDITOR, ...(agent ? { acteur: "agent" as const } : {}) };
}

/** One beat per file per 10 s and FALLBACK_PER_MINUTE per project: a checkout or an install is not hours of work. */
export class FallbackGate {
  private readonly lastFile = new Map<string, number>();
  private readonly window = new Map<string, number[]>();
  constructor(private readonly perMinute = FALLBACK_PER_MINUTE) {}
  private newest = 0;
  /** Would accept() let it through? Pure: consumes no quota, so a costly check can wait for a yes. */
  peek(project: string, rel: string, now: number): boolean {
    if (now < this.newest) return true; // accept() would start over
    const prev = this.lastFile.get(`${project}\n${rel}`);
    if (prev !== undefined && now - prev < WRITE_THROTTLE_MS) return false;
    return (this.window.get(project) ?? []).filter((t) => now - t < 60_000).length < this.perMinute;
  }
  accept(project: string, rel: string, now: number): boolean {
    if (now < this.newest) { this.lastFile.clear(); this.window.clear(); } // the clock went backwards: start over
    this.newest = now;
    const key = `${project}\n${rel}`;
    const prev = this.lastFile.get(key);
    if (prev !== undefined && now - prev < WRITE_THROTTLE_MS) return false;
    const times = (this.window.get(project) ?? []).filter((t) => now - t < 60_000);
    this.window.set(project, times);
    if (times.length >= this.perMinute) return false;
    times.push(now);
    this.lastFile.set(key, now);
    if (this.lastFile.size > MAX_TRACKED) for (const [k, t] of this.lastFile) if (now - t >= WRITE_THROTTLE_MS) this.lastFile.delete(k);
    return true;
  }
}

/** Only projects the Sage already knows from beats (a consent given once through a beat source), in the user's order, each once. */
export function watchable(surveillance: string[], w: WorkData): string[] {
  const known = new Set<string>(w.battements.map((b) => b.project));
  for (const day of Object.values(w.anciens)) for (const p of Object.keys(day.projets)) known.add(p);
  return [...new Set(surveillance)].filter((p) => safeProject(p) && known.has(p));
}
