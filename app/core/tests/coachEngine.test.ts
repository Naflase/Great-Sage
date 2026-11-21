import { describe, expect, it } from "vitest";
import { createEngine, GAP_MS, LINE_MS, QUEUE_MAX } from "../coach/engine.js";
import type { CoachContext, MessageDef, MessageId, Pending } from "../coach/messages.js";
import type { CoachEvent } from "../coach/session.js";
import type { CoachFunction } from "../coach/settings.js";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import { LINE_MAX } from "../coach/lines.js";
import { PRIORITY } from "../coach/messages.js";
import { OUTNUMBER_VALID_S, outnumberMessage } from "../coach/msgOutnumber.js";
import { deathMessage, swingMessage } from "../coach/msgWin.js";
import { at, goldModel } from "./coachWinFixture.js";
import { snapshot } from "./coachFixture.js";

const pend = (key: string, over: Partial<Pending> = {}): Pending =>
  ({ key, until: 99_999, valid: () => true, line: () => ({ jp: "告。", fr: key }), ...over });

/** A def that pends what `script` returns on each step (priming included). */
function scripted(id: MessageId, script: (ctx: CoachContext, n: number) => Pending[]): MessageDef<number> {
  return { id, init: () => 0, step: (n, ctx) => ({ state: n + 1, pending: script(ctx, n) }) };
}
/** One pending per DragonKill in `fresh`. */
const dragons = (id: MessageId = 1): MessageDef<number> =>
  scripted(id, (ctx) => ctx.fresh.filter((e) => e.kind === "DragonKill").map((e) => pend(`dragon:${e.id}`)));
const dragon = (id: number): LiveEvent => ({ id, at: 300 + id, kind: "DragonKill", dragon: "Fire", team: "ORDER", stolen: false });

const start = (snap: Partial<GameSnapshot> = {}): CoachEvent => ({ type: "start", snapshot: snapshot({ events: [], ...snap }), resumed: false });
const tick = (time = 600, fresh: LiveEvent[] = []): CoachEvent => ({ type: "tick", snapshot: snapshot({ time, events: fresh }), fresh });
const end: CoachEvent = { type: "end", result: "Win", last: snapshot() };

function engine(defs: MessageDef<any>[], enabled: (f: CoachFunction) => boolean = () => true, log?: (l: string) => void) {
  return createEngine({ defs, enabled, plan: () => null, log });
}
/** Ticks every second from `from` ms for `n` ticks; the lines said (fr), nulls skipped. */
function run(e: ReturnType<typeof engine>, from: number, n: number, ev: (i: number) => CoachEvent = () => tick()): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const l = e.handle(ev(i), from + i * 1000);
    if (l) out.push(l.fr);
  }
  return out;
}

