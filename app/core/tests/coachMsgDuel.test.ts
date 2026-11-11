import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { CS_CAPS, duelMessage, GOLD_CAPS } from "../coach/msgDuel.js";
import { createEngine } from "../coach/engine.js";
import type { CoachContext } from "../coach/messages.js";
import type { GameSnapshot, SnapshotPlayer } from "../coach/liveData.js";
import { snapshot } from "./coachFixture.js";

/** Me (index 0) against the opponent (index 5), with the fields under test overridden. */
function duel(me: Partial<SnapshotPlayer>, opp: Partial<SnapshotPlayer>, over: Partial<GameSnapshot> = {}): GameSnapshot {
  const s = snapshot({ time: 800, events: [], ...over });
  s.players = s.players.map((p, i) => (i === s.me ? { ...p, ...me } : i === s.opponent ? { ...p, ...opp } : p));
  return s;
}
const ctx = (snap: GameSnapshot): CoachContext => ({ snapshot: snap, fresh: [], plan: null });
const base = { itemValue: 1000, cs: 50, level: 5 };
const gap = (d: number, o: Partial<SnapshotPlayer> = {}) => duel({ ...base, itemValue: 1000 + d, ...o }, { ...base });
const fr = (snap: GameSnapshot, p: { line(c: CoachContext): { fr: string } }) => p.line(ctx(snap)).fr;

beforeEach(() => setLanguage("fr"));

describe("duel message (6)", () => {
  it("constants", () => {
    expect(GOLD_CAPS).toEqual([400, 1000, 2000]);
    expect(CS_CAPS).toEqual([15, 30]);
  });
  it("no opponent: silent", () => {
    const s = duel({ ...base, itemValue: 5000 }, {}, { opponent: null });
    expect(duelMessage.step(duelMessage.init(), ctx(s)).pending).toEqual([]);
  });
  it("+400 once the item gap reaches 400, nothing at 399", () => {
    expect(duelMessage.step(duelMessage.init(), ctx(gap(399))).pending).toEqual([]);
    const s = gap(400);
    const r = duelMessage.step(duelMessage.init(), ctx(s));
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].key).toBe("gold:+:400");
    expect(r.pending[0].until).toBe(830);
    expect(fr(s, r.pending[0])).toBe("+400 d'or en objets sur Darius");
    expect(duelMessage.step(r.state, ctx(s)).pending).toEqual([]);
  });
  it("jumping from 0 to 1100 tells 1000 only, and 400 is never told later", () => {
    const r = duelMessage.step(duelMessage.init(), ctx(gap(1100)));
    expect(r.pending.map((p) => p.key)).toEqual(["gold:+:1000"]);
    expect(duelMessage.step(r.state, ctx(gap(1100))).pending).toEqual([]);
    expect(duelMessage.step(r.state, ctx(gap(500))).pending).toEqual([]);
  });
  it("behind reads −400 d'or en objets face à Darius", () => {
    const s = gap(-400);
    const [p] = duelMessage.step(duelMessage.init(), ctx(s)).pending;
    expect(p.key).toBe("gold:-:400");
    expect(fr(s, p)).toBe("−400 d'or en objets face à Darius");
    expect(p.line(ctx(s)).jp).toBe("告。相手より劣勢です。");
  });
  it("a gap that closes during the wait is not said", () => {
    const [p] = duelMessage.step(duelMessage.init(), ctx(gap(400))).pending;
    expect(p.valid(ctx(gap(400)))).toBe(true);
    expect(p.valid(ctx(gap(399)))).toBe(false);
    expect(p.valid(ctx(gap(-400)))).toBe(false);
  });
  it("+15 sbires at 15, not at 14", () => {
    const at = (d: number) => duel({ ...base, cs: 50 + d }, { ...base });
    expect(duelMessage.step(duelMessage.init(), ctx(at(14))).pending).toEqual([]);
    const [p] = duelMessage.step(duelMessage.init(), ctx(at(15))).pending;
    expect(p.key).toBe("cs:+:15");
    expect(fr(at(15), p)).toBe("+15 sbires sur Darius");
    const [q] = duelMessage.step(duelMessage.init(), ctx(at(-31))).pending;
    expect(q.key).toBe("cs:-:30");
    expect(fr(at(-31), q)).toBe("−30 sbires face à Darius");
  });
  it("level 6 first, both ways", () => {
    const a = duel({ ...base, level: 6 }, { ...base, level: 5 });
    const [p] = duelMessage.step(duelMessage.init(), ctx(a)).pending;
    expect(p.key).toBe("six");
    expect(fr(a, p)).toBe("Niveau 6 avant Darius");
    const b = duel({ ...base, level: 5 }, { ...base, level: 6 });
    const [q] = duelMessage.step(duelMessage.init(), ctx(b)).pending;
    expect(fr(b, q)).toBe("Darius niveau 6 avant toi");
    expect(duelMessage.step(duelMessage.step(duelMessage.init(), ctx(a)).state, ctx(a)).pending).toEqual([]);
  });
  it("both at 6 on one tick: nothing", () => {
    const s = duel({ ...base, level: 6 }, { ...base, level: 6 });
    const r = duelMessage.step(duelMessage.init(), ctx(s));
    expect(r.pending).toEqual([]);
    expect(duelMessage.step(r.state, ctx(duel({ ...base, level: 6 }, { ...base, level: 5 }))).pending).toEqual([]);
  });
  it("a refused champion name reads sur l'adversaire direct", () => {
    const s = duel({ ...base, itemValue: 1400 }, { ...base, championName: null });
    expect(fr(s, duelMessage.step(duelMessage.init(), ctx(s)).pending[0])).toBe("+400 d'or en objets sur l'adversaire direct");
  });
  it("joining late tells no cap already crossed", () => {
    const e = createEngine({ defs: [duelMessage], enabled: () => true, plan: () => null });
    const s = duel({ ...base, itemValue: 2500, cs: 90, level: 8 }, { ...base });
    e.handle({ type: "start", snapshot: s, resumed: true }, 0);
    for (let i = 1; i < 20; i++) expect(e.handle({ type: "tick", snapshot: { ...s, time: 800 + i }, fresh: [] }, i * 10_000)).toBeNull();
    const more = duel({ ...base, itemValue: 2900, cs: 90, level: 8 }, { ...base });
    expect(e.handle({ type: "tick", snapshot: more, fresh: [] }, 300_000)).toBeNull();
  });
  it("no line holds the raw gold, the raw cs or a player name", () => {
    const s = duel({ ...base, itemValue: 5400, cs: 120, level: 7 }, { ...base, itemValue: 3300, cs: 91 });
    const r = duelMessage.step(duelMessage.init(), ctx(s));
    expect(r.pending.length).toBe(3);
    for (const p of r.pending) expect(fr(s, p)).not.toMatch(/5400|5 400|3300|3 300|120|91|Joueur|#TEST/);
  });
});
