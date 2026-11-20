// The win percentage of a game, minute by minute, and its three tipping points. A pure step, memory only:
// no file, no I/O, no timer. A minute the Sage did not see (before it joined, during a loss) has no point.
import type { Cause } from "./causes.js";
import { causesOf } from "./causes.js";
import type { GameSnapshot } from "./liveData.js";
import type { CoachEvent } from "./session.js";
import { percentOf, type WinModel } from "./winModel.js";

export const TIPS = 3;
export const TIP_MIN_GAP_MIN = 2;

export interface CurvePoint { minute: number; pct: number }
export interface Tip { minute: number; from: number; to: number; causes: Cause[] }
export interface Curve { points: CurvePoint[]; tips: Tip[]; result: "Win" | "Lose" | null; joinedAt: number }  // joinedAt: first minute seen
export interface CurveState { points: CurvePoint[] }
export const CURVE_START: CurveState = { points: [] };

const minuteOf = (s: GameSnapshot): number => Math.floor(s.time / 60);

/** `points` plus one for `s` when its minute is above the last one (the first poll of a minute). */
function withPoint(points: CurvePoint[], s: GameSnapshot, model: WinModel): CurvePoint[] {
  const minute = minuteOf(s);
  const last = points[points.length - 1];
  if (last && minute <= last.minute) return points;
  return [...points, { minute, pct: percentOf(model, s) }];
}

/** The TIPS largest moves between two consecutive points, at least TIP_MIN_GAP_MIN minutes apart, by minute. */
export function tipsOf(points: readonly CurvePoint[], last: GameSnapshot): Tip[] {
  const moves: { i: number; size: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const size = Math.abs(points[i].pct - points[i - 1].pct);
    if (size >= 1) moves.push({ i, size });
  }
  moves.sort((a, b) => b.size - a.size || points[a.i].minute - points[b.i].minute);
  const taken: number[] = [];
  for (const m of moves) {
    if (taken.length >= TIPS) break;
    if (taken.every((j) => Math.abs(points[m.i].minute - points[j].minute) >= TIP_MIN_GAP_MIN)) taken.push(m.i);
  }
  return taken
    .sort((a, b) => points[a].minute - points[b].minute)
    .map((i) => ({
      minute: points[i].minute,
      from: points[i - 1].pct,
      to: points[i].pct,
      causes: causesOf(last, points[i - 1].minute * 60, points[i].minute * 60),
    }));
}

export function stepCurve(s: CurveState, e: CoachEvent, model: WinModel): { state: CurveState; done?: Curve } {
  if (e.type === "start") return { state: { points: [{ minute: minuteOf(e.snapshot), pct: percentOf(model, e.snapshot) }] } };
  if (e.type === "tick") return { state: { points: withPoint(s.points, e.snapshot, model) } };
  if (s.points.length === 0) return { state: CURVE_START };   // an end without start: nothing was seen
  const points = withPoint(s.points, e.last, model);
  return { state: CURVE_START, done: { points, tips: tipsOf(points, e.last), result: e.result, joinedAt: points[0].minute } };
}