describe("coach engine", () => {
  it("one line at a time", () => {
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a"), pend("b")] : []))]);
    e.handle(start(), 0);
    expect(e.handle(tick(), 1000)?.fr).toBe("a");
    for (let t = 1500; t < 1000 + LINE_MS + GAP_MS; t += 500) expect(e.handle(tick(), t)).toBeNull();
    expect(e.handle(tick(), 1000 + LINE_MS + GAP_MS)?.fr).toBe("b");
  });

  it("the more important goes first", () => {
    const e = engine([
      scripted(8, (_c, n) => (n === 1 ? [pend("eight")] : [])),
      scripted(1, (_c, n) => (n === 1 ? [pend("one")] : [])),
    ]);
    e.handle(start(), 0);
    expect(run(e, 1000, 12)).toEqual(["one", "eight"]);
  });

  it("the second follows only if still true", () => {
    let still = true;
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a"), pend("b", { valid: () => still })] : []))]);
    e.handle(start(), 0);
    expect(e.handle(tick(), 1000)?.fr).toBe("a");
    still = false;
    expect(run(e, 2000, 20)).toEqual([]);
  });

  it("a pending past until is dropped", () => {
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a"), pend("late", { until: 602 })] : []))]);
    e.handle(start(), 0);
    expect(run(e, 1000, 12, (i) => tick(600 + i))).toEqual(["a"]);
  });

  it("the same key is said once per game, and again in the next game", () => {
    const e = engine([scripted(1, (_c, n) => (n >= 1 ? [pend("same")] : []))]);
    e.handle(start(), 0);
    expect(run(e, 1000, 20)).toEqual(["same"]);
    e.handle(end, 30_000);
    e.handle(start(), 31_000);
    expect(run(e, 32_000, 20)).toEqual(["same"]);
  });

  it("joining at minute 17 says nothing of the past", () => {
    const e = engine([dragons()]);
    const past = [dragon(1), dragon(2), dragon(3)];
    e.handle({ type: "start", snapshot: snapshot({ time: 1020, events: past }), resumed: true }, 0);
    expect(run(e, 1000, 5, () => tick(1021))).toEqual([]);
    expect(e.handle(tick(1030, [dragon(4)]), 10_000)?.fr).toBe("dragon:4");
  });

  it("a short loss keeps the memory", () => {
    const e = engine([scripted(1, (_c, n) => (n >= 1 ? [pend("kept")] : []))]);
    e.handle(start(), 0);
    expect(run(e, 1000, 5)).toEqual(["kept"]);
    expect(run(e, 66_000, 10, (i) => tick(660 + i))).toEqual([]);
  });

  it("a function switched off is silent and replays nothing when switched back on", () => {
    let on = false;
    const e = engine([dragons()], (f) => f !== "objectifs" || on);
    e.handle(start(), 0);
    expect(e.handle(tick(601, [dragon(1)]), 1000)).toBeNull();
    on = true;
    expect(run(e, 2000, 10)).toEqual([]);
    expect(e.handle(tick(620, [dragon(2)]), 20_000)?.fr).toBe("dragon:2");
  });

  it("a queued line whose function goes off before it goes out is not said", () => {
    let on = true;
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a"), pend("b")] : []))], () => on);
    e.handle(start(), 0);
    expect(e.handle(tick(), 1000)?.fr).toBe("a");
    on = false;
    expect(run(e, 2000, 10)).toEqual([]);
  });

  it("a def that throws is switched off, the others still speak", () => {
    const logs: string[] = [];
    let steps = 0;
    const bad: MessageDef<number> = { id: 2, init: () => 0, step: () => { steps++; throw new Error("Joueur1 secret"); } };
    const badLine = scripted(3, (_c, n) => (n === 1 ? [pend("x", { line: () => { throw new Error("boom"); } })] : []));
    const badValid = scripted(5, (_c, n) => (n === 1 ? [pend("y", { valid: () => { throw new Error("boom"); } })] : []));
    const badInit: MessageDef<number> = { id: 6, init: () => { throw new Error("boom"); }, step: () => ({ state: 0, pending: [pend("z")] }) };
    const e = engine([bad, badLine, badValid, badInit, dragons(1)], () => true, (l) => logs.push(l));
    e.handle(start(), 0);
    expect(run(e, 1000, 5)).toEqual([]);
    expect(e.handle(tick(610, [dragon(1)]), 10_000)?.fr).toBe("dragon:1");
    expect(steps).toBe(1);
    expect(logs).toHaveLength(4);
    expect(logs.join(" ")).not.toMatch(/Joueur|boom|secret/);
    expect(logs.join(" ")).toMatch(/2/);
    // switched off for that game only
    e.handle(end, 20_000);
    e.handle(start(), 21_000);
    expect(steps).toBe(2);
  });

  it("the queue never exceeds QUEUE_MAX", () => {
    expect(QUEUE_MAX).toBe(4);
    const ids: MessageId[] = [8, 7, 1, 6, 2, 5];
    const e = engine(ids.map((id) => scripted(id, (_c, n) => (n === 1 ? [pend(`m${id}`)] : []))));
    e.handle(start(), 0);
    expect(run(e, 1000, 40)).toEqual(["m1", "m2", "m5", "m6"]);
  });

  it("a line longer than LINE_MAX is cut", () => {
    const long = "é".repeat(LINE_MAX + 20);
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a", { line: () => ({ jp: "告。", fr: long }) })] : []))]);
    e.handle(start(), 0);
    const l = e.handle(tick(), 1000);
    expect(l?.jp).toBe("告。");
    expect(Array.from(l?.fr ?? "")).toHaveLength(LINE_MAX);
  });

  it("end clears the queue", () => {
    const e = engine([scripted(1, (_c, n) => (n === 1 ? [pend("a"), pend("b")] : []))]);
    e.handle(start(), 0);
    expect(e.handle(tick(), 1000)?.fr).toBe("a");
    expect(e.handle(end, 2000)).toBeNull();
    expect(run(e, 10_000, 10)).toEqual([]);
  });

  it("a tick before any start returns null", () => {
    const e = engine([scripted(1, () => [pend("a")])]);
    expect(e.handle(tick(), 0)).toBeNull();
    expect(e.handle(tick(), 10_000)).toBeNull();
  });

  it("the context carries the plan and the fresh events", () => {
    const seen: CoachContext[] = [];
    const plan = { items: [], csPerMin: 8 };
    const e = createEngine({ defs: [scripted(4, (c) => { seen.push(c); return []; })], enabled: () => true, plan: () => plan });
    e.handle(start({ events: [dragon(1)] }), 0);
    e.handle(tick(601, [dragon(2)]), 1000);
    expect(seen.map((c) => c.fresh.map((x) => x.id))).toEqual([[1], [2]]);
    expect(seen[1].plan).toBe(plan);
  });

  it("PRIORITY keeps the spec's order", () => {
    expect(PRIORITY).toEqual({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8 });
  });

  describe("numbers advantage in the queue", () => {
    const killEnemy: LiveEvent = { id: 300, at: 1000, kind: "ChampionKill", killer: 0, victim: 6, assists: 0 };
    /** 5 v 3 at game time `time`: enemies 5 and 6 dead, `back` of them already back. */
    const fiveVsThree = (time: number, fresh: LiveEvent[], back: number[] = []): CoachEvent => {
      const base = snapshot({ time, events: [killEnemy] });
      const timers: Record<number, number> = { 5: 28.4 - (time - 1000), 6: 35 - (time - 1000) };
      const players = base.players.map((p, i) => (i in timers && !back.includes(i) ? { ...p, dead: true, respawnIn: timers[i] } : { ...p, dead: false, respawnIn: 0 }));
      return { type: "tick", snapshot: { ...base, players }, fresh };
    };
    const reminder = scripted(1, (_c, n) => (n === 1 ? [pend("reminder")] : []));

    it("an objective reminder of the same tick goes first, the outnumber follows while it still holds", () => {
      const e = engine([reminder, outnumberMessage]);
      e.handle(start({ time: 999 }), 0);
      expect(e.handle(fiveVsThree(1000, [killEnemy]), 0)?.fr).toBe("reminder");
      expect(e.handle(fiveVsThree(1004, []), 4000)).toBeNull();
      expect(e.handle(fiveVsThree(1005, []), 5000)?.fr).toBe("5 contre 3 pendant 23 s");
    });

    it("at real poll pace (1050 ms ticks, fractional game times) the outnumber is said on the first free tick", () => {
      expect(OUTNUMBER_VALID_S).toBe(7);
      const e = engine([reminder, outnumberMessage]);
      e.handle(start({ time: 999 }), 0);
      const said: Array<[number, string]> = [];
      for (let k = 0; k <= 8; k++) {
        const l = e.handle(fiveVsThree(1000 + k * 1.05, k === 0 ? [killEnemy] : []), k * 1050);
        if (l) said.push([k, l.fr]);
      }
      // the reminder at tick 0 takes 4.5 s: ticks 1..4 (up to 4200 ms) are busy, tick 5 (5250 ms, game time 1005.25) is the first free one
      expect(said).toEqual([[0, "reminder"], [5, "5 contre 3 pendant 23 s"]]);
    });

    it("an outnumber over before its turn is never said", () => {
      const e = engine([reminder, outnumberMessage]);
      e.handle(start({ time: 999 }), 0);
      expect(e.handle(fiveVsThree(1000, [killEnemy]), 0)?.fr).toBe("reminder");
      expect(e.handle(fiveVsThree(1005, [], [6]), 5000)).toBeNull();
      expect(e.handle(fiveVsThree(1006, []), 6000)).toBeNull();
    });

    it("an outnumber still waiting after OUTNUMBER_VALID_S is dropped", () => {
      const e = engine([reminder, outnumberMessage]);
      e.handle(start({ time: 999 }), 0);
      expect(e.handle(fiveVsThree(1000, [killEnemy]), 0)?.fr).toBe("reminder");
      expect(e.handle(fiveVsThree(1000 + OUTNUMBER_VALID_S + 1, []), 4500)).toBeNull();
      expect(e.handle(fiveVsThree(1000 + OUTNUMBER_VALID_S + 2, []), 5500)).toBeNull();
    });
  });

  describe("a swing and the player's death on the same tick", () => {
    const M = goldModel();
    const died: LiveEvent = { id: 400, at: 1001, kind: "ChampionKill", killer: 5, victim: 0, assists: 0 };
    const allyDied: LiveEvent = { id: 401, at: 1001, kind: "ChampionKill", killer: 5, victim: 1, assists: 0 };
    /** `p` % at `time`; the player (me) is dead when `meDead`. */
    const state = (p: number, time: number, evs: LiveEvent[], meDead: boolean) => {
      const s = at(p, time, evs);
      return meDead ? { ...s, players: s.players.map((x, i) => (i === s.me ? { ...x, dead: true, respawnIn: 20, deaths: 3 } : x)) } : s;
    };
    const game = () => {
      const e = engine([deathMessage(M), swingMessage(M)]);
      e.handle({ type: "start", snapshot: at(58, 1000), resumed: false }, 0);
      return e;
    };

    it("a death of the same tick is said alone, and the next swing is measured from the new value", () => {
      const e = game();
      const first = e.handle({ type: "tick", snapshot: state(44, 1001, [died], true), fresh: [died] }, 1000);
      expect(first?.fr).toBe("Mort n° 3 · 58 → 44 %");
      const lines: string[] = [];
      for (let k = 2; k <= 70; k++) {   // 44 % for a minute, no other line
        const l = e.handle({ type: "tick", snapshot: state(44, 1000 + k, [died], true), fresh: [] }, 1000 * k);
        if (l) lines.push(l.fr);
      }
      expect(lines).toEqual([]);
      // 5 points up from 44 (not from 58), after the 60 s gap: said once
      const up = e.handle({ type: "tick", snapshot: state(49, 1062, [died], false), fresh: [] }, 80_000);
      expect(up?.fr).toMatch(/^49 % ▲ 5/);
      expect(e.handle({ type: "tick", snapshot: state(49, 1063, [died], false), fresh: [] }, 90_000)).toBeNull();
    });

    it("the 60 s gap runs from the death's tick", () => {
      const e = game();
      e.handle({ type: "tick", snapshot: state(44, 1001, [died], true), fresh: [died] }, 1000);
      expect(e.handle({ type: "tick", snapshot: state(50, 1030, [died], false), fresh: [] }, 10_000)).toBeNull();   // 29 s later
      expect(e.handle({ type: "tick", snapshot: state(50, 1062, [died], false), fresh: [] }, 20_000)?.fr).toMatch(/^50 % ▲ 6/);
    });

    it("an ally's death with a 5-point move still gives the swing line", () => {
      const e = game();
      const l = e.handle({ type: "tick", snapshot: state(44, 1001, [allyDied], false), fresh: [allyDied] }, 1000);
      expect(l?.fr).toMatch(/^44 % ▼ 14/);
    });

    it("a death with a move under 5 points gives only the death line", () => {
      const e = game();
      const l = e.handle({ type: "tick", snapshot: state(55, 1001, [died], true), fresh: [died] }, 1000);
      expect(l?.fr).toBe("Mort n° 3 · 58 → 55 %");
      for (let k = 2; k <= 12; k++) expect(e.handle({ type: "tick", snapshot: state(55, 1000 + k, [died], true), fresh: [] }, 1000 * k)).toBeNull();
    });
  });
});
