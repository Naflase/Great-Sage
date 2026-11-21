// Riot's web answers are documented but never observed (to confirm T19): the parsers read the few fields a profile
// needs and nothing else, whatever the answer carries.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { PROFILE_ROW_MAX, TEAM_ROWS } from "../coach/card.js";
import {
  TIERS, activeGamePath, leaguePath, masteryPath, parseActiveGame, parseSoloRank, parseTopMastery, profileRows, type Profile,
} from "../coach/riotWebData.js";

const puuidOf = (i: number): string => `PUUID-${String(i).padStart(2, "0")}-${"x".repeat(36)}`;

function participant(i: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    puuid: puuidOf(i), teamId: i < 5 ? 100 : 200, championId: 10 + i, bot: false,
    spell1Id: 4, spell2Id: 14, riotId: `Joueur${i}#EUW`, summonerId: "SID" + i, profileIconId: 5,
    perks: { perkIds: [8010, 9111], perkStyle: 8000 }, ...extra,
  };
}
function spectator(over: Record<string, unknown> = {}, count = 10): Record<string, unknown> {
  return {
    gameQueueConfigId: 420, mapId: 11, gameId: 99, bannedChampions: [{ championId: 1, teamId: 100 }],
    participants: Array.from({ length: count }, (_, i) => participant(i)), ...over,
  };
}

afterEach(() => setLanguage("fr"));

describe("the paths", () => {
  it("name the puuid in the documented places", () => {
    const p = puuidOf(1);
    expect(activeGamePath(p)).toBe(`/lol/spectator/v5/active-games/by-summoner/${p}`);
    expect(leaguePath(p)).toBe(`/lol/league/v4/entries/by-puuid/${p}`);
    expect(masteryPath(p)).toBe(`/lol/champion-mastery/v4/champion-masteries/by-puuid/${p}/top?count=3`);
  });
  it("refuse a puuid of another shape instead of placing it in a path", () => {
    for (const bad of ["", "short", "../../etc/passwd" + "x".repeat(40), "a/b" + "x".repeat(40), "RGAPI-" + "x".repeat(40) + "?api_key=1", 5 as unknown as string]) {
      expect(() => activeGamePath(bad)).toThrow();
      expect(() => leaguePath(bad)).toThrow();
      expect(() => masteryPath(bad)).toThrow();
    }
  });
});

describe("parseActiveGame", () => {
  it("reads the queue, the map and ten participants as ORDER and CHAOS", () => {
    const r = parseActiveGame(spectator())!;
    expect(r.queue).toBe(420);
    expect(r.map).toBe(11);
    expect(r.participants).toHaveLength(10);
    expect(r.participants[0]).toEqual({ puuid: puuidOf(0), team: "ORDER", championId: 10, bot: false });
    expect(r.participants[9]).toEqual({ puuid: puuidOf(9), team: "CHAOS", championId: 19, bot: false });
  });
  it("never reads the spells, the perks, the Riot ID, the summoner id, the icon or the bans", () => {
    const out = JSON.stringify(parseActiveGame(spectator()));
    for (const leak of ["spell", "perks", "perk", "Joueur", "#EUW", "EUW", "SID", "summoner", "profileIcon", "banned", "riotId"]) expect(out).not.toContain(leak);
    expect(Object.keys(parseActiveGame(spectator())!.participants[0]).sort()).toEqual(["bot", "championId", "puuid", "team"]);
  });
  it("nine participants, eleven participants, no list: null", () => {
    expect(parseActiveGame(spectator({}, 9))).toBeNull();
    expect(parseActiveGame(spectator({}, 11))).toBeNull();
    expect(parseActiveGame(spectator({ participants: undefined }))).toBeNull();
    expect(parseActiveGame(spectator({ participants: "x" }))).toBeNull();
  });
  it("a team that is neither 100 nor 200: null", () => {
    const b = spectator(); (b.participants as Array<Record<string, unknown>>)[3].teamId = 300;
    expect(parseActiveGame(b)).toBeNull();
  });
  it("a champion that is not a positive integer: null", () => {
    for (const c of [0, -1, 1.5, "10", null]) {
      const b = spectator(); (b.participants as Array<Record<string, unknown>>)[2].championId = c;
      expect(parseActiveGame(b)).toBeNull();
    }
  });
  it("a bot flag that is not a boolean: null", () => {
    const b = spectator(); (b.participants as Array<Record<string, unknown>>)[2].bot = "false";
    expect(parseActiveGame(b)).toBeNull();
  });
  it("a puuid of another shape, on a player: null", () => {
    const b = spectator(); (b.participants as Array<Record<string, unknown>>)[4].puuid = "../x";
    expect(parseActiveGame(b)).toBeNull();
  });
  it("a bot keeps its slot and its puuid is not read", () => {
    const b = spectator(); (b.participants as Array<Record<string, unknown>>)[4] = participant(4, { bot: true, puuid: "" });
    const r = parseActiveGame(b)!;
    expect(r.participants[4]).toEqual({ puuid: "", team: "ORDER", championId: 14, bot: true });
  });
  it("a queue or a map that is not an integer, or a body that is not an object: null", () => {
    expect(parseActiveGame(spectator({ gameQueueConfigId: "420" }))).toBeNull();
    expect(parseActiveGame(spectator({ mapId: null }))).toBeNull();
    for (const x of [null, undefined, [], "x", 5]) expect(parseActiveGame(x)).toBeNull();
  });
  it("does not read an inherited field", () => {
    const p = Object.create({ puuid: puuidOf(1), teamId: 100, championId: 3, bot: false });
    expect(parseActiveGame(spectator({ participants: Array.from({ length: 10 }, () => p) }))).toBeNull();
  });
});

