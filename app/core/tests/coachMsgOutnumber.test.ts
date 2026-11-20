import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { createEngine } from "../coach/engine.js";
import type { CoachContext } from "../coach/messages.js";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import { OUTNUMBER_MIN, OUTNUMBER_MIN_S, OUTNUMBER_VALID_S, outnumber, outnumberMessage } from "../coach/msgOutnumber.js";
import { snapshot } from "./coachFixture.js";

/** Joueur1..5 are ORDER (me = 0), Joueur6..10 CHAOS. `foes`: dead enemies by index with their respawnIn; `allies`: dead allies. */
function board(time: number, foes: Record<number, number>, events: LiveEvent[] = [], allies: number[] = []): GameSnapshot {
  const base = snapshot({ time, events });
  const players = base.players.map((p, i) =>
    i in foes ? { ...p, dead: true, respawnIn: foes[i] } : allies.includes(i) ? { ...p, dead: true, respawnIn: 30 } : { ...p, dead: false, respawnIn: 0 });
  return { ...base, players };
}
const kill = (id: number, victim: number | null, killer: number | null = 0): LiveEvent => ({ id, at: 1000, kind: "ChampionKill", killer, victim, assists: 0 });
const ace = (id: number, team: "ORDER" | "CHAOS"): LiveEvent => ({ id, at: 1000, kind: "Ace", team });
const ctx = (s: GameSnapshot, fresh: LiveEvent[] = []): CoachContext => ({ snapshot: s, fresh, plan: null });

beforeEach(() => setLanguage("fr"));

describe("outnumber", () => {
  it("constants", () => {
    expect([OUTNUMBER_MIN, OUTNUMBER_MIN_S, OUTNUMBER_VALID_S]).toEqual([2, 10, 5]);
  });

  it("5 v 3: the advantage lasts until the first of the two is back", () => {
    expect(outnumber(board(1000, { 5: 28.4, 6: 35 }))).toEqual({ us: 5, them: 3, seconds: 28 });
  });

  it("one enemy dead: not enough", () => {
    expect(outnumber(board(1000, { 5: 30 }))).toBeNull();
  });

  it("all five dead: until the fourth is back", () => {
    expect(outnumber(board(1000, { 5: 20, 6: 25, 7: 30, 8: 35, 9: 40 }))).toEqual({ us: 5, them: 0, seconds: 35 });
  });

  it("an ally dead narrows the gap", () => {
    expect(outnumber(board(1000, { 5: 28, 6: 35 }, [], [2]))).toBeNull();
  });

  it("a dead enemy with an unknown timer: null", () => {
    expect(outnumber(board(1000, { 5: 28, 6: 0 }))).toBeNull();
  });

  it("under 10 s left: null", () => {
    expect(outnumber(board(1000, { 5: 9, 6: 35 }))).toBeNull();
  });
});

