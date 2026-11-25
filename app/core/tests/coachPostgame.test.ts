import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import type { GameSnapshot, SnapshotItem, SnapshotPlayer } from "../coach/liveData.js";
import type { MatchPlan } from "../coach/messages.js";
import type { CoachEvent } from "../coach/session.js";
import {
  CS_GAP, EARLY_DEATHS, EARLY_S, EARLY_WINDOW_S, KP_MIN, KP_MIN_KILLS, LESSONS_MAX, LESSON_ORDER, REPORT_MIN_S, SEEN_MAX,
  VISION_MIN, VISION_MIN_SUPPORT, lessonsOf, perMinute, planFor, pointsRow, stepFollow, unjudgedOf,
  type Follow, type GameFacts,
} from "../coach/postgame.js";
import { FACTS_2001, snapshot } from "./coachFixture.js";

afterEach(() => setLanguage("fr"));

/** Seeded generator, deterministic across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(24);

/** Poll times after `from`, ending exactly at `to`, each 1.0 to 1.3 s after the previous one (never regular). */
function walk(from: number, to: number): number[] {
  const out: number[] = [];
  let t = from;
  while (to - t > 5.63) { t += 1 + 0.3 * rand(); out.push(t); }
  const rest = to - t, n = Math.ceil(rest / 1.3);
  for (let i = 1; i <= n; i++) out.push(i === n ? to : t + (rest * i) / n);
  out.forEach((x, i) => {
    const step = x - (i === 0 ? from : out[i - 1]);
    if (step < 1 - 1e-9 || step > 1.3 + 1e-9) throw new Error(`walk: a step of ${step} s`);
  });
  return out;
}

const BASE = snapshot();
const ME = BASE.players[BASE.me];
const TRINITY: SnapshotItem = { id: 3078, price: 3333, count: 1 };
const CLEAVER: SnapshotItem = { id: 3071, price: 3000, count: 1 };

/** The fixture game at `time`, the active player changed by `over`. */
function at(time: number, over: Partial<SnapshotPlayer> = {}): GameSnapshot {
  return { ...BASE, time, players: BASE.players.map((p, i) => (i === BASE.me ? { ...p, ...over } : p)) };
}
const start = (s: GameSnapshot, resumed = s.time >= 90): CoachEvent => ({ type: "start", snapshot: s, resumed });
const tick = (s: GameSnapshot): CoachEvent => ({ type: "tick", snapshot: s, fresh: [] });
const end = (time: number, result: "Win" | "Lose" | null = "Win"): CoachEvent => ({ type: "end", result, last: at(time) });

function run(events: CoachEvent[]): { state: Follow | null; facts: GameFacts | null | undefined; factsSteps: number } {
  let state: Follow | null = null, facts: GameFacts | null | undefined, factsSteps = 0;
  for (const e of events) {
    const r = stepFollow(state, e);
    state = r.state;
    if ("facts" in r) { facts = r.facts; factsSteps++; }
  }
  return { state, facts, factsSteps };
}

// The followed game: Trinité first owned at 14:10, sold at 15:00, bought again at 17:00;
// deaths 2 at 14:59.2, 3 at 15:00.4, 4 at 15:30.
const owned = (t: number): boolean => (850 <= t && t < 900) || t >= 1020;
const deathsAt = (t: number): number => (t >= 930 ? 4 : t >= 900.4 ? 3 : t >= 899.2 ? 2 : 1);
const poll = (t: number): GameSnapshot => at(t, { deaths: deathsAt(t), items: owned(t) ? [...ME.items, TRINITY] : ME.items });
const ticks = (times: number[]): CoachEvent[] => times.map((t) => tick(poll(t)));