describe("parseSoloRank", () => {
  const solo = { queueType: "RANKED_SOLO_5x5", tier: "EMERALD", rank: "II", wins: 65, losses: 55, leaguePoints: 75, hotStreak: true, veteran: true, freshBlood: true, inactive: false, leagueId: "L-9", miniSeries: { target: 3 }, summonerId: "S", puuid: "P" };
  it("keeps the solo entry's tier, division, wins and losses and nothing else", () => {
    const flex = { queueType: "RANKED_FLEX_SR", tier: "GOLD", rank: "I", wins: 1, losses: 2 };
    const r = parseSoloRank([flex, solo]);
    expect(r).toEqual({ tier: "EMERALD", division: "II", wins: 65, losses: 55 });
    const out = JSON.stringify(r);
    for (const leak of ["75", "hotStreak", "veteran", "freshBlood", "inactive", "leagueId", "miniSeries", "leaguePoints", "L-9"]) expect(out).not.toContain(leak);
    expect(Object.keys(r as object).sort()).toEqual(["division", "losses", "tier", "wins"]);
  });
  it("no solo entry: unranked", () => {
    expect(parseSoloRank([])).toBe("unranked");
    expect(parseSoloRank([{ queueType: "RANKED_FLEX_SR", tier: "GOLD", rank: "I", wins: 1, losses: 2 }])).toBe("unranked");
  });
  it("a tier outside TIERS: null", () => {
    expect(parseSoloRank([{ ...solo, tier: "WOOD" }])).toBeNull();
    expect(parseSoloRank([{ ...solo, tier: "emerald" }])).toBeNull();
  });
  it("from MASTER up the division is dropped, whatever the answer says", () => {
    for (const tier of ["MASTER", "GRANDMASTER", "CHALLENGER"]) {
      expect(parseSoloRank([{ ...solo, tier, rank: "I" }])).toEqual({ tier, division: null, wins: 65, losses: 55 });
    }
  });
  it("below MASTER the division must be I to IV", () => {
    for (const rank of ["V", "i", "", 2, undefined]) expect(parseSoloRank([{ ...solo, rank }])).toBeNull();
    for (const d of ["I", "II", "III", "IV"]) expect(parseSoloRank([{ ...solo, rank: d }])).toMatchObject({ division: d });
  });
  it("wins and losses are integers from 0 to 20 000", () => {
    for (const w of [-1, 20_001, 1.5, "65", null]) expect(parseSoloRank([{ ...solo, wins: w }])).toBeNull();
    for (const l of [-1, 20_001, 1.5, "55", undefined]) expect(parseSoloRank([{ ...solo, losses: l }])).toBeNull();
    expect(parseSoloRank([{ ...solo, wins: 0, losses: 20_000 }])).toMatchObject({ wins: 0, losses: 20_000 });
  });
  it("more than ten entries, a non-list or an entry that is not an object: null", () => {
    expect(parseSoloRank(Array.from({ length: 11 }, () => ({ queueType: "RANKED_FLEX_SR" })))).toBeNull();
    expect(parseSoloRank({ queueType: "RANKED_SOLO_5x5" })).toBeNull();
    expect(parseSoloRank([solo, 5])).toBeNull();
    expect(parseSoloRank(null)).toBeNull();
  });
  it("TIERS runs from IRON to CHALLENGER", () => {
    expect(TIERS[0]).toBe("IRON"); expect(TIERS[9]).toBe("CHALLENGER"); expect(TIERS).toHaveLength(10);
  });
});

describe("parseTopMastery", () => {
  const entry = (id: number): Record<string, unknown> => ({ championId: id, championLevel: 7, championPoints: 123456, puuid: "P", lastPlayTime: 1 });
  it("four entries give the first three champion ids in order, and no points or level", () => {
    const r = parseTopMastery([entry(5), entry(4), entry(3), entry(2)]);
    expect(r).toEqual([5, 4, 3]);
    expect(JSON.stringify(r)).not.toContain("123456");
  });
  it("skips an entry without a positive integer champion id and gives [] for a non-list", () => {
    expect(parseTopMastery([entry(5), { championId: 0 }, { championId: "9" }])).toEqual([5]);
    expect(parseTopMastery(null)).toEqual([]);
    expect(parseTopMastery({ championId: 1 })).toEqual([]);
  });
});

