import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { createEngine } from "../coach/engine.js";
import type { CoachContext, MessageDef } from "../coach/messages.js";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import type { CoachEvent } from "../coach/session.js";
import type { CoachFunction } from "../coach/settings.js";
import { DEATH_VALID_S, SWING_GAP_S, SWING_POINTS, SWING_VALID_S, deathMessage, swingMessage } from "../coach/msgWin.js";
import { percentOf } from "../coach/winModel.js";
import { snapshot } from "./coachFixture.js";
import { at, goldModel, placeholderModel } from "./coachWinFixture.js";

const baron = (atS: number): LiveEvent => ({ id: 100, at: atS, kind: "BaronKill", team: "ORDER", stolen: false });
const ctx = (s: GameSnapshot, fresh: LiveEvent[] = []): CoachContext => ({ snapshot: s, fresh, plan: null });
/** The fixture at `time`; `extra` events are added to its own (a dragon, kills, a turret, all before 600 s). */
const withTime = (time: number, extra: LiveEvent[] = []) => snapshot({ time, events: [...snapshot().events, ...extra] });

beforeEach(() => setLanguage("fr"));

describe("swing message (2)", () => {
  it("constants", () => {
    expect([SWING_POINTS, SWING_GAP_S, SWING_VALID_S, DEATH_VALID_S]).toEqual([5, 60, 20, 15]);
  });

  it("primes on the first step, then a Baron moves 58 to 75", () => {
    const m = swingMessage(placeholderModel());
    expect(percentOf(placeholderModel(), withTime(1500))).toBe(58);
    const a = m.step(m.init(), ctx(withTime(1500)));
    expect(a.pending).toEqual([]);
    expect(a.state).toEqual({ ref: 58, refAt: 1500, lastAt: -Infinity, n: 0 });
    const s = withTime(1540, [baron(1530)]);
    const b = m.step(a.state, ctx(s));
    expect(b.pending).toHaveLength(1);
    expect(b.pending[0].key).toBe("swing:1");
    expect(b.pending[0].until).toBe(1560);
    expect(b.pending[0].line(ctx(s))).toEqual({ jp: "告。勝率上昇。", fr: "75 % ▲ 17 · Baron pris" });
    setLanguage("en");
    expect(b.pending[0].line(ctx(s)).fr).toBe("75% ▲ 17 · Baron taken");
    expect(b.state).toEqual({ ref: 75, refAt: 1540, lastAt: 1540, n: 1 });
  });

  it("falls back to 60 once the buff is gone: a bare line", () => {
    const m = swingMessage(placeholderModel());
    let r = m.step(m.init(), ctx(withTime(1500)));
    r = m.step(r.state, ctx(withTime(1540, [baron(1530)])));
    const s = withTime(1711, [baron(1530)]);
    r = m.step(r.state, ctx(s));
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].key).toBe("swing:2");
    expect(r.pending[0].line(ctx(s))).toEqual({ jp: "告。勝率低下。", fr: "60 % ▼ 15" });
  });

  it("jitter around the threshold says nothing", () => {
    const m = swingMessage(goldModel());
    let r = m.step(m.init(), ctx(at(58, 1000)));
    for (const [p, t] of [[62, 1010], [59, 1020], [62, 1030]] as const) {
      r = m.step(r.state, ctx(at(p, t)));
      expect(r.pending).toEqual([]);
    }
  });

  it("one line per move", () => {
    const m = swingMessage(goldModel());
    let r = m.step(m.init(), ctx(at(58, 1000)));
    r = m.step(r.state, ctx(at(64, 1010)));
    expect(r.pending[0].line(ctx(at(64, 1010))).fr).toBe("64 % ▲ 6");
    r = m.step(r.state, ctx(at(66, 1100)));
    expect(r.pending).toEqual([]);
  });

  it("never two within 60 s", () => {
    const m = swingMessage(goldModel());
    let r = m.step(m.init(), ctx(at(64, 900)));
    r = m.step(r.state, ctx(at(58, 1000)));
    expect(r.pending).toHaveLength(1);
    r = m.step(r.state, ctx(at(64, 1030)));
    expect(r.pending).toEqual([]);
    r = m.step(r.state, ctx(at(64, 1060)));
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].line(ctx(at(64, 1060))).fr).toBe("64 % ▲ 6");
  });

  it("told at 1000, then 58 at 1030 says nothing and 58 at 1061 gives 58 ▼ 6", () => {
    const m = swingMessage(goldModel());
    let r = m.step(m.init(), ctx(at(58, 900)));
    r = m.step(r.state, ctx(at(64, 1000)));
    expect(r.pending).toHaveLength(1);
    r = m.step(r.state, ctx(at(58, 1030)));
    expect(r.pending).toEqual([]);
    r = m.step(r.state, ctx(at(58, 1061)));
    expect(r.pending[0].line(ctx(at(58, 1061))).fr).toBe("58 % ▼ 6");
  });

  it("is no longer true when it goes out", () => {
    const m = swingMessage(goldModel());
    let r = m.step(m.init(), ctx(at(58, 900)));
    r = m.step(r.state, ctx(at(64, 1000)));
    const p = r.pending[0];
    expect(p.valid(ctx(at(64, 1005)))).toBe(true);
    expect(p.valid(ctx(at(60, 1005)))).toBe(false);
    expect(p.valid(ctx(at(50, 1005)))).toBe(false);   // the other side
  });

  type Body = LiveEvent extends infer E ? (E extends unknown ? Omit<E, "id"> : never) : never;
  const ev = (e: Body): LiveEvent => ({ ...e, id: 300 }) as LiveEvent;
  const lineAt = (from: number, to: number, events: LiveEvent[], time = 1010): string => {
    const m = swingMessage(goldModel());
    const r = m.step(m.step(m.init(), ctx(at(from, 1000))).state, ctx(at(to, time, events)));
    return r.pending[0].line(ctx(at(to, time, events))).fr;
  };
  const enemyBaron = ev({ at: 1005, kind: "BaronKill", team: "CHAOS", stolen: false });
  const ourBaron = ev({ at: 1005, kind: "BaronKill", team: "ORDER", stolen: false });
  const ourDragon = ev({ at: 1006, kind: "DragonKill", dragon: "Fire", team: "ORDER", stolen: false });

  it("an up move names a cause of ours: an enemy Baron and our dragon give « Dragon pris »", () => {
    expect(lineAt(58, 64, [enemyBaron, ourDragon])).toBe("64 % ▲ 6 · Dragon pris");
  });
  it("a down move with only our Baron in the window gives the bare line", () => {
    expect(lineAt(64, 58, [ourBaron])).toBe("58 % ▼ 6");
  });
  it("a down move with an enemy Baron names « Baron adverse »", () => {
    expect(lineAt(64, 58, [ourBaron, enemyBaron])).toBe("58 % ▼ 6 · Baron adverse");
  });

  it("the line is built when it goes out: p, d and the cause come from that moment", () => {
    const m = swingMessage(goldModel());
    const r = m.step(m.step(m.init(), ctx(at(58, 1000))).state, ctx(at(64, 1010)));
    expect(r.pending[0].line(ctx(at(64, 1010))).fr).toBe("64 % ▲ 6");
    const later = at(66, 1015, [ev({ at: 1012, kind: "BaronKill", team: "ORDER", stolen: false })]);
    expect(r.pending[0].line(ctx(later)).fr).toBe("66 % ▲ 8 · Baron pris");
  });

  it("a swing line with a cause holds no player name, clock or raw gold, in both languages", () => {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      const line = lineAt(58, 64, [ourBaron]);
      expect(line).toContain(lang === "fr" ? "Baron pris" : "Baron taken");   // the cause is there: not a bare line
      expect(line).not.toMatch(/Joueur|\d:\d\d|1234/);
    }
  });
});

