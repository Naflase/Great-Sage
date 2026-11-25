// Test-only builders for the League coach: a realistic ten-player Summoner's Rift game in Riot's raw
// `allgamedata` shape (names already anonymised to Joueur1..10#TEST), and the snapshot it parses to.
import { parseLive, type GameSnapshot, type SnapshotPlayer } from "../coach/liveData.js";
import type { GameFacts, Seen } from "../coach/postgame.js";

const ROSTER: [string, string, string][] = [
  // [display name, key, position]; the first five are ORDER, the last five CHAOS.
  ["Garen", "Garen", "TOP"], ["Lee Sin", "LeeSin", "JUNGLE"], ["Ahri", "Ahri", "MIDDLE"], ["Jinx", "Jinx", "BOTTOM"], ["Thresh", "Thresh", "UTILITY"],
  ["Darius", "Darius", "TOP"], ["Vi", "Vi", "JUNGLE"], ["Zed", "Zed", "MIDDLE"], ["Kai'Sa", "Kaisa", "BOTTOM"], ["Nautilus", "Nautilus", "UTILITY"],
];
const DORAN_BLADE = { itemID: 1055, price: 450, count: 1 };
const HEALTH_POTION = { itemID: 2003, price: 50, count: 2 };

/** One raw `allPlayers[]` entry; index 0..9 picks the champion, team and position. */
export function rawPlayer(i: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const [championName, key, position] = ROSTER[i % 10];
  const name = `Joueur${i + 1}`;
  return {
    championName, rawChampionName: `game_character_displayname_${key}`, rawSkinName: `game_character_skin_displayname_${key}_0`,
    isBot: false, isDead: false, respawnTimer: 0, level: 9, position, team: i < 5 ? "ORDER" : "CHAOS",
    summonerName: `${name}#TEST`, riotId: `${name}#TEST`, riotIdGameName: name, riotIdTagLine: "TEST", skinID: 0,
    scores: { kills: i === 0 ? 2 : 1, deaths: 1, assists: 3, creepScore: 80, wardScore: 7.5 },
    items: i === 0 ? [DORAN_BLADE, HEALTH_POTION] : [{ itemID: 1036, price: 350, count: 1 }],
    summonerSpells: { summonerSpellOne: { displayName: "Flash" }, summonerSpellTwo: { displayName: "Ignite" } },
    runes: { keystone: { displayName: "Conqueror" } },
    ...over,
  };
}

export function rawActive(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    currentGold: 1234.5, level: 9, summonerName: "Joueur1#TEST", riotId: "Joueur1#TEST", riotIdGameName: "Joueur1", riotIdTagLine: "TEST",
    abilities: { Q: { displayName: "Decisive Strike" } }, fullRunes: { keystone: {} }, championStats: { currentHealth: 900 },
    ...over,
  };
}

export function rawEvents(): unknown[] {
  return [
    { EventID: 0, EventName: "GameStart", EventTime: 0.05 },
    { EventID: 1, EventName: "MinionsSpawning", EventTime: 65 },
    { EventID: 2, EventName: "FirstBlood", EventTime: 190.2, Recipient: "Joueur1" },
    { EventID: 3, EventName: "ChampionKill", EventTime: 190.2, KillerName: "Joueur1", VictimName: "Joueur6", Assisters: ["Joueur2"] },
    { EventID: 4, EventName: "DragonKill", EventTime: 330, DragonType: "Fire", Stolen: "False", KillerName: "Joueur2", Assisters: [] },
    { EventID: 5, EventName: "ChampionKill", EventTime: 412, KillerName: "Turret_T2_L_03_A", VictimName: "Joueur1", Assisters: [] },
    { EventID: 6, EventName: "HordeKill", EventTime: 480, Stolen: "False", KillerName: "Joueur7", Assisters: [] },
    { EventID: 7, EventName: "TurretKilled", EventTime: 560, TurretKilled: "Turret_T2_L_03_A", KillerName: "Joueur1", Assisters: [] },
    { EventID: 8, EventName: "FirstBrick", EventTime: 560, KillerName: "Joueur1" },
  ];
}

/** A full raw `allgamedata` object: CLASSIC on map 11, ten players, Joueur1 (ORDER TOP) active. */
export function rawGame(over: { time?: number; mode?: string; map?: number; players?: unknown[]; events?: unknown[]; active?: unknown } = {}): any {
  return {
    activePlayer: over.active ?? rawActive(),
    allPlayers: over.players ?? Array.from({ length: 10 }, (_, i) => rawPlayer(i)),
    events: { Events: over.events ?? rawEvents() },
    gameData: { gameMode: over.mode ?? "CLASSIC", gameTime: over.time ?? 600, mapName: "Map11", mapNumber: over.map ?? 11, mapTerrain: "Default" },
  };
}

/** The snapshot `rawGame()` parses to, with fields overridden. */
export function snapshot(over: Partial<GameSnapshot> = {}): GameSnapshot {
  const parsed = parseLive(200, JSON.stringify(rawGame()));
  if (parsed.kind !== "snapshot") throw new Error(`coachFixture: rawGame() parsed as ${parsed.kind}`);
  return { ...parsed.snapshot, ...over };
}

export function player(over: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    champion: "Garen", championName: "Garen", riotId: "Joueur1#TEST", team: "ORDER", position: "TOP", level: 9, bot: false,
    dead: false, respawnIn: 0, kills: 2, deaths: 1, assists: 3, cs: 80, wardScore: 7.5,
    items: [{ id: 1055, price: 450, count: 1 }, { id: 2003, price: 50, count: 2 }], itemValue: 550,
    ...over,
  };
}

/** The facts of `rawGame()`'s players won at 20:01 (plan 24): no early deaths seen, no item seen. Copy it to vary a field. */
export const FACTS_2001: Readonly<GameFacts> = Object.freeze({
  champion: "Garen", position: "TOP", result: "Win", seconds: 1201,
  cs: 80, kills: 2, assists: 3, teamKills: 6, vision: 7.5,
  deathsEarly: null, seen: Object.freeze([]) as readonly Seen[] as Seen[],
});