describe("profileRows", () => {
  const darius = (over: Partial<Profile> = {}): Profile => ({
    ally: true, champion: "Darius", rank: { tier: "EMERALD", division: "II", wins: 65, losses: 55 }, favourites: ["Darius", "Sett", "Garen"], ...over,
  });
  it("a ranked row in French: champion, rank, rate with games, favourites", () => {
    expect(profileRows([darius()]).allies).toEqual(["Darius · Émeraude II · 54 % (120) · Darius, Sett, Garen"]);
  });
  it("English", () => {
    setLanguage("en");
    expect(profileRows([darius()]).allies).toEqual(["Darius · Emerald II · 54% (120) · Darius, Sett, Garen"]);
  });
  it("the rate is rounded from wins over games", () => {
    const r = (wins: number, losses: number) => profileRows([darius({ rank: { tier: "GOLD", division: "I", wins, losses }, favourites: [] })]).allies[0];
    expect(r(1, 2)).toBe("Darius · Or I · 33 % (3)");
    expect(r(2, 1)).toBe("Darius · Or I · 67 % (3)");
    expect(r(1, 1)).toBe("Darius · Or I · 50 % (2)");
  });
  it("a row whose favourites would not fit keeps the row without them", () => {
    const long = { ally: false, champion: "Nunu & Willump", rank: { tier: "GRANDMASTER" as const, division: null, wins: 650, losses: 550 }, favourites: ["Nunu & Willump", "Dr. Mundo", "Aurelion Sol"] };
    const rows = profileRows([long]).enemies;
    expect(rows).toEqual(["Nunu & Willump · Grand maître · 54 % (1200)"]);
    expect(Array.from(rows[0]).length).toBeLessThanOrEqual(PROFILE_ROW_MAX);
    // and with the favourites the same row would be too long
    expect(Array.from("Nunu & Willump · Grand maître · 54 % (1200) · Nunu & Willump, Dr. Mundo, Aurelion Sol").length).toBeGreaterThan(PROFILE_ROW_MAX);
  });
  it("a row that fits exactly PROFILE_ROW_MAX keeps its favourites", () => {
    const base = profileRows([darius({ favourites: [] })]).allies[0];
    const names = "x".repeat(PROFILE_ROW_MAX - Array.from(base).length - 3);
    const row = profileRows([darius({ favourites: [names] })]).allies[0];
    expect(Array.from(row)).toHaveLength(PROFILE_ROW_MAX);
    expect(row.endsWith(names)).toBe(true);
    const over = profileRows([darius({ favourites: [names + "y"] })]).allies[0];
    expect(over).toBe(base);
  });
  it("unranked, or zero games: the champion and « non classé »", () => {
    expect(profileRows([darius({ champion: "Ahri", rank: "unranked", favourites: [] })]).allies).toEqual(["Ahri · non classé"]);
    expect(profileRows([darius({ champion: "Ahri", rank: { tier: "GOLD", division: "I", wins: 0, losses: 0 }, favourites: [] })]).allies).toEqual(["Ahri · non classé"]);
    setLanguage("en");
    expect(profileRows([darius({ champion: "Ahri", rank: "unranked", favourites: [] })]).allies).toEqual(["Ahri · unranked"]);
  });
  it("an unknown rank: the champion's name alone, then the favourites when there are some", () => {
    expect(profileRows([darius({ champion: "Ahri", rank: null, favourites: [] })]).allies).toEqual(["Ahri"]);
    expect(profileRows([darius({ champion: "Ahri", rank: null })]).allies).toEqual(["Ahri · Darius, Sett, Garen"]);
    expect(profileRows([darius({ champion: "Ahri", rank: "unranked" })]).allies).toEqual(["Ahri · non classé · Darius, Sett, Garen"]);
  });
  it("from MASTER up: the tier alone, no division", () => {
    const r = profileRows([darius({ champion: "Jinx", rank: { tier: "MASTER", division: null, wins: 100, losses: 80 }, favourites: ["Jinx"] })]).allies;
    expect(r).toEqual(["Jinx · Maître · 56 % (180) · Jinx"]);
  });
  it("allies then enemies, at most TEAM_ROWS each, in the given order", () => {
    const mk = (ally: boolean, n: number): Profile => ({ ally, champion: `C${n}`, rank: null, favourites: [] });
    const rows = profileRows([mk(false, 1), mk(true, 2), mk(true, 3), mk(false, 4), ...[5, 6, 7, 8, 9].map((n) => mk(true, n))]);
    expect(rows.allies).toEqual(["C2", "C3", "C5", "C6", "C7"]);
    expect(rows.allies).toHaveLength(TEAM_ROWS);
    expect(rows.enemies).toEqual(["C1", "C4"]);
  });
  it("no row holds a puuid or a Riot ID even if a profile object carried one", () => {
    const p = { ...darius(), puuid: puuidOf(1), riotId: "Joueur#EUW" } as unknown as Profile;
    const out = JSON.stringify(profileRows([p]));
    expect(out).not.toContain("PUUID");
    expect(out).not.toContain("Joueur");
  });
  it("cleans a champion name that carries control characters", () => {
    expect(profileRows([darius({ champion: "Dar\u0000ius\n", rank: "unranked" })]).allies[0]).not.toMatch(/[\u0000\n]/);
  });
});
