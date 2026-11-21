import { describe, expect, it } from "vitest";
import {
  AGREE, FRAMES_MAX, inspectMatch, inventoryAgrees, MIN_DURATION_S, QUEUE_SOLO, RIFT_MAP, snapshotsOf, storedMatch, type StoredMatch,
} from "../coach/matchData.js";
import { objectiveState } from "../coach/objectives.js";
import { winFeatures } from "../coach/winModel.js";
import { snapshot } from "./coachFixture.js";
import {
  building, buy, destroy, kill, monster, PRICES, rawEvents, rawFrames, rawMatch, rawParticipant, rawTimeline, sell, undo,
} from "./coachMatchFixture.js";

const stored = (match: unknown = rawMatch(), timeline: unknown = rawTimeline()): StoredMatch => {
  const m = storedMatch(match, timeline);
  if (m === null) throw new Error("fixture refused");
  return m;
};
const withEvents = (events: Record<string, unknown>[]): StoredMatch => stored(rawMatch(), rawTimeline({ frames: rawFrames(events) }));
const participants = (f: (id: number) => Record<string, unknown>) => Array.from({ length: 10 }, (_, i) => f(i + 1));
/** n frames one second apart, no event. */
const frames = (n: number) => Array.from({ length: n }, (_, k) => ({ ...rawFrames([])[1], timestamp: k * 1000 }));
const at600 = (m: StoredMatch, prices = PRICES) => {
  const s = snapshotsOf(m, prices).find((x) => x.snapshot.time === 600);
  if (!s) throw new Error("no snapshot at 600");
  return s;
};

describe("constants", () => {
  it("are the plan's values", () => {
    expect([QUEUE_SOLO, RIFT_MAP, MIN_DURATION_S, FRAMES_MAX, AGREE]).toEqual([420, 11, 300, 200, 0.10]);
  });
});