describe("the constants", () => {
  it("hold the plan's starting values", () => {
    expect({ REPORT_MIN_S, EARLY_S, EARLY_WINDOW_S, SEEN_MAX, EARLY_DEATHS, CS_GAP, VISION_MIN, VISION_MIN_SUPPORT, KP_MIN, KP_MIN_KILLS, LESSONS_MAX })
      .toEqual({ REPORT_MIN_S: 300, EARLY_S: 900, EARLY_WINDOW_S: 60, SEEN_MAX: 40, EARLY_DEATHS: 3, CS_GAP: 0.5, VISION_MIN: 0.5, VISION_MIN_SUPPORT: 1.5, KP_MIN: 0.35, KP_MIN_KILLS: 10, LESSONS_MAX: 3 });
    expect(LESSON_ORDER).toEqual(["deaths", "cs", "vision", "kp"]);
  });
});

describe("stepFollow", () => {
  it("a game followed from 0:30 to its end", () => {
    const events = [
      start(poll(30)),
      ...ticks([...walk(30, 850), ...walk(850, 899.2), ...walk(899.2, 900.4), ...walk(900.4, 1020), ...walk(1020, 1199.8)]),
      end(1201),
    ];
    const r = run(events);
    expect(r.factsSteps).toBe(1);
    expect(r.state).toBeNull();
    expect(r.facts).toEqual({
      ...FACTS_2001, deathsEarly: 3,
      seen: [{ id: 1055, price: 450, minute: 0 }, { id: 2003, price: 50, minute: 0 }, { id: 3078, price: 3333, minute: 14 }],
    });
  });

  it("a start while following resets deathsEarly and seen: nothing of the first game reaches the second", () => {
    const first = run([start(poll(30)), ...ticks([...walk(30, 850), ...walk(850, 899.2), ...walk(899.2, 900.4), ...walk(900.4, 960)])]).state!;
    expect(first.deathsEarly).toBe(3);
    expect(first.seen.map((x) => x.id)).toContain(TRINITY.id);
    const next = stepFollow(first, start(at(40, { champion: "Darius", items: [CLEAVER] }), false)).state!;
    expect(next).toEqual({ champion: "Darius", startedAt: 40, resumed: false, deathsEarly: null, seen: [{ id: 3071, price: 3000, minute: 0 }] });
    const r = run([start(poll(30)), ...ticks(walk(30, 960)), start(at(40)), ...walk(40, 1199.8).map((t) => tick(at(t))), end(1201)]);
    expect(r.facts?.deathsEarly).toBe(1);   // the second game's own count at 15:00
    expect(r.facts?.seen.map((x) => x.id)).not.toContain(TRINITY.id);
  });

  it("keeps the champion, the start time and the resumed flag of the start", () => {
    const { state } = run([start(at(85))]);
    expect(state).toEqual({
      champion: "Garen", startedAt: 85, resumed: false, deathsEarly: null,
      seen: [{ id: 1055, price: 450, minute: 1 }, { id: 2003, price: 50, minute: 1 }],
    });
  });

  it("joined at 16:00 → deathsEarly null", () => {
    const r = run([start(poll(960), true), ...ticks(walk(960, 1199.8)), end(1201)]);
    expect(r.facts?.deathsEarly).toBeNull();
  });

  it("joined at 15:10, inside the window → deathsEarly null (the 15:00 count was not seen)", () => {
    const r = run([start(poll(910), true), ...ticks(walk(910, 1199.8)), end(1201)]);
    expect(r.facts?.deathsEarly).toBeNull();
  });

  it("a gap from 14:30 to 16:10 → deathsEarly null", () => {
    const r = run([start(poll(30)), ...ticks(walk(30, 870)), ...ticks([970]), ...ticks(walk(970, 1199.8)), end(1201)]);
    expect(r.facts?.deathsEarly).toBeNull();
  });

  it("a gap from 14:30 to exactly 16:00 → deathsEarly null (the window ends before 16:00)", () => {
    const r = run([start(poll(30)), ...ticks(walk(30, 870)), ...ticks([960]), ...ticks(walk(960, 1199.8)), end(1201)]);
    expect(r.facts?.deathsEarly).toBeNull();
  });

  it("a gap from 14:30 to 15:59.9 → the deaths of that poll", () => {
    const r = run([start(poll(30)), ...ticks(walk(30, 870)), ...ticks([959.9]), ...ticks(walk(959.9, 1199.8)), end(1201)]);
    expect(r.facts?.deathsEarly).toBe(4);
  });

  it("a resumed start at 25:00 with Trinité owned → minute null; an item bought after → its minute", () => {
    const { state } = run([start(at(1500, { items: [...ME.items, TRINITY] }), true), tick(at(1501.2, { items: [TRINITY, CLEAVER] }))]);
    expect(state?.resumed).toBe(true);
    expect(state?.seen).toEqual([
      { id: 1055, price: 450, minute: null }, { id: 2003, price: 50, minute: null }, { id: 3078, price: 3333, minute: null },
      { id: 3071, price: 3000, minute: 25 },
    ]);
  });

  it("forty-one item ids keep forty", () => {
    const times = walk(30, 90);
    const ids = Array.from({ length: 39 }, (_, i) => 4000 + i);
    const events = [start(at(30)), ...ids.map((id, i) => tick(at(times[i], { items: [{ id, price: 100, count: 1 }] })))];
    const { state } = run(events);
    expect(state?.seen.map((s) => s.id)).toEqual([1055, 2003, ...ids.slice(0, 38)]);
    expect(state?.seen).toHaveLength(SEEN_MAX);
  });

  it("an id twice in the inventory is seen once", () => {
    const { state } = run([start(at(30, { items: [TRINITY, TRINITY] }))]);
    expect(state?.seen).toEqual([{ id: 3078, price: 3333, minute: 0 }]);
  });

  describe("no report for", () => {
    it("an end with no result", () => {
      const r = run([start(poll(30)), ...ticks(walk(30, 1199.8)), end(1201, null)]);
      expect(r.factsSteps).toBe(1);
      expect(r.facts).toBeNull();
      expect(r.state).toBeNull();
    });

    it("a remake (end at 4:10)", () => {
      const r = run([start(poll(30)), ...ticks(walk(30, 248.9)), end(250)]);
      expect(r.facts).toBeNull();
      expect(r.state).toBeNull();
    });

    it("an end at 4:59.9, but one at 5:00 has its facts", () => {
      expect(run([start(poll(30)), ...ticks(walk(30, 298.7)), end(299.9)]).facts).toBeNull();
      expect(run([start(poll(30)), ...ticks(walk(30, 298.8)), end(300)]).facts).toMatchObject({ seconds: 300, result: "Win" });
    });

    it("an end without a start", () => {
      expect(stepFollow(null, end(1201))).toEqual({ state: null, facts: null });
    });

    it("a tick without a start changes nothing", () => {
      expect(stepFollow(null, tick(poll(900.4)))).toEqual({ state: null });
    });
  });

  it("a lost game gives its result; start and tick give no facts", () => {
    const s0 = stepFollow(null, start(poll(30)));
    expect("facts" in s0).toBe(false);
    const s1 = stepFollow(s0.state, tick(poll(31.2)));
    expect("facts" in s1).toBe(false);
    expect(stepFollow(s1.state, end(1201, "Lose")).facts?.result).toBe("Lose");
  });

  it("no identity: the facts and the state hold no Riot ID", () => {
    const events = [start(poll(30)), ...ticks(walk(30, 1199.8))];
    const { state } = run(events);
    const facts = stepFollow(state, end(1201)).facts;
    expect(facts).not.toBeNull();
    for (const kept of [JSON.stringify(facts), JSON.stringify(state)]) {
      expect(kept).not.toContain("Joueur");
      expect(kept).not.toContain("#TEST");
    }
  });
});

