// Says the coach's messages one line at a time: every def steps on each poll, their pendings wait
// in a short queue, and the most important one still true goes out once the previous line has had
// its time. Pure: no clock of its own (the caller passes `now`, in ms) and no I/O but `log`.
import type { Line } from "../lines.js";
import { cleanShort } from "../untrusted.js";
import { LINE_MAX } from "./lines.js";
import type { CoachEvent } from "./session.js";
import type { CoachFunction } from "./settings.js";
import { MESSAGE_FUNCTION, PRIORITY, type CoachContext, type MatchPlan, type MessageDef, type Pending } from "./messages.js";

export const LINE_MS = 4000;
export const GAP_MS = 500;
export const QUEUE_MAX = 4;

export interface Engine { handle(e: CoachEvent, now: number): Line | null }  // at most one line per call

interface Queued { def: MessageDef<any>; pending: Pending; seq: number }
interface Game { states: Map<MessageDef<any>, unknown>; off: Set<MessageDef<any>>; keys: Set<string>; queue: Queued[]; seq: number }

/** Queue order: lower PRIORITY first, the oldest on a tie. */
const before = (a: Queued, b: Queued): number => PRIORITY[a.def.id] - PRIORITY[b.def.id] || a.seq - b.seq;

export function createEngine(o: { defs: readonly MessageDef<any>[]; enabled(f: CoachFunction): boolean; plan(): MatchPlan | null; log?(line: string): void }): Engine {
  let game: Game | null = null;
  let busyUntil = -Infinity;

  /** Runs `f` for `def`; a throw switches the def off for this game (logged by its id only). */
  function guard<T>(g: Game, def: MessageDef<any>, f: () => T): T | undefined {
    try {
      return f();
    } catch {
      g.off.add(def);
      g.queue = g.queue.filter((q) => q.def !== def);
      o.log?.(`coach: message ${def.id} switched off after an error`);
      return undefined;
    }
  }

  const on = (def: MessageDef<any>): boolean => o.enabled(MESSAGE_FUNCTION[def.id]);

  /** Steps every def still on; returns their pendings (thrown away for a function switched off). */
  function stepAll(g: Game, ctx: CoachContext): Queued[] {
    const out: Queued[] = [];
    for (const def of o.defs) {
      if (g.off.has(def)) continue;
      const r = guard(g, def, () => def.step(g.states.get(def), ctx));
      if (!r) continue;
      g.states.set(def, r.state);
      if (on(def)) for (const pending of r.pending) out.push({ def, pending, seq: g.seq++ });
    }
    return out;
  }

  const live = (g: Game, q: Queued, ctx: CoachContext): boolean =>
    !g.off.has(q.def) && ctx.snapshot.time <= q.pending.until && guard(g, q.def, () => q.pending.valid(ctx)) === true;

  function tick(g: Game, ctx: CoachContext, now: number): Line | null {
    for (const q of stepAll(g, ctx)) {
      if (g.keys.has(q.pending.key)) continue;
      g.keys.add(q.pending.key);
      g.queue.push(q);
    }
    g.queue = g.queue.filter((q) => live(g, q, ctx)).sort(before).slice(0, QUEUE_MAX);
    if (now < busyUntil) return null;
    while (g.queue.length > 0) {
      const q = g.queue.shift()!;
      if (!on(q.def) || g.off.has(q.def)) continue;
      const line = guard(g, q.def, () => q.pending.line(ctx));
      const fr = line ? cleanShort(line.fr, LINE_MAX) : null;
      if (!line || fr === null) continue;
      busyUntil = now + LINE_MS + GAP_MS;
      return { jp: line.jp, fr };
    }
    return null;
  }

  return {
    handle(e, now) {
      if (e.type === "end") {
        game = null;
        return null;
      }
      if (e.type === "start") {
        const g: Game = { states: new Map(), off: new Set(), keys: new Set(), queue: [], seq: 0 };
        for (const def of o.defs) guard(g, def, () => g.states.set(def, def.init()));
        stepAll(g, { snapshot: e.snapshot, fresh: e.snapshot.events, plan: o.plan() });   // primed: the past is never said
        game = g;
        return null;
      }
      return game ? tick(game, { snapshot: e.snapshot, fresh: e.fresh, plan: o.plan() }, now) : null;
    },
  };
}
