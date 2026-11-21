import { describe, expect, it } from "vitest";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import type { CoachEvent } from "../coach/session.js";
import { CURVE_START, TIPS, TIP_MIN_GAP_MIN, stepCurve, tipsOf, type Curve, type CurveState } from "../coach/curve.js";
import { percentOf, type WinModel } from "../coach/winModel.js";
import { snapshot } from "./coachFixture.js";
import { at, goldModel, placeholderModel } from "./coachWinFixture.js";

const start = (s: GameSnapshot): CoachEvent => ({ type: "start", snapshot: s, resumed: s.time >= 90 });
const tick = (s: GameSnapshot): CoachEvent => ({ type: "tick", snapshot: s, fresh: [] });
const end = (last: GameSnapshot, result: "Win" | "Lose" | null = "Win"): CoachEvent => ({ type: "end", result, last });

/** Feeds `events` to stepCurve; returns the state and the curve of the last `end`, if any. */
function run(events: CoachEvent[], model: WinModel, from: CurveState = CURVE_START): { state: CurveState; done?: Curve } {
  let state = from;
  let done: Curve | undefined;
  for (const e of events) {
    const r = stepCurve(state, e, model);
    state = r.state;
    if (r.done) done = r.done;
  }
  return { state, done };
}

/** One poll per minute, 0..30, the percentage of minute m given by `pct(m)`, then an end at 30:30. */
function game(pct: (minute: number) => number, events: LiveEvent[] = [], result: "Win" | "Lose" | null = "Win"): Curve {
  const evs: CoachEvent[] = [start(at(pct(0), 0, events))];
  for (let m = 1; m <= 30; m++) evs.push(tick(at(pct(m), m * 60, events)));
  evs.push(end(at(pct(30), 30 * 60 + 30, events), result));
  return run(evs, goldModel()).done!;
}