describe("storedMatch", () => {
  it("no identity survives", () => {
    for (const json of [JSON.stringify(storedMatch(rawMatch(), rawTimeline())), JSON.stringify(inspectMatch(rawMatch(), rawTimeline()))]) {
      expect(json).not.toBe("null");
      for (const s of ["SECRET-PUUID", "SECRET-SUMMONER", "Joueur", "puuid", "riotIdGameName", "riotIdTagline", "summonerName", "summonerId", "position"]) {
        expect(json).not.toContain(s);
      }
    }
  });

  it("storedMatch is inspectMatch's stored match", () => {
    const r = inspectMatch(rawMatch(), rawTimeline());
    expect(r.refused).toBeNull();
    expect(r.stored).toEqual(storedMatch(rawMatch(), rawTimeline()));
    expect(r.skipped).toEqual({ "event:WARD_PLACED": 1, "event:SKILL_LEVEL_UP": 1 });
  });

  it("keeps the match's public facts", () => {
    const m = stored();
    expect(m).toMatchObject({ v: 1, id: "EUW1_7000000001", patch: "14.23", winner: "ORDER" });
    expect(m.champions).toEqual(["Garen", "LeeSin", "Ahri", "Jinx", "Thresh", "Darius", "Vi", "Zed", "Kaisa", "Nautilus"]);
    expect(m.teams).toEqual([...Array(5).fill("ORDER"), ...Array(5).fill("CHAOS")]);
    expect(m.finalItems[0]).toEqual([1055, 2003, 3340]);
    expect(m.finalItems[1]).toEqual([1036, 3340]);
    expect(m.frames).toHaveLength(11);
    expect(m.frames[10]).toEqual({ at: 600, levels: Array(10).fill(9) });
    expect(Object.keys(m).sort()).toEqual(["champions", "events", "finalItems", "frames", "id", "patch", "teams", "v", "winner"]);
  });

  it("maps the events and skips unknown types", () => {
    const m = stored();
    expect(m.events).toContainEqual({ at: 190, kind: "kill", killer: 0, victim: 5 });
    expect(m.events).toContainEqual({ at: 330, kind: "dragon", dragon: "Fire", team: "ORDER" });
    expect(m.events).toContainEqual({ at: 480, kind: "horde", team: "CHAOS" });
    expect(m.events).toContainEqual({ at: 560, kind: "tower", side: "CHAOS", lane: "L" });
    expect(m.events).toContainEqual({ at: 10, kind: "buy", player: 0, item: 1055 });
    expect(m.events).toHaveLength(rawEvents().length - 2);   // WARD_PLACED and SKILL_LEVEL_UP skipped
    expect(m.events.every((e, i) => i === 0 || e.at >= m.events[i - 1].at)).toBe(true);
  });

  it("maps buildings, monsters, executions and item moves", () => {
    const m = withEvents([
      kill(100, 0, 3), building(700, "INHIBITOR_BUILDING", 100, "MID_LANE"), building(710, "TOWER_BUILDING", 100, "BOT_LANE"),
      monster(720, "DRAGON", 200, "ELDER_DRAGON"), monster(730, "DRAGON", 100, "CHEMTECH_DRAGON"),
      monster(740, "BARON_NASHOR", 200), monster(750, "RIFTHERALD", 100), monster(760, "ATAKHAN", 200),
      sell(770, 2, 1036), destroy(780, 3, 1036), undo(790, 4, 0, 1036),
    ]);
    expect(m.events).toEqual([
      { at: 100, kind: "kill", killer: null, victim: 2 },
      { at: 700, kind: "inhib", side: "ORDER", lane: "C" },
      { at: 710, kind: "tower", side: "ORDER", lane: "R" },
      { at: 720, kind: "dragon", dragon: "Elder", team: "CHAOS" },
      { at: 730, kind: "dragon", dragon: "Chemtech", team: "ORDER" },
      { at: 740, kind: "baron", team: "CHAOS" },
      { at: 750, kind: "herald", team: "ORDER" },
      { at: 760, kind: "atakhan", team: "CHAOS" },
      { at: 770, kind: "sell", player: 1, item: 1036 },
      { at: 780, kind: "destroy", player: 2, item: 1036 },
      { at: 790, kind: "undo", player: 3, before: 0, after: 1036 },
    ]);
  });

  it("a champion name off the pattern becomes Unknown", () => {
    const m = stored(rawMatch({ participants: participants((id) => rawParticipant(id, id === 2 ? { championName: "Lee Sin" } : {})) }));
    expect(m.champions[1]).toBe("Unknown");
  });

  it("refusals, each with its reason", () => {
    const twice = participants((id) => rawParticipant(id === 10 ? 9 : id));
    const flat = rawFrames().map((f, k) => (k === 5 ? { ...f, timestamp: 4 * 60_000 } : f));
    const refused: Array<[unknown, unknown, string]> = [
      [rawMatch({ queueId: 450 }), rawTimeline(), "queue"],
      [rawMatch({ mapId: 12 }), rawTimeline(), "map"],
      [rawMatch({ gameDuration: 200 }), rawTimeline(), "duration"],
      [rawMatch({ gameDuration: "1800" }), rawTimeline(), "duration"],
      [rawMatch({ gameEndedInEarlySurrender: true }), rawTimeline(), "surrender"],
      [rawMatch({ gameEndedInEarlySurrender: "false" }), rawTimeline(), "surrender"],
      [rawMatch({ gameVersion: "abc" }), rawTimeline(), "version"],
      [rawMatch({ participants: participants(rawParticipant).slice(0, 9) }), rawTimeline(), "participants"],
      [rawMatch({ participants: participants((id) => rawParticipant(id, id === 5 ? { teamId: 200, win: false } : {})) }), rawTimeline(), "participants"],
      [rawMatch({ participants: twice }), rawTimeline(), "participants"],
      [rawMatch({ participants: participants((id) => rawParticipant(id, { win: true })) }), rawTimeline(), "win"],
      [rawMatch({ participants: participants((id) => rawParticipant(id, id === 3 ? { win: false } : {})) }), rawTimeline(), "win"],
      [rawMatch({ participants: participants((id) => rawParticipant(id, id === 3 ? { item2: "1036" } : {})) }), rawTimeline(), "items"],
      [{ ...rawMatch(), metadata: { matchId: "euw1_1" } }, rawTimeline(), "id"],
      [rawMatch(), rawTimeline({ frames: rawFrames().map((f, k) => (k === 4 ? { ...f, participantFrames: { ...(f.participantFrames as object), 3: { level: "9" } } } : f)) }), "level"],
      [rawMatch(), rawTimeline({ frames: frames(5000) }), "frames"],
      [rawMatch(), rawTimeline({ frames: [] }), "frames"],
      [rawMatch(), rawTimeline({ frames: flat }), "frames"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), kill(15_000, 1, 6)]) }), "time"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), { ...kill(500, 1, 6), killerId: "1" }]) }), "kill"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), kill(500, 1, 11)]) }), "kill"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), building(500, "TOWER_BUILDING", 300, "TOP_LANE")]) }), "team"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), monster(500, "BARON_NASHOR", 300)]) }), "team"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), building(500, "TOWER_BUILDING", 200, "SIDE_LANE")]) }), "lane"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), building(500, "INHIBITOR_BUILDING", 200, "SIDE_LANE")]) }), "lane"],
      [rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), monster(500, "DRAGON", 100, "SHADOW_DRAGON")]) }), "dragon"],
      [null, rawTimeline(), "shape"], [[], rawTimeline(), "shape"], ["x", rawTimeline(), "shape"],
      [rawMatch(), null, "shape"], [rawMatch(), [], "shape"], [rawMatch(), "x", "shape"], [undefined, undefined, "shape"],
    ];
    for (const [m, t, reason] of refused) {
      expect(storedMatch(m, t)).toBeNull();
      const r = inspectMatch(m, t);
      expect([r.stored, r.refused]).toEqual([null, reason]);
    }
  });

  it("skips, and counts, what no feature reads", () => {
    const fs = rawFrames([
      ...rawEvents(),
      building(500, "NEXUS_BUILDING", 200, "MID_LANE"), monster(500, "SCUTTLE_CRAB", 100),
      buy(500, 11, 1036), { ...buy(500, 2, 1036), participantId: "2" }, buy(500, 2, -1), buy(500, 2, 10_000_000),
      { ...sell(500, 2, 1036), itemId: "1036" }, destroy(500, 0, 1036), undo(500, 2, 1.5, 0), { ...undo(500, 2, 0, 0), afterId: null },
    ]);
    (fs[3].events as unknown[]).push("x", null, 42, [1]);
    const r = inspectMatch(rawMatch(), rawTimeline({ frames: fs }));
    expect(r.refused).toBeNull();
    expect(r.stored?.events).toEqual(stored().events);
    expect(r.skipped).toEqual({
      "event:WARD_PLACED": 1, "event:SKILL_LEVEL_UP": 1, "building:NEXUS_BUILDING": 1, "monster:SCUTTLE_CRAB": 1, item: 8, "event:not-object": 4,
    });
  });

  it("a hostile type name never becomes a key", () => {
    const long40 = "B".repeat(40);
    const hostile = ["<b>x", "A".repeat(200), "Joueur1_KILL", long40, "C".repeat(41), "JOUEUR1"];
    const r = inspectMatch(rawMatch(), rawTimeline({ frames: rawFrames([
      ...rawEvents(),
      ...hostile.map((type) => ({ type, timestamp: 500_000 })),
      ...hostile.map((type) => monster(500, type, 100)),
      ...hostile.map((type) => building(500, type, 100, "TOP_LANE")),
      { type: 7, timestamp: 500_000 },
    ]) }));
    expect(r.refused).toBeNull();
    // 40 upper-case letters is kept as a key; 41 letters and a digit go to other
    expect(r.skipped).toMatchObject({ "event:other": 6, "monster:other": 5, "building:other": 5,
      [`event:${long40}`]: 1, [`monster:${long40}`]: 1, [`building:${long40}`]: 1 });
    for (const k of Object.keys(r.skipped)) {
      expect(k).toMatch(/^(other|item|event:not-object|(event|monster|building):([A-Z_]{1,40}|other))$/);
      expect(k).not.toContain("Joueur");
    }
  });

  it("at most 50 distinct skip keys, the rest under other", () => {
    const letters = (i: number) => String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26));
    const many = Array.from({ length: 60 }, (_, i) => ({ type: `UNKNOWN_${letters(i)}`, timestamp: 500_000 }));
    const r = inspectMatch(rawMatch(), rawTimeline({ frames: rawFrames([...rawEvents(), ...many]) }));
    expect(Object.keys(r.skipped).length).toBeLessThanOrEqual(50);
    expect(r.skipped.other).toBeGreaterThan(0);
    expect(Object.values(r.skipped).reduce((a, b) => a + b, 0)).toBe(62);
  });

  it("FRAMES_MAX frames are kept, one more is refused", () => {
    expect(storedMatch(rawMatch(), rawTimeline({ frames: frames(FRAMES_MAX) }))?.frames).toHaveLength(FRAMES_MAX);
    expect(storedMatch(rawMatch(), rawTimeline({ frames: frames(FRAMES_MAX + 1) }))).toBeNull();
  });

  it("never throws, even on a hostile getter", () => {
    const hostile = rawMatch();
    Object.defineProperty(hostile.info, "queueId", { get: () => { throw new Error("boom"); }, enumerable: true });
    expect(storedMatch(hostile, rawTimeline())).toBeNull();
    expect(inspectMatch(hostile, rawTimeline())).toEqual({ stored: null, refused: "shape", skipped: {} });
    // the thrown value itself is hostile: a revoked Proxy makes `instanceof` throw; the reason is still computed
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const proxied = rawMatch();
    Object.defineProperty(proxied.info, "queueId", { get: () => { throw revoked.proxy; }, enumerable: true });
    expect(() => inspectMatch(proxied, rawTimeline())).not.toThrow();
    expect(inspectMatch(proxied, rawTimeline())).toEqual({ stored: null, refused: "shape", skipped: {} });
    const trap = new Proxy({}, { getPrototypeOf() { throw new Error("trap"); } });
    const trapped = rawMatch();
    Object.defineProperty(trapped.info, "queueId", { get: () => { throw trap; }, enumerable: true });
    expect(inspectMatch(trapped, rawTimeline()).refused).toBe("shape");
    const inherited = Object.create({ metadata: rawMatch().metadata, info: rawMatch().info });
    expect(storedMatch(inherited, rawTimeline())).toBeNull();
  });
});

