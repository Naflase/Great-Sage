// Trust boundary for League's local Live Client Data API (`allgamedata`). parseLive turns a raw body
// into a GameSnapshot, or says why it cannot: it never throws, reads only own properties of the
// documented fields (never summonerSpells, abilities or runes), and keeps no raw name. Raw Riot IDs
// and summoner names are compared to find the active player and to resolve event names into
// player indexes, then dropped; the only text kept passes cleanChampionName / cleanRiotId.
import { cleanChampionName, cleanRiotId } from "../untrusted.js";

export type Team = "ORDER" | "CHAOS";
export type Position = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY";
export type DragonKind = "Fire" | "Earth" | "Water" | "Air" | "Hextech" | "Chemtech" | "Elder";
export interface SnapshotItem { id: number; price: number; count: number }
export interface SnapshotPlayer {
  champion: string;             // stable key cut from rawChampionName: [A-Za-z0-9]{1,30}
  championName: string | null;  // display name in the game client's language, cleaned; null when refused
  riotId: string | null;        // cleaned; for plan 23 only, never shown, spoken or logged
  team: Team; position: Position | null; level: number; bot: boolean;
  dead: boolean; respawnIn: number;
  kills: number; deaths: number; assists: number; cs: number; wardScore: number;
  items: SnapshotItem[]; itemValue: number;   // sum of price × count
}
type At = { id: number; at: number };          // EventID, EventTime (game seconds)
export type LiveEvent = At & (
  | { kind: "GameStart" | "MinionsSpawning" | "FirstBrick" }
  | { kind: "ChampionKill"; killer: number | null; victim: number | null; assists: number }  // indexes into players
  | { kind: "FirstBlood"; by: number | null }
  | { kind: "Multikill"; by: number | null; streak: number }
  | { kind: "Ace"; team: Team }
  | { kind: "TurretKilled"; side: Team; by: number | null }                // side: the team that lost it
  | { kind: "InhibKilled" | "InhibRespawned"; side: Team; lane: "L" | "C" | "R" }
  | { kind: "DragonKill"; dragon: DragonKind; team: Team | null; stolen: boolean }
  | { kind: "BaronKill" | "HeraldKill" | "HordeKill" | "AtakhanKill"; team: Team | null; stolen: boolean }
  | { kind: "GameEnd"; result: "Win" | "Lose" });
export interface GameSnapshot {
  time: number;            // gameData.gameTime, seconds
  me: number;              // index of the active player in players
  opponent: number | null; // same position, other team; null when positions are unknown
  gold: number;            // activePlayer.currentGold
  players: SnapshotPlayer[]; // exactly 10, five per team
  events: LiveEvent[];     // the whole game so far, ordered by id
}
export type Parsed =
  | { kind: "snapshot"; snapshot: GameSnapshot; dropped: number }   // dropped: unknown or malformed events
  | { kind: "loading" } | { kind: "invalid" }
  | { kind: "other"; reason: "mode" | "spectator" | "players" };