describe("death message (3)", () => {
  const killOf = (victim: number): LiveEvent[] => [
    { id: 200, at: 900, kind: "ChampionKill", killer: 5, victim, assists: 0 },
    { id: 201, at: 900, kind: "TurretKilled", side: "ORDER", by: 5 },   // Turret_T1_L_03_A
  ];
  /** Joueur1 (me) dead with `deaths`, one more kill for a CHAOS player. */
  const dead = (time: number, deaths: number, victim: number): GameSnapshot => {
    const base = withTime(time, killOf(victim));
    const players = base.players.map((p, i) => (i === base.me ? { ...p, dead: true, respawnIn: 20, deaths } : i === 5 ? { ...p, kills: p.kills + 1 } : p));
    return { ...base, players };
  };

  it("says the death with the percentage before and after", () => {
    const model = placeholderModel();
    const m = deathMessage(model);
    let r = m.step(m.init(), ctx(withTime(900)));
    expect(r.state.last).toBe(percentOf(model, withTime(900)));
    expect(r.pending).toEqual([]);
    const s = dead(901, 3, 0);
    expect(percentOf(model, s)).toBe(54);
    r = m.step(r.state, ctx(s, killOf(0)));
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].key).toBe("death:3");
    expect(r.pending[0].until).toBe(916);
    expect(r.pending[0].valid(ctx(s))).toBe(true);
    expect(r.pending[0].line(ctx(s))).toEqual({ jp: "告。戦闘不能。", fr: "Mort n° 3 · 58 → 54 %" });
    setLanguage("en");
    expect(r.pending[0].line(ctx(s)).fr).toBe("Death #3 · 58 → 54%");
  });

  it("without a previous percentage (the first step) a fresh death says nothing", () => {
    const m = deathMessage(placeholderModel());
    expect(m.step(m.init(), ctx(dead(901, 3, 0), killOf(0))).pending).toEqual([]);
  });

  it("an ally's death says nothing", () => {
    const m = deathMessage(placeholderModel());
    let r = m.step(m.init(), ctx(withTime(900)));
    r = m.step(r.state, ctx(dead(901, 3, 2), killOf(2)));
    expect(r.pending).toEqual([]);
  });

  it("the same death in a later tick (not fresh) says nothing", () => {
    const m = deathMessage(placeholderModel());
    let r = m.step(m.init(), ctx(withTime(900)));
    r = m.step(r.state, ctx(dead(901, 3, 0), killOf(0)));
    r = m.step(r.state, ctx(dead(902, 3, 0), []));
    expect(r.pending).toEqual([]);
  });

  it("no line holds a player name, a clock or the raw gold", () => {
    const m = deathMessage(placeholderModel());
    let r = m.step(m.init(), ctx(withTime(900)));
    const s = dead(901, 3, 0);
    r = m.step(r.state, ctx(s, killOf(0)));
    const line = r.pending[0].line(ctx(s)).fr;
    expect(line).not.toMatch(/Joueur|\d:\d\d|1234/);
  });
});

