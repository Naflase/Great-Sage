import { describe, expect, it } from "vitest";
import {
  BARON_BUFF_S, ELDER_BUFF_S, FEATURES, loadWinModel, P_MAX, P_MIN, percentOf, shippable, usableModel, weightAt,
  winFeatures, winProbability, type Calibration, type WinModel,
} from "../coach/winModel.js";
import { WIN_WEIGHTS } from "../coach/winWeights.js";
import type { GameSnapshot, LiveEvent, SnapshotPlayer, Team } from "../coach/liveData.js";
import { player, snapshot } from "./coachFixture.js";
import { at, goldModel, PLACEHOLDER_FILE, placeholderModel } from "./coachWinFixture.js";

const M = placeholderModel();
const fx = snapshot();
const f = (s: GameSnapshot, name: (typeof FEATURES)[number]): number => winFeatures(s)[FEATURES.indexOf(name)];
const garens = (): SnapshotPlayer[] =>
  Array.from({ length: 10 }, (_, i) => player({ team: i < 5 ? "ORDER" : "CHAOS", champion: "Garen" }));
const even = (time: number, me = 0): GameSnapshot => snapshot({ time, me, opponent: null, players: garens(), events: [] });
const withLead = (time: number, lead: number): GameSnapshot => {
  const s = even(time);
  const i = lead >= 0 ? 0 : 5;
  s.players[i] = { ...s.players[i], items: [], itemValue: s.players[i].itemValue + Math.abs(lead) };
  return s;
};
const kill = (kind: "BaronKill", t: number, team: Team): LiveEvent => ({ id: 0, at: t, kind, team, stolen: false });
const elder = (t: number, team: Team): LiveEvent => ({ id: 0, at: t, kind: "DragonKill", dragon: "Elder", team, stolen: false });
const clone = (): any => structuredClone(PLACEHOLDER_FILE);
const passing = (): Calibration => ({
  games: 400, rows: 20_000, logLoss: 0.55, brier: 0.19, ece: 0.02, early: 0.04, late: 0.75,
  buckets: [{ from: 0, to: 600, n: 4000, ece: 0.02, accuracy: 0.6 }, { from: 600, to: null, n: 16_000, ece: 0.03, accuracy: 0.72 }],
});

describe("winFeatures", () => {
  it("the fixture's features", () => {
    expect(winFeatures(fx)).toEqual([1, 0.2, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, -1, 1]);
  });

  it("CHAOS sees the same game negated", () => {
    const order = winFeatures(fx);
    expect(winFeatures(snapshot({ me: 5 })).every((v, i) => v + order[i] === 0)).toBe(true);
  });

  it("buffs expire", () => {
    const baron = [kill("BaronKill", 1530, "ORDER")];
    expect(f(snapshot({ time: 1530 + BARON_BUFF_S - 1, events: baron }), "baronBuff")).toBe(1);
    expect(f(snapshot({ time: 1530 + BARON_BUFF_S, events: baron }), "baronBuff")).toBe(0);
    expect(f(snapshot({ time: 1709, events: baron, me: 5 }), "baronBuff")).toBe(-1);
    const el = [elder(1530, "ORDER")];
    expect(f(snapshot({ time: 1530 + ELDER_BUFF_S - 1, events: el }), "elderBuff")).toBe(1);
    expect(f(snapshot({ time: 1680, events: el }), "elderBuff")).toBe(0);
    expect(f(snapshot({ time: 1500, events: baron }), "baronBuff")).toBe(0);
    expect(f(snapshot({ time: 1500, events: el }), "elderBuff")).toBe(0);
  });

  it("odd snapshots give finite features", () => {
    const players = snapshot().players.map((p, i) => ({ ...p, items: [], itemValue: 0, champion: i === 2 ? "Zzz" : p.champion }));
    const events: LiveEvent[] = Array.from({ length: 2000 }, (_, i): LiveEvent =>
      i % 2 === 0 ? { id: i, at: 1020, kind: "HordeKill", team: i % 4 === 0 ? "ORDER" : null, stolen: false }
        : { id: i, at: 1020, kind: "ChampionKill", killer: null, victim: null, assists: 0 });
    const s = snapshot({ time: 1020, players, events, opponent: null });
    expect(winFeatures(s).every(Number.isFinite)).toBe(true);
    expect(winFeatures(s)).toHaveLength(FEATURES.length);
    // Ahri (index 2) became "Zzz": ORDER keeps Garen, LeeSin, Thresh in front and Jinx as carry; ap: Thresh only.
    expect(f(s, "front")).toBe(0);
    expect(f(s, "carry")).toBe(-1);
    expect(f(s, "mixed")).toBe(0);
    expect(f(s, "gold")).toBe(0);
  });
});

