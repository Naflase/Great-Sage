import { describe, expect, it } from "vitest";
import { parseLive, type GameSnapshot, type Parsed } from "../coach/liveData.js";
import { player, rawActive, rawEvents, rawGame, rawPlayer, snapshot } from "./coachFixture.js";

// Claim under test: parseLive is the trust boundary for the local Live Client Data API. It never
// throws, reads only own properties, refuses any game that is not a ten-player Rift game, and
// lets no raw name, spell, ability or rune reach the snapshot.

const parse = (game: unknown, status = 200): Parsed => parseLive(status, JSON.stringify(game));
function snap(game: unknown): { snapshot: GameSnapshot; dropped: number } {
  const p = parse(game);
  if (p.kind !== "snapshot") throw new Error(`expected a snapshot, got ${JSON.stringify(p)}`);
  return p;
}
const players = (over: (i: number) => Record<string, unknown>) => Array.from({ length: 10 }, (_, i) => rawPlayer(i, over(i)));

describe("parseLive", () => {
  it("a full Rift game gives a snapshot", () => {
    const { snapshot: s, dropped } = snap(rawGame());
    expect(dropped).toBe(0);
    expect(s.players).toHaveLength(10);
    expect(s.players.filter((p) => p.team === "ORDER")).toHaveLength(5);
    expect(s.time).toBe(600);
    expect(s.gold).toBe(1234.5);
    expect(s.me).toBe(0);
    expect(s.opponent).toBe(5);
    expect(s.players[s.me].position).toBe("TOP");
    expect(s.players[5]).toMatchObject({ position: "TOP", team: "CHAOS", champion: "Darius" });
    expect(s.players[0]).toEqual(player());
    expect(s.players[0].itemValue).toBe(450 + 2 * 50);
    expect(s.players[8]).toMatchObject({ champion: "Kaisa", championName: "Kai'Sa", riotId: "Joueur9#TEST" });
    expect(s.events.map((e) => e.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s.events[3]).toEqual({ id: 3, at: 190.2, kind: "ChampionKill", killer: 0, victim: 5, assists: 1 });
    expect(s.events[2]).toEqual({ id: 2, at: 190.2, kind: "FirstBlood", by: 0 });
    expect(s.events[6]).toEqual({ id: 6, at: 480, kind: "HordeKill", team: "CHAOS", stolen: false });
    expect(s.events[7]).toEqual({ id: 7, at: 560, kind: "TurretKilled", side: "CHAOS", by: 0 });
  });

  it("events come out ordered by id", () => {
    const { snapshot: s } = snap(rawGame({ events: [...rawEvents()].reverse() }));
    expect(s.events.map((e) => e.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("the fixture snapshot is the parsed raw game", () => {
    expect(snapshot()).toEqual(snap(rawGame()).snapshot);
    expect(snapshot({ gold: 3 }).gold).toBe(3);
  });

  it("status 404 is loading", () => {
    expect(parseLive(404, JSON.stringify(rawGame()))).toEqual({ kind: "loading" });
    expect(parseLive(500, "")).toEqual({ kind: "loading" });
  });

  it("a body that is not a JSON object is invalid", () => {
    for (const body of ["{oops", "[]", "null", "42", '"x"', ""]) expect(parseLive(200, body)).toEqual({ kind: "invalid" });
    expect(parseLive(200, undefined as unknown as string)).toEqual({ kind: "invalid" });
    const g = rawGame();
    delete g.gameData;
    expect(parse(g)).toEqual({ kind: "invalid" });
  });

  it("ARAM, PRACTICETOOL, CHERRY and map 12 are other/mode", () => {
    for (const mode of ["ARAM", "PRACTICETOOL", "CHERRY"]) expect(parse(rawGame({ mode }))).toEqual({ kind: "other", reason: "mode" });
    expect(parse(rawGame({ map: 12 }))).toEqual({ kind: "other", reason: "mode" });
  });

  it("an activePlayer with an error key is other/spectator", () => {
    expect(parse(rawGame({ active: { error: "Spectator mode doesn't currently support this feature" } }))).toEqual({ kind: "other", reason: "spectator" });
    expect(parse(rawGame({ active: rawActive({ error: "x" }) }))).toEqual({ kind: "other", reason: "spectator" });
    expect(parse(rawGame({ active: { currentGold: 500 } }))).toEqual({ kind: "other", reason: "spectator" });
    expect(parse(rawGame({ active: "Joueur1" }))).toEqual({ kind: "other", reason: "spectator" });
  });

  it("nine players, six against four and the active player missing are other/players", () => {
    const other = { kind: "other", reason: "players" };
    const ten = () => Array.from({ length: 10 }, (_, i) => rawPlayer(i));
    expect(parse(rawGame({ players: ten().slice(0, 9) }))).toEqual(other);
    expect(parse(rawGame({ players: [...ten(), rawPlayer(9, { riotId: "Joueur11#TEST", summonerName: "Joueur11#TEST" })] }))).toEqual(other);
    const sixFour = ten();
    sixFour[5] = rawPlayer(5, { team: "ORDER" });
    expect(parse(rawGame({ players: sixFour }))).toEqual(other);
    const missing = ten();
    missing[0] = rawPlayer(0, { riotId: "Autre#TEST", summonerName: "Autre#TEST" });
    expect(parse(rawGame({ players: missing }))).toEqual(other);
    const twice = ten();
    twice[1] = rawPlayer(1, { riotId: "Joueur1#TEST" });
    expect(parse(rawGame({ players: twice }))).toEqual(other);
    expect(parse(rawGame({ players: "ten" as unknown as unknown[] }))).toEqual(other);
  });

  it("the active player is matched by summonerName when riotId is absent", () => {
    const { snapshot: s } = snap(rawGame({ active: rawActive({ riotId: undefined, summonerName: "Joueur3#TEST" }) }));
    expect(s.me).toBe(2);
    expect(s.opponent).toBe(7);
  });

  it("hostile Riot IDs never enter the snapshot", () => {
    for (const hostile of ["‮gnp.exe", "<img src=x onerror=alert(1)>", "a".repeat(10000), "__proto__", "constructor"]) {
      for (const at of [0, 3]) {
        const id = `${hostile}#TEST`;
        const ps = players((i) => (i === at ? { riotIdGameName: hostile, riotId: id, summonerName: id } : {}));
        const active = at === 0 ? rawActive({ riotIdGameName: hostile, riotId: id, summonerName: id }) : rawActive();
        const events = [{ EventID: 0, EventName: "ChampionKill", EventTime: 100, KillerName: hostile, VictimName: "Joueur6", Assisters: [hostile] }];
        const { snapshot: s } = snap(rawGame({ players: ps, active, events }));
        expect(s.players[at].riotId).toBeNull();
        expect(JSON.stringify(s)).not.toContain(hostile);
        expect(s.me).toBe(0);
        expect(s.events[0]).toMatchObject({ killer: at, victim: 5 });
      }
    }
  });

  it("a hostile display name keeps the key", () => {
    const { snapshot: s } = snap(rawGame({ players: players((i) => (i === 7 ? { championName: "<b>Zed</b>" } : {})) }));
    expect(s.players[7].championName).toBeNull();
    expect(s.players[7].champion).toBe("Zed");
    for (const raw of ["../../etc", "game_character_displayname_../../etc", "Zed", "game_character_displayname_", `game_character_displayname_${"A".repeat(31)}`, 7]) {
      expect(parse(rawGame({ players: players((i) => (i === 7 ? { rawChampionName: raw } : {})) }))).toEqual({ kind: "other", reason: "players" });
    }
  });

  it("a Hangul or Cyrillic champion name is kept", () => {
    const { snapshot: s } = snap(rawGame({ players: players((i) => (i === 2 ? { championName: "아리" } : i === 7 ? { championName: "Зед" } : {})) }));
    expect(s.players[2].championName).toBe("아리");
    expect(s.players[7].championName).toBe("Зед");
  });

  it("numbers of the wrong type invalidate, numbers out of range are clamped", () => {
    expect(parse(rawGame({ active: rawActive({ currentGold: "500" }) }))).toEqual({ kind: "invalid" });
    expect(parse(rawGame({ players: players((i) => (i === 4 ? { level: NaN } : {})) }))).toEqual({ kind: "other", reason: "players" });
    expect(parse(rawGame({ players: players((i) => (i === 4 ? { scores: { ...rawPlayer(4).scores as object, kills: "3" } } : {})) }))).toEqual({ kind: "other", reason: "players" });
    expect(parse({ ...rawGame(), gameData: { ...rawGame().gameData, gameTime: "600" } })).toEqual({ kind: "invalid" });
    expect(snap(rawGame({ active: rawActive({ currentGold: -5 }) })).snapshot.gold).toBe(0);
    expect(snap(rawGame({ time: 1e9 })).snapshot.time).toBe(14400);
    const big = snap(rawGame({ players: players((i) => (i === 1 ? {
      level: 99, respawnTimer: -3, scores: { kills: 1e6, deaths: -1, assists: 0, creepScore: 5, wardScore: 1 },
      items: Array.from({ length: 9 }, (_, k) => ({ itemID: 3000 + k, price: k === 0 ? 1e9 : 100, count: k === 1 ? 0 : k === 2 ? 99 : 1 })),
    } : {})) })).snapshot.players[1];
    expect(big).toMatchObject({ level: 30, respawnIn: 0, kills: 9999, deaths: 0 });
    expect(big.items).toHaveLength(7);
    expect(big.items.slice(0, 3)).toEqual([{ id: 3000, price: 20000, count: 1 }, { id: 3001, price: 100, count: 1 }, { id: 3002, price: 100, count: 20 }]);
    expect(big.itemValue).toBe(20000 + 100 + 2000 + 4 * 100);
  });

  it("events: at most 2000 read, unknown and malformed dropped, names resolved", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ EventID: i, EventName: "MinionsSpawning", EventTime: 65 }));
    expect(snap(rawGame({ events: many })).snapshot.events).toHaveLength(2000);

    const mystery = snap(rawGame({ events: [...rawEvents(), { EventID: 9, EventName: "Mystery", EventTime: 600 }] }));
    expect(mystery.dropped).toBe(1);
    expect(mystery.snapshot.events).toHaveLength(9);

    const { snapshot: s } = snap(rawGame());
    expect(s.events[5]).toMatchObject({ kind: "ChampionKill", killer: null, victim: 0, assists: 0 });
    expect(s.events[4]).toEqual({ id: 4, at: 330, kind: "DragonKill", dragon: "Fire", team: "ORDER", stolen: false });

    const more = snap(rawGame({ events: [
      { EventID: 1, EventName: "InhibKilled", EventTime: 1500, InhibKilled: "Barracks_T2_C1", KillerName: "Joueur3", Assisters: [] },
      { EventID: 2, EventName: "InhibRespawned", EventTime: 1800, InhibRespawned: "Barracks_T1_L1" },
      { EventID: 3, EventName: "BaronKill", EventTime: 1600, Stolen: "True", KillerName: "Joueur7", Assisters: [] },
      { EventID: 4, EventName: "DragonKill", EventTime: 1700, DragonType: "Elder", Stolen: "False", KillerName: "SRU_Dragon_Elder", Assisters: [] },
      { EventID: 5, EventName: "Multikill", EventTime: 1710, KillerName: "Joueur4", KillStreak: 3 },
      { EventID: 6, EventName: "Ace", EventTime: 1720, Acer: "Joueur4", AcingTeam: "ORDER" },
      { EventID: 7, EventName: "GameEnd", EventTime: 1900, Result: "Win" },
      { EventID: 8, EventName: "DragonKill", EventTime: 1700, DragonType: "Plasma", Stolen: "False", KillerName: "Joueur1" },
      { EventID: 9, EventName: "TurretKilled", EventTime: 1700, TurretKilled: "Turret_T3_X", KillerName: "Joueur1" },
      { EventID: "10", EventName: "GameStart", EventTime: 0 },
      { EventID: 11, EventName: "GameStart", EventTime: null },
      { EventID: 12, EventName: "toString", EventTime: 1 },
      null, "GameStart", [],
    ] })).snapshot;
    expect(more.events).toEqual([
      { id: 1, at: 1500, kind: "InhibKilled", side: "CHAOS", lane: "C" },
      { id: 2, at: 1800, kind: "InhibRespawned", side: "ORDER", lane: "L" },
      { id: 3, at: 1600, kind: "BaronKill", team: "CHAOS", stolen: true },
      { id: 4, at: 1700, kind: "DragonKill", dragon: "Elder", team: null, stolen: false },
      { id: 5, at: 1710, kind: "Multikill", by: 3, streak: 3 },
      { id: 6, at: 1720, kind: "Ace", team: "ORDER" },
      { id: 7, at: 1900, kind: "GameEnd", result: "Win" },
    ]);
    expect(snap(rawGame({ events: [{ EventID: 8, EventName: "DragonKill", EventTime: 1, DragonType: "Plasma" }, null] })).dropped).toBe(2);
  });

  it("a body with __proto__ keys pollutes nothing", () => {
    const body = JSON.stringify(rawGame()).replace('"activePlayer":{', '"__proto__":{"x":1},"activePlayer":{"__proto__":{"x":2},')
      .replace('"championName":', '"__proto__":{"x":3},"constructor":{"prototype":{"x":4}},"championName":');
    const p = parseLive(200, body);
    expect(p.kind).toBe("snapshot");
    expect(({} as any).x).toBeUndefined();
    expect((Object.prototype as any).x).toBeUndefined();
  });

  it("only own properties are read", () => {
    const g = rawGame();
    delete g.gameData.gameMode;
    delete g.allPlayers[0].team;
    const proto = Object.prototype as any;
    proto.gameMode = "CLASSIC";
    try {
      expect(parse(g)).toEqual({ kind: "other", reason: "mode" });
      g.gameData.gameMode = "CLASSIC";
      proto.team = "ORDER";
      expect(parse(g)).toEqual({ kind: "other", reason: "players" });
    } finally {
      delete proto.gameMode;
      delete proto.team;
    }
  });

  it("a snapshot player has exactly the declared keys", () => {
    const keys = ["assists", "bot", "champion", "championName", "cs", "dead", "deaths", "itemValue", "items", "kills", "level", "position", "respawnIn", "riotId", "team", "wardScore"];
    const { snapshot: s } = snap(rawGame());
    for (const p of s.players) {
      expect(Object.keys(p).sort()).toEqual(keys);
      for (const it of p.items) expect(Object.keys(it).sort()).toEqual(["count", "id", "price"]);
    }
    expect(Object.keys(s).sort()).toEqual(["events", "gold", "me", "opponent", "players", "time"]);
    expect(JSON.stringify(s)).not.toMatch(/Flash|Ignite|Conqueror|Decisive|summonerSpell|runes|abilities|currentHealth/);
  });

  it('position "" gives opponent null', () => {
    const { snapshot: s } = snap(rawGame({ players: players((i) => ({ position: "" })) }));
    expect(s.opponent).toBeNull();
    expect(s.players.every((p) => p.position === null)).toBe(true);
  });

  it("never throws", () => {
    const hostile = ["", "{", "[1,2]", '{"gameData":null}', '{"gameData":{"gameMode":"CLASSIC","mapNumber":11},"activePlayer":{"riotId":"a"},"allPlayers":[null,1,"x",[],{},{},{},{},{},{}]}', "x".repeat(100)];
    for (const body of hostile) expect(() => parseLive(200, body)).not.toThrow();
  });
});
