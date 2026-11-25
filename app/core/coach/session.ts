// The life of one Rift game as seen through successive polls of the Live Client API: a pure
// state machine, no clock or I/O of its own (the caller passes `now`). Its events are what the
// coach features consume; they never carry raw names.
import type { GameSnapshot, LiveEvent, Parsed } from "./liveData.js";

export const POLL_LIVE_MS = 1000;
export const POLL_IDLE_MS = 5000;
export const LOST_AFTER_MISSES = 5;
export const END_AFTER_MS = 180_000;
export const RESUMED_AFTER_S = 90;
const BACKWARDS_S = 5;

export type CoachEvent =
  | { type: "start"; snapshot: GameSnapshot; resumed: boolean }      // resumed: joined after RESUMED_AFTER_S
  | { type: "tick"; snapshot: GameSnapshot; fresh: LiveEvent[] }     // fresh: events with an id above the last one seen
  | { type: "end"; result: "Win" | "Lose" | null; last: GameSnapshot };
export type SessionPhase = "idle" | "live" | "lost";
export interface SessionState { phase: SessionPhase; key: string | null; ended: string | null; last: GameSnapshot | null; seen: number; misses: number; lostAt: number | null }

export const INITIAL_SESSION: SessionState = { phase: "idle", key: null, ended: null, last: null, seen: -1, misses: 0, lostAt: null };

/** The ten "team:champion" pairs, sorted and joined: the same game whatever the player order. */
export function gameKey(s: GameSnapshot): string {
  return s.players.map((p) => `${p.team}:${p.champion}`).sort().join(",");
}

const highestId = (s: GameSnapshot): number => s.events.reduce((m, e) => Math.max(m, e.id), -1);
type Step = { state: SessionState; events: CoachEvent[] };
/** A game whose events already hold its end: its victory screen, never a run to follow (k). */
const over = (s: GameSnapshot): boolean => s.events.some((e) => e.kind === "GameEnd");

/** A run of `s`, unless `s` has already ended: then nothing starts, and that game counts as ended. */
function begin(s: GameSnapshot, ended: string | null): Step {
  if (over(s)) return { state: { ...INITIAL_SESSION, ended: gameKey(s) }, events: [] };
  return {
    state: { phase: "live", key: gameKey(s), ended, last: s, seen: highestId(s), misses: 0, lostAt: null },
    events: [{ type: "start", snapshot: s, resumed: s.time >= RESUMED_AFTER_S }],
  };
}

function abandon(s: SessionState): CoachEvent[] {
  return s.last ? [{ type: "end", result: null, last: s.last }] : [];
}

function follow(s: SessionState, snap: GameSnapshot): Step {
  const fresh = snap.events.filter((e) => e.id > s.seen);
  const over = fresh.find((e) => e.kind === "GameEnd");
  if (over && over.kind === "GameEnd") {
    return { state: { ...INITIAL_SESSION, ended: s.key }, events: [{ type: "end", result: over.result, last: snap }] };
  }
  return {
    state: { ...s, phase: "live", last: snap, seen: Math.max(s.seen, highestId(snap)), misses: 0, lostAt: null },
    events: [{ type: "tick", snapshot: snap, fresh }],
  };
}

export function stepSession(s: SessionState, input: Parsed | { kind: "down" }, now: number): Step {
  const running = s.phase !== "idle";
  switch (input.kind) {
    case "snapshot": {
      const snap = input.snapshot;
      const key = gameKey(snap);
      if (!running) return key === s.ended ? { state: s, events: [] } : begin(snap, null);
      if (key === s.key && s.last && snap.time >= s.last.time - BACKWARDS_S) return follow(s, snap);
      const restarted = begin(snap, null);
      return { state: restarted.state, events: [...abandon(s), ...restarted.events] };
    }
    case "other":
      return running ? { state: { ...INITIAL_SESSION }, events: abandon(s) } : { state: s, events: [] };
    case "down":
    case "loading":
    case "invalid": {
      if (s.phase === "idle") return input.kind === "down" && s.ended !== null ? { state: { ...s, ended: null }, events: [] } : { state: s, events: [] };
      const misses = s.misses + 1;
      if (s.phase === "live") {
        return { state: misses >= LOST_AFTER_MISSES ? { ...s, phase: "lost", misses, lostAt: now } : { ...s, misses }, events: [] };
      }
      if (s.lostAt !== null && now - s.lostAt >= END_AFTER_MS) return { state: { ...INITIAL_SESSION }, events: abandon(s) };
      return { state: { ...s, misses }, events: [] };
    }
  }
}