describe("the formula", () => {
  it("matches the written weights", () => {
    expect(winProbability(M, fx)).toBeCloseTo(0.5866, 4);
    expect(percentOf(M, fx)).toBe(59);
    expect(winProbability(M, snapshot({ time: 900 }))).toBeCloseTo(0.5842, 4);
    expect(winProbability(M, snapshot({ me: 5 })) + winProbability(M, fx)).toBeCloseTo(1, 12);
  });

  it("an even game at 0:00 is close to 50 %", () => {
    expect(percentOf(M, even(0))).toBe(51);
    expect(percentOf(M, even(0, 5))).toBe(49);
  });

  it("clamped", () => {
    expect(winProbability(M, withLead(3000, 60_000))).toBe(P_MAX);
    expect(winProbability(M, withLead(3000, -60_000))).toBe(P_MIN);
    expect(P_MAX).toBe(0.99);
    expect(P_MIN).toBe(0.01);
  });

  it("weightAt", () => {
    expect(weightAt([0, 1], [0, 600], -5)).toBe(0);
    expect(weightAt([0, 1], [0, 600], 300)).toBe(0.5);
    expect(weightAt([0, 1], [0, 600], 900)).toBe(1);
    expect(weightAt([0, 2, 4], [0, 600, 1200], 600)).toBe(2);
  });
});

describe("the shipped file", () => {
  it("loads", () => {
    const m = loadWinModel(WIN_WEIGHTS);
    expect(m).not.toBeNull();
    expect(m!.rows).toHaveLength(17);
    for (const row of m!.rows) expect(row).toHaveLength(m!.knots.length);
    expect(usableModel(m, { allowPlaceholder: true })).not.toBeNull();
    if ((WIN_WEIGHTS as { placeholder: boolean }).placeholder) expect(usableModel(m, { allowPlaceholder: false })).toBeNull();
  });

  it("properties that survive training", () => {
    const m = loadWinModel(WIN_WEIGHTS)!;
    const p0 = winProbability(m, even(0));
    expect(p0).toBeGreaterThanOrEqual(0.44);
    expect(p0).toBeLessThanOrEqual(0.56);
    const ahead = winProbability(m, withLead(1200, 3000));
    const level = winProbability(m, even(1200));
    const behind = winProbability(m, withLead(1200, -3000));
    expect(ahead).toBeGreaterThan(level);
    expect(level).toBeGreaterThan(behind);
    for (const p of [p0, ahead, level, behind, winProbability(m, fx)]) {
      expect(p).toBeGreaterThanOrEqual(0.01);
      expect(p).toBeLessThanOrEqual(0.99);
    }
  });

  it("holds no player data", () => {
    expect(JSON.stringify(WIN_WEIGHTS)).not.toMatch(/puuid|riotId|summonerName|gameName|tagLine|#/i);
  });
});

describe("the loader", () => {
  it("refuses", () => {
    const bad: unknown[] = [];
    const edit = (fn: (x: any) => void) => { const x = clone(); fn(x); bad.push(x); };
    edit((x) => { x.v = 2; });
    edit((x) => { x.weights.gold[2] = NaN; });
    edit((x) => { x.weights.kills[0] = 11; });
    edit((x) => { [x.features[0], x.features[1]] = [x.features[1], x.features[0]]; });
    edit((x) => { delete x.weights.mixed; });
    const proto = JSON.parse(JSON.stringify(PLACEHOLDER_FILE).replace('"weights":{', '"weights":{"__proto__":[0,0,0,0,0],'));
    expect(Object.keys(proto.weights)).toContain("__proto__");
    bad.push(proto);
    edit((x) => { x.knots = [0, 600, 600, 1800, 2400]; });
    edit((x) => { x.knots = [60, 600, 1200, 1800, 2400]; });
    edit((x) => { x.weights.side = [0.04, 0.04, 0.04, 0.04]; });
    edit((x) => { x.placeholder = false; x.calibration = null; });
    edit((x) => { x.placeholder = false; x.calibration = { ...passing(), ece: 0.04 }; });
    edit((x) => { x.meta.tier = "<b>"; });
    bad.push(null, [], "x");
    for (const raw of bad) {
      expect(() => loadWinModel(raw)).not.toThrow();
      expect(loadWinModel(raw)).toBeNull();
    }
  });

  it("a trained file that passes loads as trained", () => {
    const x = clone();
    x.placeholder = false;
    x.calibration = passing();
    const m = loadWinModel(x) as WinModel;
    expect(m).not.toBeNull();
    expect(m.placeholder).toBe(false);
    expect(usableModel(m, { allowPlaceholder: false })).not.toBeNull();
  });

  it("usableModel", () => {
    expect(usableModel(null, { allowPlaceholder: true })).toBeNull();
    expect(usableModel(M, { allowPlaceholder: false })).toBeNull();
    expect(usableModel(M, { allowPlaceholder: true })).toBe(M);
  });
});

describe("shippable", () => {
  it("passes the base, fails each threshold alone", () => {
    expect(shippable(passing())).toBe(true);
    expect(shippable({ ...passing(), games: 299 })).toBe(false);
    expect(shippable({ ...passing(), logLoss: 0.693 })).toBe(false);
    expect(shippable({ ...passing(), ece: 0.031 })).toBe(false);
    const bucket = (n: number, ece: number) => ({ ...passing(), buckets: [...passing().buckets, { from: 1200, to: 1800, n, ece, accuracy: 0.7 }] });
    expect(shippable(bucket(250, 0.051))).toBe(false);
    expect(shippable(bucket(150, 0.2))).toBe(true);
    expect(shippable({ ...passing(), early: 0.061 })).toBe(false);
    expect(shippable({ ...passing(), late: 0.699 })).toBe(false);
  });
});

describe("the test fixture", () => {
  it("goldModel and at() agree", () => {
    for (const pct of [3, 50, 62, 97]) expect(percentOf(goldModel(), at(pct, 1000))).toBe(pct);
  });
});
