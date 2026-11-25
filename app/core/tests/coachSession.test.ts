import { describe, expect, it } from "vitest";
import {
  END_AFTER_MS, gameKey, INITIAL_SESSION, LOST_AFTER_MISSES, stepSession,
  type CoachEvent, type SessionState,
} from "../coach/session.js";
import type { LiveEvent, Parsed } from "../coach/liveData.js";
import { player, snapshot } from "./coachFixture.js";

const events = (n: number): LiveEvent[] => Array.from({ length: n }, (_, id) => ({ id, at: id, kind: "MinionsSpawning" as const }));
const end = (id: number, result: "Win" | "Lose" = "Win"): LiveEvent => ({ id, at: 1500, kind: "GameEnd", result });
const snap = (time: number, evs: LiveEvent[] = []): Parsed => ({ kind: "snapshot", snapshot: snapshot({ time, events: evs }), dropped: 0 });
const DOWN = { kind: "down" } as const;

function run(inputs: Array<Parsed | typeof DOWN>, from: SessionState = INITIAL_SESSION, t0 = 0): { state: SessionState; log: CoachEvent[][] } {
  let state = from;
  const log: CoachEvent[][] = [];
  inputs.forEach((input, i) => {
    const r = stepSession(state, input, t0 + i * 1000);
    state = r.state;
    log.push(r.events);
  });
  return { state, log };
}
const types = (log: CoachEvent[][]): string[][] => log.map((e) => e.map((x) => x.type));