describe("through the engine", () => {
  const M = placeholderModel();
  const start = (s: GameSnapshot): CoachEvent => ({ type: "start", snapshot: s, resumed: false });
  const tick = (s: GameSnapshot, fresh: LiveEvent[] = []): CoachEvent => ({ type: "tick", snapshot: s, fresh });

  it("joining at 25:00 after a Baron says nothing", () => {
    const e = createEngine({ defs: [swingMessage(M), deathMessage(M)], enabled: () => true, plan: () => null });
    const s = withTime(1500, [baron(1480)]);
    e.handle(start(s), 0);
    expect(e.handle(tick(s), 1000)).toBeNull();
    expect(e.handle(tick(withTime(1505, [baron(1480)])), 6000)).toBeNull();
  });

  it("joining while dead says nothing", () => {
    const e = createEngine({ defs: [swingMessage(M), deathMessage(M)], enabled: () => true, plan: () => null });
    const alive = withTime(900);
    const base = { ...alive, players: alive.players.map((p, i) => (i === alive.me ? { ...p, dead: true, respawnIn: 30, deaths: 3 } : p)) };
    e.handle(start(base), 0);
    expect(e.handle(tick(base), 1000)).toBeNull();
    expect(e.handle(tick({ ...base, time: 905 }), 6000)).toBeNull();
  });

  it("a Baron moves the percentage: one line through the engine, then silence", () => {
    const e = createEngine({ defs: [swingMessage(M), deathMessage(M)], enabled: () => true, plan: () => null });
    e.handle(start(withTime(1500)), 0);
    const line = e.handle(tick(withTime(1540, [baron(1530)]), [baron(1530)]), 1000);
    expect(line).toEqual({ jp: "告。勝率上昇。", fr: "75 % ▲ 17 · Baron pris" });
    expect(e.handle(tick(withTime(1545, [baron(1530)])), 10_000)).toBeNull();
  });

  /** A def of message 1 that says "busy" on the first tick, to hold the swing back. */
  const busy: MessageDef<number> = {
    id: 1, init: () => 0,
    step: (n, c) => ({ state: n + 1, pending: n === 1 ? [{ key: "busy", until: 99_999, valid: () => true, line: () => ({ jp: "告。", fr: "busy" }) }] : [] }),
  };

  it("a swing that expires behind another line is never said, and the next needs a new 5-point move from the untold value", () => {
    const G = goldModel();
    const e = createEngine({ defs: [busy, swingMessage(G)], enabled: () => true, plan: () => null });
    e.handle(start(at(58, 1000)), 0);
    expect(e.handle(tick(at(64, 1010)), 1000)?.fr).toBe("busy");
    expect(e.handle(tick(at(64, 1020)), 2000)).toBeNull();
    expect(e.handle(tick(at(64, 1031)), 6000)).toBeNull();      // until 1030 passed: dropped
    expect(e.handle(tick(at(66, 1100)), 7000)).toBeNull();      // only +2 from the untold 64
    expect(e.handle(tick(at(70, 1200)), 8000)?.fr).toBe("70 % ▲ 6");
  });

  it("a swing no longer valid when its turn comes (58 → 64 → 60) is not said, and ref stays at 64", () => {
    const G = goldModel();
    const m = swingMessage(G);
    const first = m.step(m.step(m.init(), ctx(at(58, 1000))).state, ctx(at(64, 1010)));
    expect(first.state.ref).toBe(64);
    expect(m.step(first.state, ctx(at(60, 1020))).state.ref).toBe(64);
    const e = createEngine({ defs: [busy, swingMessage(G)], enabled: () => true, plan: () => null });
    e.handle(start(at(58, 1000)), 0);
    expect(e.handle(tick(at(64, 1010)), 1000)?.fr).toBe("busy");
    expect(e.handle(tick(at(60, 1020)), 6000)).toBeNull();      // its turn (the busy line is over) and still before 1030: no longer true
    expect(e.handle(tick(at(60, 1100)), 7000)).toBeNull();      // 4 from 64: nothing
    expect(e.handle(tick(at(58, 1200)), 8000)?.fr).toBe("58 % ▼ 6");   // 6 from 64: ref was left at 64
  });

  describe("a death while the function is off", () => {
    const died: LiveEvent = { id: 400, at: 1010, kind: "ChampionKill", killer: 5, victim: 0, assists: 0 };
    const deadAt = (time: number): GameSnapshot => {
      const s = at(58, time, [died]);
      return { ...s, players: s.players.map((p, i) => (i === s.me ? { ...p, dead: true, respawnIn: 20, deaths: 3 } : p)) };
    };
    const make = (on: () => boolean) => createEngine({
      defs: [swingMessage(goldModel()), deathMessage(goldModel())], enabled: (f: CoachFunction) => f !== "pourcentage" || on(), plan: () => null,
    });
    it("is said when the function is on", () => {
      const e = make(() => true);
      e.handle(start(at(58, 1000)), 0);
      expect(e.handle(tick(deadAt(1010), [died]), 1000)?.fr).toBe("Mort n° 3 · 58 → 58 %");
    });
    it("is not said, and not replayed when the function is switched on", () => {
      let on = false;
      const e = make(() => on);
      e.handle(start(at(58, 1000)), 0);
      expect(e.handle(tick(deadAt(1010), [died]), 1000)).toBeNull();
      on = true;
      expect(e.handle(tick(deadAt(1015)), 6000)).toBeNull();
      expect(e.handle(tick(deadAt(1020)), 12_000)).toBeNull();
    });
  });

  it("the function off says nothing, and switching it on replays nothing", () => {
    let on = false;
    const enabled = (f: CoachFunction) => f !== "pourcentage" || on;
    const e = createEngine({ defs: [swingMessage(goldModel()), deathMessage(goldModel())], enabled, plan: () => null });
    e.handle(start(at(58, 1000)), 0);
    expect(e.handle(tick(at(58, 1010)), 1000)).toBeNull();
    expect(e.handle(tick(at(75, 1020)), 6000)).toBeNull();
    expect(e.handle(tick(at(75, 1030)), 12_000)).toBeNull();
    on = true;
    expect(e.handle(tick(at(75, 1040)), 18_000)).toBeNull();
  });

});
