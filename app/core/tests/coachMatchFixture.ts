// Test-only builders for match-v5 and its timeline, in Riot's raw shapes, with fake identities that
// storedMatch must drop (puuid "SECRET-PUUID-n", riotIdGameName "Joueurn"). The default game describes,
// at its 10:00 frame, the plan 21 live fixture (coachFixture.ts): the same ten champions, levels 9,
// kills 2,1,1,1,1 / 1,1,1,1,1, Doran's Blade and two potions for participant 1, one 1036 for the others,
// a CHAOS top tower lost, an ORDER Fire dragon and a CHAOS grub.

/** The prices the tests replay inventories with. */
export const PRICES: ReadonlyMap<number, number> = new Map([[1055, 450], [2003, 50], [1036, 350]]);

// The plan 21 roster, as match-v5 spells championName; participants 1..5 are team 100, 6..10 team 200.
const CHAMPIONS = ["Garen", "LeeSin", "Ahri", "Jinx", "Thresh", "Darius", "Vi", "Zed", "Kaisa", "Nautilus"];
/** Each player has its own role, as in a real ranked game: participant k and k + 5 share one. */
export const POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;
/** The rune page of match-v5's `perks`: four primary and two secondary selections, then the three stat shards (to confirm (T20)). */
export const rawPerks = (): Record<string, unknown> => ({
  statPerks: { offense: 5005, flex: 5008, defense: 5001 },
  styles: [
    { description: "primaryStyle", style: 8000, selections: [8010, 9111, 9104, 8014].map((perk) => ({ perk, var1: 0, var2: 0, var3: 0 })) },
    { description: "subStyle", style: 8400, selections: [8444, 8242].map((perk) => ({ perk, var1: 0, var2: 0, var3: 0 })) },
  ],
});
const MINUTE = 60_000;
const FRAMES = 10;   // frames at 0, 1:00 … 10:00

/** One raw `info.participants[]` entry for participant `id` (1..10), identity fields included. */
export function rawParticipant(id: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    participantId: id, teamId: id <= 5 ? 100 : 200, championName: CHAMPIONS[(id - 1) % 10], win: id <= 5,
    puuid: `SECRET-PUUID-${id}`, riotIdGameName: `Joueur${id}`, riotIdTagline: "TEST", summonerName: `Joueur${id}`,
    summonerId: `SECRET-SUMMONER-${id}`, summoner1Id: 4, summoner2Id: 14, teamPosition: POSITIONS[(id - 1) % 5], individualPosition: POSITIONS[(id - 1) % 5],
    perks: rawPerks(), totalMinionsKilled: 150, neutralMinionsKilled: 10, kills: 1, deaths: 1, assists: 0,
    item0: id === 1 ? 1055 : 1036, item1: id === 1 ? 2003 : 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 3340,
    ...over,
  };
}

/** A match-v5 answer; `over` replaces fields of `info`. */
export function rawMatch(over: Record<string, unknown> = {}): any {
  return {
    metadata: { dataVersion: "2", matchId: "EUW1_7000000001", participants: CHAMPIONS.map((_, i) => `SECRET-PUUID-${i + 1}`) },
    info: {
      gameVersion: "14.23.636.5432", gameDuration: 1800, queueId: 420, mapId: 11, gameEndedInEarlySurrender: false,
      gameMode: "CLASSIC", platformId: "EUW1",
      participants: CHAMPIONS.map((_, i) => rawParticipant(i + 1)),
      teams: [{ teamId: 100, win: true }, { teamId: 200, win: false }],
      ...over,
    },
  };
}

// Timeline events, in Riot's shapes.
export const buy = (s: number, participantId: number, itemId: number) => ({ type: "ITEM_PURCHASED", timestamp: s * 1000, participantId, itemId });
export const destroy = (s: number, participantId: number, itemId: number) => ({ type: "ITEM_DESTROYED", timestamp: s * 1000, participantId, itemId });
export const sell = (s: number, participantId: number, itemId: number) => ({ type: "ITEM_SOLD", timestamp: s * 1000, participantId, itemId });
export const undo = (s: number, participantId: number, beforeId: number, afterId: number) =>
  ({ type: "ITEM_UNDO", timestamp: s * 1000, participantId, beforeId, afterId, goldGain: 0 });
export const kill = (s: number, killerId: number, victimId: number) => ({
  type: "CHAMPION_KILL", timestamp: s * 1000, killerId, victimId, assistingParticipantIds: [], bounty: 300, position: { x: 1000, y: 1000 },
  victimDamageReceived: [{ participantId: killerId, name: "Joueur", spellName: "x" }],
});
export const building = (s: number, buildingType: string, teamId: number, laneType: string, killerId = 1) =>
  ({ type: "BUILDING_KILL", timestamp: s * 1000, buildingType, teamId, laneType, towerType: "OUTER_TURRET", killerId, position: { x: 1, y: 1 } });
export const monster = (s: number, monsterType: string, killerTeamId: number, monsterSubType?: string) => ({
  type: "ELITE_MONSTER_KILL", timestamp: s * 1000, monsterType, killerTeamId, killerId: killerTeamId === 100 ? 2 : 7,
  ...(monsterSubType === undefined ? {} : { monsterSubType }), position: { x: 1, y: 1 },
});

/** The default events: the plan 21 fixture's state, plus events storedMatch must skip. */
export function rawEvents(): Record<string, unknown>[] {
  return [
    buy(10, 1, 1055), buy(11, 1, 2003), buy(12, 1, 2003),
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => buy(10, p, 1036)),
    { type: "WARD_PLACED", timestamp: 90_000, creatorId: 4, wardType: "YELLOW_TRINKET" },
    { type: "SKILL_LEVEL_UP", timestamp: 95_000, participantId: 1, skillSlot: 1 },
    kill(190, 1, 6), kill(250, 1, 7), kill(260, 2, 8), kill(270, 3, 9), kill(280, 4, 10), kill(290, 5, 6),
    monster(330, "DRAGON", 100, "FIRE_DRAGON"),
    kill(400, 6, 1), kill(410, 7, 2), kill(420, 8, 3), kill(430, 9, 4), kill(440, 10, 5),
    monster(480, "HORDE", 200),
    building(560, "TOWER_BUILDING", 200, "TOP_LANE"),
  ];
}

/** Frames at 0, 1:00 … 10:00; frame k has level max(1, k − 1) for everyone; each event sits in the first frame at or after it. */
export function rawFrames(events: Record<string, unknown>[] = rawEvents()): Record<string, unknown>[] {
  return Array.from({ length: FRAMES + 1 }, (_, k) => ({
    timestamp: k * MINUTE,
    participantFrames: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), {
      participantId: i + 1, level: Math.max(1, k - 1), totalGold: 500, currentGold: 100, xp: 0,
      position: { x: 500 * i, y: 500 * i }, championStats: { health: 600 },
    }])),
    events: events.filter((e) => {
      const t = e.timestamp as number;
      return k === FRAMES ? t > (k - 1) * MINUTE : t > (k - 1) * MINUTE && t <= k * MINUTE;
    }),
  }));
}

/** A timeline answer; `over` replaces fields of `info`. */
export function rawTimeline(over: Record<string, unknown> = {}): any {
  return {
    metadata: { dataVersion: "2", matchId: "EUW1_7000000001", participants: CHAMPIONS.map((_, i) => `SECRET-PUUID-${i + 1}`) },
    info: {
      frameInterval: MINUTE,
      participants: CHAMPIONS.map((_, i) => ({ participantId: i + 1, puuid: `SECRET-PUUID-${i + 1}` })),
      frames: rawFrames(),
      ...over,
    },
  };
}