describe("stepSession", () => {
  it("a game is seen from loading to its end", () => {
    const { log, state } = run([DOWN, { kind: "loading" }, snap(12), snap(13), snap(14, [end(0)]), snap(15, [end(0)]), snap(16, [end(0)])]);
    expect(types(log)).toEqual([[], [], ["start"], ["tick"], ["end"], [], []]);
    expect(log[2][0]).toMatchObject({ type: "start", resumed: false });
    expect(log[4][0]).toMatchObject({ type: "end", result: "Win" });
    expect(state.phase).toBe("idle");
  });

  it("joining at 17:00 starts resumed", () => {
    const { log } = run([snap(1020)]);
    expect(log[0][0]).toMatchObject({ type: "start", resumed: true });
  });

  it("fresh holds only new events", () => {
    const { log } = run([snap(30, events(4)), snap(31, events(6))]);
    const tick = log[1][0];
    expect(tick.type === "tick" && tick.fresh.map((e) => e.id)).toEqual([4, 5]);
  });

  it("four misses keep the game live, the fifth loses it, nothing is emitted", () => {
    const four = run([snap(30), ...Array(LOST_AFTER_MISSES - 1).fill(DOWN)]);
    expect(four.state.phase).toBe("live");
    const five = run([snap(30), ...Array(LOST_AFTER_MISSES).fill(DOWN)]);
    expect(five.state.phase).toBe("lost");
    expect(five.state.lostAt).not.toBeNull();
    expect(types(five.log).slice(1).flat()).toEqual([]);
  });

  it("the same game coming back after a loss ticks without a start", () => {
    const { log, state } = run([snap(30), ...Array(LOST_AFTER_MISSES).fill(DOWN), snap(40)]);
    expect(types(log).at(-1)).toEqual(["tick"]);
    expect(state.phase).toBe("live");
    expect(state.misses).toBe(0);
  });

  it("a loss of END_AFTER_MS ends with result null", () => {
    const lost = run([snap(30), ...Array(LOST_AFTER_MISSES).fill(DOWN)]).state;
    const still = stepSession(lost, DOWN, lost.lostAt! + END_AFTER_MS - 1);
    expect(still.events).toEqual([]);
    const over = stepSession(lost, DOWN, lost.lostAt! + END_AFTER_MS);
    expect(over.events).toMatchObject([{ type: "end", result: null }]);
    expect(over.state.phase).toBe("idle");
  });

  it("ten other champions end the old game and start a new one", () => {
    const other = snapshot({ time: 40, players: snapshot().players.map((p, i) => player({ ...p, champion: `Other${i}` })) });
    const { log } = run([snap(30), { kind: "snapshot", snapshot: other, dropped: 0 }]);
    expect(types(log)[1]).toEqual(["end", "start"]);
    expect(log[1][0]).toMatchObject({ result: null });
  });

  it("time going back by more than 5 s is another game", () => {
    const { log } = run([snap(600), snap(100)]);
    expect(types(log)[1]).toEqual(["end", "start"]);
    expect(types(run([snap(600), snap(596)]).log)[1]).toEqual(["tick"]);
  });

  it("ARAM during a game ends it; ARAM from idle emits nothing", () => {
    const aram: Parsed = { kind: "other", reason: "mode" };
    const during = run([snap(30), aram, snap(31)]);
    expect(types(during.log)).toEqual([["start"], ["end"], ["start"]]);
    expect(during.log[1][0]).toMatchObject({ result: null });
    expect(types(run([aram]).log)).toEqual([[]]);
  });

  it("a first snapshot at time 0 with no event and no item starts without throwing", () => {
    const bare = snapshot({ time: 0, events: [], players: snapshot().players.map((p) => ({ ...p, items: [], itemValue: 0 })) });
    const r = stepSession(INITIAL_SESSION, { kind: "snapshot", snapshot: bare, dropped: 0 }, 0);
    expect(r.events).toMatchObject([{ type: "start", resumed: false }]);
    expect(stepSession(r.state, { kind: "snapshot", snapshot: bare, dropped: 0 }, 1000).events).toMatchObject([{ type: "tick", fresh: [] }]);
  });

  it("a down in idle clears the ended game", () => {
    const { state } = run([snap(12), snap(14, [end(0)])]);
    expect(state.ended).not.toBeNull();
    expect(stepSession(state, DOWN, 0).state.ended).toBeNull();
  });

  it("(k) after the end, a failed poll then the same ended game starts no run", () => {
    const { log, state } = run([snap(1130), snap(1131), snap(1201, [end(0)]), DOWN, snap(1206, [end(0)]), snap(1211, [end(0)]), DOWN, DOWN, snap(12)]);
    expect(types(log)).toEqual([["start"], ["tick"], ["end"], [], [], [], [], [], ["start"]]);   // a new game without GameEnd still starts
    expect(state.phase).toBe("live");
  });

  it("a snapshot whose events already hold GameEnd never starts a run: from idle, nor in place of a followed game", () => {
    expect(types(run([snap(1500, [end(0)])]).log)).toEqual([[]]);   // the Sage started on the victory screen
    const other = snapshot({ time: 1500, events: [end(0)], players: snapshot().players.map((p, i) => player({ ...p, champion: `Other${i}` })) });
    const swapped = run([snap(30), { kind: "snapshot", snapshot: other, dropped: 0 }, { kind: "snapshot", snapshot: other, dropped: 0 }]);
    expect(types(swapped.log)).toEqual([["start"], ["end"], []]);
    expect(swapped.log[1][0]).toMatchObject({ type: "end", result: null });   // the followed game is abandoned, as before
    expect(swapped.state.phase).toBe("idle");
    expect(types(run([snap(600), snap(100, [end(0)])]).log)[1]).toEqual(["end"]);   // time back: no new run for an ended game
    // that game counts as ended, as one followed to its end: the next game starts once the Live API was down in between
    expect(types(run([snap(1500, [end(0)]), snap(12), DOWN, snap(12)]).log)).toEqual([[], [], [], ["start"]]);
  });
});

describe("gameKey", () => {
  it("ignores player order", () => {
    const s = snapshot();
    expect(gameKey({ ...s, players: [...s.players].reverse() })).toBe(gameKey(s));
    expect(gameKey(s).split(",")).toHaveLength(10);
  });
});