describe("numbers advantage message (4)", () => {
  const first = board(1000, { 5: 28.4, 6: 35 }, [kill(300, 6)]);

  it("a fresh kill of enemy 6 bringing 5 v 3 is told", () => {
    const m = outnumberMessage;
    expect(m.id).toBe(4);
    const r = m.step(m.init(), ctx(first, [kill(300, 6)]));
    expect(r.pending).toHaveLength(1);
    const p = r.pending[0];
    expect(p.key).toBe("outnumber:300");
    expect(p.until).toBe(1005);
    expect(p.valid(ctx(first))).toBe(true);
    expect(p.line(ctx(first))).toEqual({ jp: "告。数的優位。", fr: "5 contre 3 pendant 28 s" });
    setLanguage("en");
    expect(p.line(ctx(first)).fr).toBe("5 vs 3 for 28 s");
    expect(r.state.last).toBe(300);
  });

  it("an Ace by our team is told, one by the enemy is not", () => {
    const s = board(1000, { 5: 20, 6: 25, 7: 30, 8: 35, 9: 40 }, [ace(301, "ORDER")]);
    const r = outnumberMessage.step(outnumberMessage.init(), ctx(s, [ace(301, "ORDER")]));
    expect(r.pending.map((p) => p.key)).toEqual(["outnumber:301"]);
    expect(r.pending[0].line(ctx(s)).fr).toBe("5 contre 0 pendant 35 s");
    const lost = outnumberMessage.step(outnumberMessage.init(), ctx(s, [ace(302, "CHAOS")]));
    expect(lost.pending).toEqual([]);
  });

  it("the line reads the moment it goes out", () => {
    const r = outnumberMessage.step(outnumberMessage.init(), ctx(first, [kill(300, 6)]));
    const later = board(1003, { 5: 25.4, 6: 32 });
    expect(r.pending[0].line(ctx(later)).fr).toBe("5 contre 3 pendant 25 s");
  });

  it("an enemy back before it goes out: not valid", () => {
    const r = outnumberMessage.step(outnumberMessage.init(), ctx(first, [kill(300, 6)]));
    expect(r.pending[0].valid(ctx(board(1004, { 6: 31 })))).toBe(false);
  });

  it("a kill on an ally says nothing", () => {
    const s = board(1000, { 5: 28.4, 6: 35 }, [kill(300, 2, 7)]);
    const r = outnumberMessage.step(outnumberMessage.init(), ctx(s, [kill(300, 2, 7)]));
    expect(r.pending).toEqual([]);
  });

  it("a kill on an unknown player counts for nobody", () => {
    const s = board(1000, { 5: 28.4, 6: 35 }, [kill(300, 42)]);
    expect(outnumberMessage.step(outnumberMessage.init(), ctx(s, [kill(300, 42)])).pending).toEqual([]);
  });

  it("a kill that leaves no advantage says nothing", () => {
    const s = board(1000, { 6: 35 }, [kill(300, 6)]);
    expect(outnumberMessage.step(outnumberMessage.init(), ctx(s, [kill(300, 6)])).pending).toEqual([]);
  });

  it("joining with enemies already dead says nothing", () => {
    const events = [kill(300, 5), kill(301, 6)];
    const e = createEngine({ defs: [outnumberMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: board(1000, { 5: 28.4, 6: 35 }, events), resumed: false }, 0);
    expect(e.handle({ type: "tick", snapshot: board(1001, { 5: 27.4, 6: 34 }, events), fresh: [] }, 1000)).toBeNull();
    expect(e.handle({ type: "tick", snapshot: board(1002, { 5: 26.4, 6: 33 }, events), fresh: [kill(301, 6)] }, 2000)).toBeNull();
  });

  it("after joining with enemies already dead, a new kill says exactly one line", () => {
    const events = [kill(300, 5), kill(301, 6)];
    const e = createEngine({ defs: [outnumberMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: board(1000, { 5: 28.4, 6: 35 }, events), resumed: false }, 0);
    const now = [...events, kill(302, 7)];
    const s = board(1001, { 5: 27.4, 6: 34, 7: 40 }, now);
    expect(e.handle({ type: "tick", snapshot: s, fresh: [kill(302, 7)] }, 1000)?.fr).toBe("5 contre 2 pendant 34 s");
    for (let i = 2; i < 12; i++) {
      expect(e.handle({ type: "tick", snapshot: board(1000 + i, { 5: 28.4 - i, 6: 35 - i, 7: 41 - i }, now), fresh: [] }, 1000 * i)).toBeNull();
    }
  });

  it("a third enemy down is a new line", () => {
    const m = outnumberMessage;
    const a = m.step(m.init(), ctx(first, [kill(300, 6)]));
    const s = board(1010, { 5: 18.4, 6: 25, 7: 30 }, [kill(300, 6), kill(301, 7)]);
    const b = m.step(a.state, ctx(s, [kill(301, 7)]));
    expect(b.pending).toHaveLength(1);
    expect(b.pending[0].key).toBe("outnumber:301");
    expect(b.pending[0].line(ctx(s)).fr).toBe("5 contre 2 pendant 25 s");
  });

  it("an event already looked at is not told twice", () => {
    const m = outnumberMessage;
    const a = m.step(m.init(), ctx(first, [kill(300, 6)]));
    expect(m.step(a.state, ctx(first, [kill(300, 6)])).pending).toEqual([]);
  });

  it("no line holds \"Joueur\" or a clock", () => {
    const r = outnumberMessage.step(outnumberMessage.init(), ctx(first, [kill(300, 6)]));
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      const l = r.pending[0].line(ctx(first));
      expect(l.fr).not.toMatch(/Joueur/);
      expect(l.fr).not.toMatch(/\d:\d\d/);
      expect(l.jp).not.toMatch(/Joueur/);
    }
  });
});