describe("perMinute and planFor", () => {
  it("perMinute: per minute of game, 0 without time", () => {
    expect(perMinute(80, 1200)).toBe(4);
    expect(perMinute(80, 0)).toBe(0);
  });

  it("planFor keeps the plan of that champion or of none, never another's", () => {
    const garen: MatchPlan = { items: [], csPerMin: 7, champion: "Garen" };
    const none: MatchPlan = { items: [], csPerMin: 7 };
    expect(planFor(garen, "Garen")).toBe(garen);
    expect(planFor({ ...garen, champion: "garen" }, "Garen")).toEqual({ ...garen, champion: "garen" });
    expect(planFor(none, "Garen")).toBe(none);
    expect(planFor({ ...garen, champion: "Darius" }, "Garen")).toBeNull();
    expect(planFor(null, "Garen")).toBeNull();
  });
});

describe("lessonsOf", () => {
  const plan: MatchPlan = { items: [], csPerMin: 7, champion: "Garen" };
  const f = (over: Partial<GameFacts>): GameFacts => ({ ...FACTS_2001, ...over });

  it("the 20:01 facts with a plan of 7 → cs and vision (4,0/min < 6,5; vision 0,37/min < 0,5)", () => {
    expect(lessonsOf(FACTS_2001, plan)).toEqual(["cs", "vision"]);
  });

  it("deaths: from three early deaths", () => {
    expect(lessonsOf(f({ deathsEarly: 3 }), plan)).toEqual(["deaths", "cs", "vision"]);
    expect(lessonsOf(f({ deathsEarly: 2 }), plan)).toEqual(["cs", "vision"]);
  });

  it("four true at once → the first three of LESSON_ORDER", () => {
    expect(lessonsOf(f({ deathsEarly: 5, teamKills: 10, kills: 1, assists: 2 }), plan)).toEqual(["deaths", "cs", "vision"]);
  });

  it("a support: no cs, and vision measured against 1.5", () => {
    expect(lessonsOf(f({ position: "UTILITY" }), plan)).toEqual(["vision"]);
    expect(lessonsOf(f({ position: "UTILITY", vision: 20 }), plan)).toEqual(["vision"]);   // 1,0/min < 1,5
    expect(lessonsOf(f({ vision: 20 }), plan)).toEqual(["cs"]);                              // 1,0/min ≥ 0,5 off support
    expect(lessonsOf(f({ position: null, vision: 20 }), plan)).toEqual(["cs"]);
  });

  it("cs: never against another champion's plan, nor without a target", () => {
    expect(lessonsOf(FACTS_2001, { ...plan, champion: "Darius" })).toEqual(["vision"]);
    expect(lessonsOf(FACTS_2001, null)).toEqual(["vision"]);
    expect(lessonsOf(FACTS_2001, { ...plan, csPerMin: null })).toEqual(["vision"]);
    expect(lessonsOf(FACTS_2001, { items: [], csPerMin: 7 })).toEqual(["cs", "vision"]);
  });

  it("cs: strict, exactly target − 0.5 is no point", () => {
    expect(lessonsOf(f({ seconds: 1200, cs: 130, vision: 20 }), plan)).toEqual([]);      // 6,5/min
    expect(lessonsOf(f({ seconds: 1200, cs: 129, vision: 20 }), plan)).toEqual(["cs"]);  // 6,45/min
  });

  it("kp: from ten team kills, under 35 %", () => {
    expect(lessonsOf(f({ teamKills: 9, kills: 1, assists: 2 }), null)).toEqual(["vision"]);
    expect(lessonsOf(f({ teamKills: 10, kills: 1, assists: 2 }), null)).toEqual(["vision", "kp"]);
    expect(lessonsOf(f({ teamKills: 20, kills: 3, assists: 4 }), null)).toEqual(["vision"]);      // exactly 35 %
  });

  it("vision: not before 15:00 of game", () => {
    expect(lessonsOf(f({ seconds: 840, vision: 5 }), null)).toEqual([]);           // 0,36/min, but a 14:00 game
    expect(lessonsOf(f({ seconds: 900, vision: 7 }), null)).toEqual(["vision"]);   // 0,47/min
  });
});