describe("curve (plan 22, 6)", () => {
  it("constants and initial state", () => {
    expect([TIPS, TIP_MIN_GAP_MIN]).toEqual([3, 2]);
    expect(CURVE_START).toEqual({ points: [] });
  });

  it("one point per minute: ticks every 20 s from 0:00 to 30:00 give 31 points, minutes 0..30", () => {
    const m = goldModel();
    const evs: CoachEvent[] = [start(at(50, 0))];
    for (let time = 20; time <= 1800; time += 20) evs.push(tick(at(50, time)));
    const { state } = run(evs, m);
    expect(state.points).toHaveLength(31);
    expect(state.points.map((p) => p.minute)).toEqual(Array.from({ length: 31 }, (_, i) => i));
  });

  it("the point is the first poll of its minute", () => {
    const m = goldModel();
    const { state } = run([start(at(50, 0)), tick(at(60, 61)), tick(at(70, 100))], m);
    expect(state.points).toEqual([{ minute: 0, pct: 50 }, { minute: 1, pct: 60 }]);
  });

  it("the same function as the chip: the fixture at 18:50 gives { minute: 18, pct: 58 }", () => {
    const s = snapshot({ time: 1130, events: snapshot().events });
    const m = placeholderModel();
    const { state } = run([start(s)], m);
    expect(state.points).toEqual([{ minute: 18, pct: 58 }]);
    expect(state.points[0].pct).toBe(percentOf(m, s));
  });

  it("the three largest moves, by minute", () => {
    const pct = (m: number) => (m < 8 ? 40 : m < 15 ? 52 : m < 22 ? 32 : m < 27 ? 41 : 45);
    const c = game(pct);
    expect(c.tips.map((x) => x.minute)).toEqual([8, 15, 22]);
    expect(c.tips.map((x) => [x.from, x.to])).toEqual([[40, 52], [52, 32], [32, 41]]);
  });

  it("two adjacent big moves keep the larger", () => {
    const pct = (m: number) => (m < 10 ? 30 : m < 11 ? 45 : m < 20 ? 59 : 64);
    expect(game(pct).tips.map((x) => x.minute)).toEqual([10, 20]);
  });

  it("moves under 1 point are no tipping point", () => {
    const pts = [{ minute: 0, pct: 50 }, { minute: 1, pct: 50 }, { minute: 2, pct: 51 }, { minute: 3, pct: 51 }, { minute: 4, pct: 50 }];
    expect(tipsOf(pts, at(50, 250)).map((x) => x.minute)).toEqual([2, 4]);
    expect(tipsOf([{ minute: 0, pct: 50 }, { minute: 1, pct: 50 }], at(50, 100))).toEqual([]);
  });

  it("equal moves: the earlier minute wins", () => {
    const pts = [{ minute: 0, pct: 50 }, { minute: 1, pct: 55 }, { minute: 2, pct: 60 }];
    expect(tipsOf(pts, at(50, 130)).map((x) => x.minute)).toEqual([1]);
  });

  it("a Baron at 24:30 makes the tip of minute 25 hold { kind: \"baron\", ours: true }", () => {
    const baron: LiveEvent = { id: 100, at: 1470, kind: "BaronKill", team: "ORDER", stolen: false };
    const c = game((m) => (m < 25 ? 50 : 65), [baron]);
    const tip = c.tips.find((x) => x.minute === 25)!;
    expect(tip).toBeDefined();
    expect(tip.causes).toContainEqual({ kind: "baron", ours: true });
    expect([tip.from, tip.to]).toEqual([50, 65]);
  });

  it("joined at 17:00: joinedAt is 17 and no point before 17", () => {
    const m = goldModel();
    const { done } = run([start(at(50, 1020)), tick(at(52, 1080)), end(at(52, 1100))], m);
    expect(done!.joinedAt).toBe(17);
    expect(done!.points.map((p) => p.minute)).toEqual([17, 18]);
  });

  it("a loss of five minutes invents nothing: points 20 then 25", () => {
    const m = goldModel();
    const { state } = run([start(at(50, 1200)), tick(at(55, 1500))], m);
    expect(state.points.map((p) => p.minute)).toEqual([20, 25]);
  });

  it("over a hole the tip's causes span the points' minutes: an event at 21:00 belongs to the tip of minute 25", () => {
    const baron: LiveEvent = { id: 100, at: 1260, kind: "BaronKill", team: "ORDER", stolen: false };
    const last = at(65, 1500, [baron]);
    const tips = tipsOf([{ minute: 20, pct: 50 }, { minute: 25, pct: 65 }], last);
    expect(tips).toHaveLength(1);
    expect(tips[0].minute).toBe(25);
    expect([tips[0].from, tips[0].to]).toEqual([50, 65]);
    expect(tips[0].causes).toContainEqual({ kind: "baron", ours: true });
    // the same event is no cause of a tip that does not span it
    const after = tipsOf([{ minute: 22, pct: 50 }, { minute: 25, pct: 65 }], last);
    expect(after[0].causes).not.toContainEqual({ kind: "baron", ours: true });
  });

  it("the 2-minute gap is measured on the points' minutes, not on their positions", () => {
    const pts = [{ minute: 20, pct: 50 }, { minute: 21, pct: 60 }, { minute: 25, pct: 70 }, { minute: 26, pct: 75 }];
    // 21 and 25 are neighbours in the list but four minutes apart: both kept; 26 is one minute after 25: dropped
    expect(tipsOf(pts, at(75, 1600)).map((x) => x.minute)).toEqual([21, 25]);
  });

  it("a tick on an empty state adds a point", () => {
    const r = stepCurve(CURVE_START, tick(at(55, 1500)), goldModel());
    expect(r.state.points).toEqual([{ minute: 25, pct: 55 }]);
  });

  it("a tick whose game time goes backwards, or stays in the minute, adds no point", () => {
    const m = goldModel();
    const from = run([start(at(50, 1200)), tick(at(55, 1500))], m).state;
    expect(stepCurve(from, tick(at(60, 600)), m).state.points).toEqual(from.points);
    expect(stepCurve(from, tick(at(60, 1499)), m).state.points).toEqual(from.points);
    expect(stepCurve(from, tick(at(60, 1530)), m).state.points).toEqual(from.points);
  });

  it("end adds a point for last when its minute is new, and not otherwise", () => {
    const m = goldModel();
    const a = run([start(at(50, 0)), end(at(60, 30))], m).done!;
    expect(a.points).toEqual([{ minute: 0, pct: 50 }]);
    const b = run([start(at(50, 0)), end(at(60, 70))], m).done!;
    expect(b.points).toEqual([{ minute: 0, pct: 50 }, { minute: 1, pct: 60 }]);
    expect(b.tips.map((x) => [x.minute, x.from, x.to])).toEqual([[1, 50, 60]]);
  });

  it("the result is the game's: Win, Lose, or null for a lost connection", () => {
    for (const r of ["Win", "Lose", null] as const) expect(game(() => 50, [], r).result).toBe(r);
  });

  it("end resets the state", () => {
    const m = goldModel();
    const r = run([start(at(50, 0)), end(at(50, 10))], m);
    expect(r.state).toEqual(CURVE_START);
  });

  it("an end without start gives nothing", () => {
    const r = stepCurve(CURVE_START, end(at(50, 600)), goldModel());
    expect(r.done).toBeUndefined();
    expect("done" in r).toBe(false);
    expect(r.state).toEqual(CURVE_START);
  });

  it("two games are independent", () => {
    const m = goldModel();
    const first = run([start(at(50, 0)), tick(at(60, 60)), end(at(60, 70))], m);
    const second = run([start(at(40, 600)), tick(at(45, 660)), end(at(45, 670), "Lose")], m, first.state);
    expect(second.done!.points).toEqual([{ minute: 10, pct: 40 }, { minute: 11, pct: 45 }]);
    expect(second.done!.joinedAt).toBe(10);
    expect(second.done!.result).toBe("Lose");
    expect(first.done!.points.map((p) => p.minute)).toEqual([0, 1]);
  });

  it("a start inside a game restarts the points", () => {
    const m = goldModel();
    const { state } = run([start(at(50, 0)), tick(at(60, 60)), start(at(50, 600))], m);
    expect(state.points).toEqual([{ minute: 10, pct: 50 }]);
  });
});