const TIME_MAX = 14_400;
const LEVEL_MAX = 30;
const GOLD_MAX = 500_000;
const SCORE_MAX = 9999;
const PRICE_MAX = 20_000;
const COUNT_MAX = 20;
const ITEM_ID_MAX = 999_999;
const ITEMS_MAX = 7;
const EVENTS_MAX = 2000;
const ASSISTERS_MAX = 9;
const STREAK_MIN = 2;
const STREAK_MAX = 5;
const PLAYERS = 10;
const RIFT_MODE = "CLASSIC";
const RIFT_MAP = 11;
// To confirm against the first recording: rawChampionName is game_character_displayname_<Key>.
const CHAMPION_KEY = /^game_character_displayname_([A-Za-z0-9]{1,30})$/;
// To confirm: the exact position values; anything else (including "") is unknown.
const POSITIONS: readonly Position[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
// To confirm: the DragonType spellings.
const DRAGONS: readonly DragonKind[] = ["Fire", "Earth", "Water", "Air", "Hextech", "Chemtech", "Elder"];
// To confirm: T1 is ORDER. Turret_T2_L_03_A, Barracks_T2_C1.
const TURRET = /^Turret_T([12])_([LCR])_/;
const BARRACKS = /^Barracks_T([12])_([LCR])\d*$/;
const STRUCTURE_SIDE: Record<string, Team> = { 1: "ORDER", 2: "CHAOS" };

type Obj = Record<string, unknown>;
type EventBody = LiveEvent extends infer E ? (E extends unknown ? Omit<E, "id" | "at"> : never) : never;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const isTeam = (v: unknown): v is Team => v === "ORDER" || v === "CHAOS";
const name = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const match = (v: unknown, re: RegExp): RegExpExecArray | null => (typeof v === "string" ? re.exec(v) : null);

/** A finite number clamped to [min, max]; null for any other type. */
function num(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;
}

function readItems(raw: unknown[]): SnapshotItem[] | null {
  const items: SnapshotItem[] = [];
  for (let i = 0; i < Math.min(raw.length, ITEMS_MAX); i++) {
    const it = raw[i];
    if (!isObj(it)) return null;
    const id = num(own(it, "itemID"), 0, ITEM_ID_MAX);
    // To confirm: price is the item's full price.
    const price = num(own(it, "price"), 0, PRICE_MAX);
    const count = num(own(it, "count"), 1, COUNT_MAX);
    if (id === null || price === null || count === null) return null;
    items.push({ id, price, count });
  }
  return items;
}

function readPlayer(raw: unknown): SnapshotPlayer | null {
  if (!isObj(raw)) return null;
  const key = match(own(raw, "rawChampionName"), CHAMPION_KEY);
  const team = own(raw, "team");
  const bot = own(raw, "isBot");
  const dead = own(raw, "isDead");
  const scores = own(raw, "scores");
  const rawItems = own(raw, "items");
  if (!key || !isTeam(team) || typeof bot !== "boolean" || typeof dead !== "boolean" || !isObj(scores) || !Array.isArray(rawItems)) return null;
  const level = num(own(raw, "level"), 1, LEVEL_MAX);
  const respawnIn = num(own(raw, "respawnTimer"), 0, TIME_MAX);
  const score = (k: string) => num(own(scores, k), 0, SCORE_MAX);
  const kills = score("kills"), deaths = score("deaths"), assists = score("assists");
  // To confirm: creepScore moves in steps of 10.
  const cs = score("creepScore"), wardScore = score("wardScore");
  const items = readItems(rawItems);
  if (level === null || respawnIn === null || kills === null || deaths === null || assists === null
    || cs === null || wardScore === null || items === null) return null;
  const position = own(raw, "position");
  return {
    champion: key[1],
    championName: cleanChampionName(own(raw, "championName")),
    riotId: cleanRiotId(own(raw, "riotIdGameName"), own(raw, "riotIdTagLine")),
    team, position: POSITIONS.includes(position as Position) ? (position as Position) : null, level, bot,
    dead, respawnIn, kills, deaths, assists, cs, wardScore,
    items, itemValue: items.reduce((sum, it) => sum + it.price * it.count, 0),
  };
}

/** Raw names of every player → their index; a name two players share resolves to nobody. */
function nameIndex(raws: Obj[]): Map<string, number> {
  const index = new Map<string, number>();
  raws.forEach((p, i) => {
    for (const k of ["riotId", "riotIdGameName", "summonerName"]) {
      const n = name(own(p, k));
      if (n === null) continue;
      const seen = index.get(n);
      index.set(n, seen === undefined || seen === i ? i : -1);
    }
  });
  return index;
}

function readStolen(e: Obj): boolean | null {
  const v = own(e, "Stolen");
  if (v === undefined || v === false || v === "False") return false;
  return v === true || v === "True" ? true : null;
}

function readEvent(e: Obj, who: (v: unknown) => number | null, teamOf: (i: number | null) => Team | null): EventBody | null {
  const kind = own(e, "EventName");
  switch (kind) {
    case "GameStart": case "MinionsSpawning": case "FirstBrick":
      return { kind };
    case "ChampionKill": {
      const assisters = own(e, "Assisters");
      if (assisters !== undefined && !Array.isArray(assisters)) return null;
      return { kind, killer: who(own(e, "KillerName")), victim: who(own(e, "VictimName")), assists: Math.min(assisters?.length ?? 0, ASSISTERS_MAX) };
    }
    case "FirstBlood":
      return { kind, by: who(own(e, "Recipient")) };
    case "Multikill": {
      const streak = num(own(e, "KillStreak"), STREAK_MIN, STREAK_MAX);
      return streak === null ? null : { kind, by: who(own(e, "KillerName")), streak };
    }
    case "Ace": {
      const team = own(e, "AcingTeam");
      return isTeam(team) ? { kind, team } : null;
    }
    case "TurretKilled": {
      const m = match(own(e, "TurretKilled"), TURRET);
      return m ? { kind, side: STRUCTURE_SIDE[m[1]], by: who(own(e, "KillerName")) } : null;
    }
    case "InhibKilled": case "InhibRespawned": {
      const m = match(own(e, kind), BARRACKS);
      return m ? { kind, side: STRUCTURE_SIDE[m[1]], lane: m[2] as "L" | "C" | "R" } : null;
    }
    case "DragonKill": {
      const dragon = own(e, "DragonType");
      const stolen = readStolen(e);
      if (!DRAGONS.includes(dragon as DragonKind) || stolen === null) return null;
      return { kind, dragon: dragon as DragonKind, team: teamOf(who(own(e, "KillerName"))), stolen };
    }
    // To confirm: the names HordeKill and AtakhanKill and their fields.
    case "BaronKill": case "HeraldKill": case "HordeKill": case "AtakhanKill": {
      const stolen = readStolen(e);
      return stolen === null ? null : { kind, team: teamOf(who(own(e, "KillerName"))), stolen };
    }
    case "GameEnd": {
      const result = own(e, "Result");
      return result === "Win" || result === "Lose" ? { kind, result } : null;
    }
    default:
      return null;
  }
}

function readEvents(raw: unknown, raws: Obj[], players: SnapshotPlayer[]): { events: LiveEvent[]; dropped: number } {
  const list = isObj(raw) ? own(raw, "Events") : undefined;
  const events: LiveEvent[] = [];
  let dropped = 0;
  if (!Array.isArray(list)) return { events, dropped };
  const index = nameIndex(raws);
  const who = (v: unknown): number | null => {
    const i = typeof v === "string" ? index.get(v) : undefined;
    return i === undefined || i < 0 ? null : i;
  };
  const teamOf = (i: number | null): Team | null => (i === null ? null : players[i].team);
  for (let i = 0; i < Math.min(list.length, EVENTS_MAX); i++) {
    const e = list[i];
    const id = isObj(e) ? own(e, "EventID") : undefined;
    const at = isObj(e) ? num(own(e, "EventTime"), 0, TIME_MAX) : null;
    const body = isObj(e) && Number.isSafeInteger(id) && (id as number) >= 0 && at !== null ? readEvent(e, who, teamOf) : null;
    if (body === null) dropped++;
    else events.push({ id: id as number, at: at as number, ...body } as LiveEvent);
  }
  events.sort((a, b) => a.id - b.id);
  return { events, dropped };
}

/** The active player's index: raw riotId equality first, then summonerName; it must match exactly once. */
function findMe(active: Obj, raws: Obj[]): number | null {
  for (const k of ["riotId", "summonerName"]) {
    const n = name(own(active, k));
    if (n === null) continue;
    const hits = raws.flatMap((p, i) => (own(p, k) === n ? [i] : []));
    if (hits.length > 0) return hits.length === 1 ? hits[0] : null;
  }
  return null;
}

function parse(status: number, body: string): Parsed {
  if (status !== 200) return { kind: "loading" };
  let doc: unknown;
  try { doc = JSON.parse(body); } catch { return { kind: "invalid" }; }
  if (!isObj(doc)) return { kind: "invalid" };
  const game = own(doc, "gameData");
  if (!isObj(game)) return { kind: "invalid" };
  if (own(game, "gameMode") !== RIFT_MODE || own(game, "mapNumber") !== RIFT_MAP) return { kind: "other", reason: "mode" };
  const time = num(own(game, "gameTime"), 0, TIME_MAX);
  if (time === null) return { kind: "invalid" };
  // To confirm: the spectator shape.
  const active = own(doc, "activePlayer");
  if (!isObj(active) || Object.hasOwn(active, "error") || (name(own(active, "riotId")) === null && name(own(active, "summonerName")) === null)) {
    return { kind: "other", reason: "spectator" };
  }
  const gold = num(own(active, "currentGold"), 0, GOLD_MAX);
  if (gold === null) return { kind: "invalid" };

  const all = own(doc, "allPlayers");
  if (!Array.isArray(all) || all.length !== PLAYERS || !all.every(isObj)) return { kind: "other", reason: "players" };
  const raws = all as Obj[];
  const players: SnapshotPlayer[] = [];
  for (const raw of raws) {
    const p = readPlayer(raw);
    if (p === null) return { kind: "other", reason: "players" };
    players.push(p);
  }
  const me = findMe(active, raws);
  if (me === null || players.filter((p) => p.team === "ORDER").length !== PLAYERS / 2) return { kind: "other", reason: "players" };

  const mine = players[me];
  const found = mine.position === null ? -1 : players.findIndex((p) => p.team !== mine.team && p.position === mine.position);
  const { events, dropped } = readEvents(own(doc, "events"), raws, players);
  return { kind: "snapshot", snapshot: { time, me, opponent: found < 0 ? null : found, gold, players, events }, dropped };
}

/** Never throws: any surprise in a hostile body is `invalid`. */
export function parseLive(status: number, body: string): Parsed {
  try {
    return parse(status, body);
  } catch {
    return { kind: "invalid" };
  }
}