describe("unjudgedOf (R27): the kinds a game could not judge", () => {
  const plan: MatchPlan = { items: [], csPerMin: 7, champion: "Garen" };
  const f = (over: Partial<GameFacts>): GameFacts => ({ ...FACTS_2001, ...over });

  it("the 20:01 facts with a plan: no early deaths seen and six team kills, so deaths and kp", () => {
    expect(unjudgedOf(FACTS_2001, plan)).toEqual(["deaths", "kp"]);
  });

  it("each rule's own condition: the early window seen, a CS target off support, 15:00 of game, ten team kills", () => {
    const all = f({ deathsEarly: 0, teamKills: 10, kills: 5, assists: 5, vision: 30, cs: 200 });
    expect(unjudgedOf(all, plan)).toEqual([]);
    expect(lessonsOf(all, plan)).toEqual([]);   // every point judged, none to work on
    expect(unjudgedOf({ ...all, deathsEarly: null }, plan)).toEqual(["deaths"]);
    expect(unjudgedOf(all, null)).toEqual(["cs"]);
    expect(unjudgedOf(all, { ...plan, csPerMin: null })).toEqual(["cs"]);
    expect(unjudgedOf(all, { ...plan, champion: "Darius" })).toEqual(["cs"]);
    expect(unjudgedOf({ ...all, position: "UTILITY" }, plan)).toEqual(["cs"]);   // no CS point for a support
    expect(unjudgedOf({ ...all, seconds: 899 }, plan)).toEqual(["vision"]);
    expect(unjudgedOf({ ...all, teamKills: 9 }, plan)).toEqual(["kp"]);
  });

  it("a kind is either judged or not: never both a point to work on and unjudged", () => {
    const facts = [FACTS_2001, f({ deathsEarly: 4 }), f({ teamKills: 12, kills: 1, assists: 1 }), f({ seconds: 600 }), f({ position: "UTILITY" })];
    for (const x of facts) for (const p of [plan, null]) {
      const held = lessonsOf(x, p), open = unjudgedOf(x, p);
      expect(held.filter((k) => open.includes(k))).toEqual([]);
    }
  });
});