describe("snapshotsOf", () => {
  it("one snapshot per frame from 1:00", () => {
    expect(snapshotsOf(stored(), PRICES).map((s) => s.snapshot.time)).toEqual([60, 120, 180, 240, 300, 360, 420, 480, 540, 600]);
  });

  it("a frame at 10:00 becomes a snapshot", () => {
    const m = withEvents([...rawEvents(), kill(601, 1, 8), destroy(590, 1, 2003)]);
    const { snapshot: s, win } = at600(m);
    expect(s.time).toBe(600);
    expect(s.players).toHaveLength(10);
    expect(s.players.map((p) => p.level)).toEqual(Array(10).fill(9));
    expect(s.players.map((p) => p.kills)).toEqual([2, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(s.players[0].itemValue).toBe(500);
    expect(s.players[0].items).toEqual([{ id: 1055, price: 450, count: 1 }, { id: 2003, price: 50, count: 1 }]);
    expect(objectiveState(s).turretsLost.CHAOS).toBe(1);
    expect(objectiveState(s).dragons.ORDER).toBe(1);
    expect(win).toBe(true);
    expect(s).toMatchObject({ me: 0, opponent: null, gold: 0 });
    expect(s.players[0]).toMatchObject({
      champion: "Garen", championName: null, riotId: null, team: "ORDER", position: null, bot: false, dead: false,
      respawnIn: 0, deaths: 1, assists: 0, cs: 0, wardScore: 0,
    });
    expect(s.players[5]).toMatchObject({ champion: "Darius", team: "CHAOS", deaths: 2 });
  });

  it("a kill at exactly 10:00 counts in the 10:00 snapshot", () => {
    const s = at600(withEvents([...rawEvents(), kill(600, 2, 9)])).snapshot;
    expect(s.players[1].kills).toBe(2);
    expect(s.players[8].deaths).toBe(2);
  });

  it("levels come from each frame", () => {
    const frames = rawFrames();
    (frames[10].participantFrames as any)["4"].level = 11;
    const s = at600(stored(rawMatch(), rawTimeline({ frames })));
    expect(s.snapshot.players[3].level).toBe(11);
    expect(snapshotsOf(stored(), PRICES)[4].snapshot.players.map((p) => p.level)).toEqual(Array(10).fill(4));
  });

  it("win follows the winner", () => {
    const lost = rawMatch({ participants: participants((id) => rawParticipant(id, { win: id > 5 })) });
    expect(stored(lost).winner).toBe("CHAOS");
    expect(snapshotsOf(stored(lost), PRICES).every((s) => s.win === false)).toBe(true);
  });

  it("me is the first ORDER player", () => {
    const swapped = rawMatch({ participants: participants((id) => rawParticipant(id, { teamId: id <= 5 ? 200 : 100, win: id > 5 })) });
    const s = at600(stored(swapped)).snapshot;
    expect(s.me).toBe(5);
    expect(s.players[s.me].team).toBe("ORDER");
  });

  it("undo", () => {
    const m = withEvents([buy(30, 2, 3078), undo(31, 2, 3078, 0)]);
    expect(at600(m, new Map([[3078, 3000]])).snapshot.players[1].itemValue).toBe(0);
    const bought = withEvents([buy(30, 2, 3078)]);
    expect(at600(bought, new Map([[3078, 3000]])).snapshot.players[1].itemValue).toBe(3000);
  });

  it("an unknown price counts 0, a sell or destroy of an item not held changes nothing", () => {
    const m = withEvents([buy(30, 2, 9999), sell(40, 3, 1055), destroy(50, 3, 1055), buy(60, 3, 1055), sell(70, 3, 1055)]);
    const s = at600(m).snapshot;
    expect(s.players[1].items).toEqual([{ id: 9999, price: 0, count: 1 }]);
    expect(s.players[2].items).toEqual([]);
    expect(s.players[2].itemValue).toBe(0);
  });

  it("events become LiveEvents with ids in order, up to the snapshot's time", () => {
    const m = withEvents([
      kill(100, 0, 3), building(200, "TOWER_BUILDING", 100, "BOT_LANE"), building(210, "INHIBITOR_BUILDING", 200, "TOP_LANE"),
      monster(220, "DRAGON", 200, "WATER_DRAGON"), monster(230, "BARON_NASHOR", 100), monster(240, "RIFTHERALD", 200),
      monster(250, "HORDE", 100), monster(260, "ATAKHAN", 100), buy(270, 1, 1036), kill(700, 1, 6),
    ]);
    expect(at600(m).snapshot.events).toEqual([
      { id: 0, at: 100, kind: "ChampionKill", killer: null, victim: 2, assists: 0 },
      { id: 1, at: 200, kind: "TurretKilled", side: "ORDER", by: null },
      { id: 2, at: 210, kind: "InhibKilled", side: "CHAOS", lane: "L" },
      { id: 3, at: 220, kind: "DragonKill", dragon: "Water", team: "CHAOS", stolen: false },
      { id: 4, at: 230, kind: "BaronKill", team: "ORDER", stolen: false },
      { id: 5, at: 240, kind: "HeraldKill", team: "CHAOS", stolen: false },
      { id: 6, at: 250, kind: "HordeKill", team: "ORDER", stolen: false },
      { id: 7, at: 260, kind: "AtakhanKill", team: "ORDER", stolen: false },
    ]);
  });

  it("parity: the stored fixture at 10:00 reads exactly like the live fixture", () => {
    const m = stored();
    expect(winFeatures(snapshotsOf(m, PRICES)[9].snapshot)).toEqual(winFeatures(snapshot()));
  });

  it("snapshots are independent objects", () => {
    const [a, b] = snapshotsOf(stored(), PRICES);
    a.snapshot.players[0].items.push({ id: 1, price: 1, count: 1 });
    a.snapshot.events.push({ id: 99, at: 1, kind: "GameStart" });
    expect(b.snapshot.players[0].items).toHaveLength(2);
    expect(b.snapshot.events).toHaveLength(0);
  });
});

describe("inventoryAgrees", () => {
  it("is true for the fixture", () => {
    expect(inventoryAgrees(stored(), PRICES)).toBe(true);
  });

  it("is false when finalItems holds an item never bought by three players", () => {
    const extra = rawMatch({ participants: participants((id) => rawParticipant(id, id >= 2 && id <= 4 ? { item1: 1055 } : {})) });
    expect(inventoryAgrees(stored(extra), PRICES)).toBe(false);
  });

  it("tolerates one player of ten off", () => {
    const one = rawMatch({ participants: participants((id) => rawParticipant(id, id === 2 ? { item1: 1055 } : {})) });
    expect(inventoryAgrees(stored(one), PRICES)).toBe(true);
  });
});