describe("pointsRow", () => {
  it("one point in French", () => {
    setLanguage("fr");
    expect(pointsRow(["vision 0,4/min"], 60)).toBe("À retenir : vision 0,4/min");
  });

  it("in English", () => {
    setLanguage("en");
    expect(pointsRow(["vision 0.4/min", "deaths 3"], 60)).toBe("To work on: vision 0.4/min · deaths 3");
  });

  it("drops the last point until the row fits, never clips one", () => {
    setLanguage("fr");
    const points = ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc", "ddddddddddddd"];
    expect(Array.from(`À retenir : ${points.join(" · ")}`)).toHaveLength(70);
    expect(pointsRow(points, 70)).toBe(`À retenir : ${points.join(" · ")}`);
    expect(pointsRow(points, 60)).toBe("À retenir : aaaaaaaaaaaa · bbbbbbbbbbbb · cccccccccccc");
    expect(pointsRow(points, 50)).toBe("À retenir : aaaaaaaaaaaa · bbbbbbbbbbbb");
  });

  it("measures in code points, not UTF-16 units", () => {
    setLanguage("fr");
    const wide = "🛡".repeat(48);
    expect(pointsRow([wide], 60)).toBe(`À retenir : ${wide}`);
  });

  it("no point, or one that does not fit → null", () => {
    setLanguage("fr");
    expect(pointsRow([], 60)).toBeNull();
    expect(pointsRow(["x".repeat(70)], 60)).toBeNull();
  });
});
