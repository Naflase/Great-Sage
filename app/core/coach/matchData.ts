// Trust boundary for public match data (Riot match-v5 and its timeline), used only by the maintainer's
// training scripts. storedMatch reads own properties of the listed fields only (never puuid, Riot ID,
// summoner name or id, rank, spells, runes or positions), never throws, and refuses anything off-shape
// rather than guess. snapshotsOf replays a stored timeline as GameSnapshots, so training and the live app
// read the very same winFeatures.
import type { DragonKind, GameSnapshot, LiveEvent, SnapshotItem, SnapshotPlayer, Team } from "./liveData.js";

export const QUEUE_SOLO = 420; export const RIFT_MAP = 11; export const MIN_DURATION_S = 300; export const FRAMES_MAX = 200; export const AGREE = 0.10;
export type StoredEvent = { at: number } & (                     // at: game seconds; players are indexes 0..9
  | { kind: "kill"; killer: number | null; victim: number }
  | { kind: "tower" | "inhib"; side: Team; lane: "L" | "C" | "R" }  // side: the team that lost it
  | { kind: "dragon"; dragon: DragonKind; team: Team }
  | { kind: "baron" | "herald" | "horde" | "atakhan"; team: Team }
  | { kind: "buy" | "sell" | "destroy"; player: number; item: number }
  | { kind: "undo"; player: number; before: number; after: number });
export interface StoredMatch { v: 1; id: string; patch: string; winner: Team; champions: string[]; teams: Team[];
  finalItems: number[][]; frames: Array<{ at: number; levels: number[] }>; events: StoredEvent[] }

const PLAYERS = 10;
const TIME_MAX = 14_400;          // game seconds
const LEVEL_MAX = 30;
const ITEM_ID_MAX = 999_999;
const EVENTS_MAX = 20_000;        // raw timeline events, all types
const FIRST_SNAPSHOT_S = 60;
const MATCH_ID = /^[A-Z0-9]{2,6}_\d{1,15}$/;
const CHAMPION = /^[A-Za-z0-9]{1,30}$/;
const VERSION = /^(\d{1,3})\.(\d{1,3})(\.|$)/;
const ITEM_SLOTS = ["item0", "item1", "item2", "item3", "item4", "item5", "item6"];
const TEAM_ID: Record<number, Team> = { 100: "ORDER", 200: "CHAOS" };   // to confirm (T14)
const LANE: Record<string, "L" | "C" | "R"> = { TOP_LANE: "L", MID_LANE: "C", BOT_LANE: "R" };   // to confirm (T14)
const DRAGON: Record<string, DragonKind> = {
  FIRE_DRAGON: "Fire", EARTH_DRAGON: "Earth", WATER_DRAGON: "Water", AIR_DRAGON: "Air",
  HEXTECH_DRAGON: "Hextech", CHEMTECH_DRAGON: "Chemtech", ELDER_DRAGON: "Elder",
};
const MONSTER: Record<string, "baron" | "herald" | "horde" | "atakhan"> = {
  BARON_NASHOR: "baron", RIFTHERALD: "herald", HORDE: "horde", ATAKHAN: "atakhan",
};
const ITEM_MOVE: Record<string, "buy" | "sell" | "destroy"> = { ITEM_PURCHASED: "buy", ITEM_SOLD: "sell", ITEM_DESTROYED: "destroy" };

type Obj = Record<string, unknown>;
class Refused extends Error {}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const refuse = (): never => { throw new Refused(); };
const has = <T>(table: Record<string, T>, k: unknown): k is string => typeof k === "string" && Object.hasOwn(table, k);

function obj(v: unknown): Obj { return isObj(v) ? v : refuse(); }
function list(v: unknown, max: number): unknown[] { return Array.isArray(v) && v.length <= max ? v : refuse(); }
/** A safe integer in [min, max], or refused. */
function int(v: unknown, min: number, max: number): number {
  return Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : refuse();
}
/** Riot milliseconds → game seconds in [0, TIME_MAX], or refused. */
function seconds(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v / 1000 <= TIME_MAX ? v / 1000 : refuse();
}
function team(v: unknown): Team {
  return Number.isSafeInteger(v) && Object.hasOwn(TEAM_ID, v as number) ? TEAM_ID[v as number] : refuse();
}
const player = (v: unknown): number => int(v, 1, PLAYERS) - 1;
const item = (v: unknown): number => int(v, 0, ITEM_ID_MAX);

interface Participant { id: number; team: Team; champion: string; win: boolean; items: number[] }

function readParticipant(raw: unknown): Participant {
  const p = obj(raw);
  const win = own(p, "win");
  if (typeof win !== "boolean") refuse();
  const name = own(p, "championName");
  return {
    id: int(own(p, "participantId"), 1, PLAYERS),
    team: team(own(p, "teamId")),
    champion: typeof name === "string" && CHAMPION.test(name) ? name : "Unknown",
    win: win as boolean,
    items: ITEM_SLOTS.map((k) => item(own(p, k))).filter((id) => id !== 0),
  };
}

function readMatch(raw: unknown): Omit<StoredMatch, "frames" | "events"> {
  const doc = obj(raw);
  const id = own(obj(own(doc, "metadata")), "matchId");
  if (typeof id !== "string" || !MATCH_ID.test(id)) refuse();
  const info = obj(own(doc, "info"));
  const version = own(info, "gameVersion");
  const v = typeof version === "string" ? VERSION.exec(version) : null;
  if (v === null) return refuse();
  if (int(own(info, "queueId"), 0, Number.MAX_SAFE_INTEGER) !== QUEUE_SOLO) refuse();
  if (int(own(info, "mapId"), 0, Number.MAX_SAFE_INTEGER) !== RIFT_MAP) refuse();
  const duration = own(info, "gameDuration");
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < MIN_DURATION_S || duration > TIME_MAX) refuse();
  const surrender = own(info, "gameEndedInEarlySurrender");
  if (typeof surrender !== "boolean" || surrender) refuse();

  const raws = list(own(info, "participants"), PLAYERS);
  if (raws.length !== PLAYERS) refuse();
  const byId: Array<Participant | undefined> = Array(PLAYERS).fill(undefined);
  for (let i = 0; i < PLAYERS; i++) {
    const p = readParticipant(raws[i]);
    if (byId[p.id - 1] !== undefined) refuse();
    byId[p.id - 1] = p;
  }
  const ps = byId as Participant[];
  const order = ps.filter((p) => p.team === "ORDER"), chaos = ps.filter((p) => p.team === "CHAOS");
  if (order.length !== PLAYERS / 2) refuse();
  const orderWin = order[0].win;
  if (!order.every((p) => p.win === orderWin) || !chaos.every((p) => p.win !== orderWin)) refuse();
  return {
    v: 1, id: id as string, patch: `${v[1]}.${v[2]}`, winner: orderWin ? "ORDER" : "CHAOS",
    champions: ps.map((p) => p.champion), teams: ps.map((p) => p.team), finalItems: ps.map((p) => p.items),
  };
}

/** One known timeline event, or null for a type this module does not read. */
function readEvent(e: Obj): StoredEvent | null {
  const type = own(e, "type");
  switch (type) {
    case "CHAMPION_KILL": {
      const at = seconds(own(e, "timestamp"));
      const killer = int(own(e, "killerId"), 0, PLAYERS);
      return { at, kind: "kill", killer: killer === 0 ? null : killer - 1, victim: player(own(e, "victimId")) };   // 0: a turret or a minion
    }
    case "BUILDING_KILL": {
      const at = seconds(own(e, "timestamp"));
      const building = own(e, "buildingType");
      const kind = building === "TOWER_BUILDING" ? "tower" : building === "INHIBITOR_BUILDING" ? "inhib" : refuse();
      const side = team(own(e, "teamId"));   // to confirm (T14): the team that owned the building
      const lane = own(e, "laneType");
      return { at, kind, side, lane: has(LANE, lane) ? LANE[lane] : refuse() };
    }
    case "ELITE_MONSTER_KILL": {
      const at = seconds(own(e, "timestamp"));
      const monster = own(e, "monsterType");
      if (monster === "DRAGON") {
        const sub = own(e, "monsterSubType");
        return { at, kind: "dragon", dragon: has(DRAGON, sub) ? DRAGON[sub] : refuse(), team: team(own(e, "killerTeamId")) };
      }
      return has(MONSTER, monster) ? { at, kind: MONSTER[monster], team: team(own(e, "killerTeamId")) } : null;
    }
    case "ITEM_PURCHASED": case "ITEM_SOLD": case "ITEM_DESTROYED":
      return { at: seconds(own(e, "timestamp")), kind: ITEM_MOVE[type], player: player(own(e, "participantId")), item: item(own(e, "itemId")) };
    case "ITEM_UNDO":   // to confirm (T14): before removed when not 0, after added when not 0
      return {
        at: seconds(own(e, "timestamp")), kind: "undo", player: player(own(e, "participantId")),
        before: item(own(e, "beforeId")), after: item(own(e, "afterId")),
      };
    default:
      return null;
  }
}

function readTimeline(raw: unknown): Pick<StoredMatch, "frames" | "events"> {
  const raws = list(own(obj(own(obj(raw), "info")), "frames"), FRAMES_MAX);
  if (raws.length === 0) refuse();
  const frames: StoredMatch["frames"] = [];
  const events: StoredEvent[] = [];
  let seen = 0;
  for (let k = 0; k < raws.length; k++) {
    const f = obj(raws[k]);
    const at = seconds(own(f, "timestamp"));
    if (k > 0 && at <= frames[k - 1].at) refuse();
    const pf = obj(own(f, "participantFrames"));
    const levels = Array.from({ length: PLAYERS }, (_, i) => int(own(obj(own(pf, String(i + 1))), "level"), 1, LEVEL_MAX));
    frames.push({ at, levels });
    const es = list(own(f, "events"), EVENTS_MAX);
    seen += es.length;
    if (seen > EVENTS_MAX) refuse();
    for (let i = 0; i < es.length; i++) {
      const e = readEvent(obj(es[i]));
      if (e !== null) events.push(e);
    }
  }
  events.sort((a, b) => a.at - b.at);   // stable: same-time events keep the timeline's order
  return { frames, events };
}

/** A checked, identity-free match, or null for anything off-shape; never throws. */
export function storedMatch(match: unknown, timeline: unknown): StoredMatch | null {
  try {
    const m = readMatch(match);
    const t = readTimeline(timeline);
    return { ...m, ...t };
  } catch {
    return null;
  }
}

function liveEvent(e: StoredEvent, id: number): LiveEvent | null {
  switch (e.kind) {
    case "kill": return { id, at: e.at, kind: "ChampionKill", killer: e.killer, victim: e.victim, assists: 0 };
    case "tower": return { id, at: e.at, kind: "TurretKilled", side: e.side, by: null };
    case "inhib": return { id, at: e.at, kind: "InhibKilled", side: e.side, lane: e.lane };
    case "dragon": return { id, at: e.at, kind: "DragonKill", dragon: e.dragon, team: e.team, stolen: false };
    case "baron": return { id, at: e.at, kind: "BaronKill", team: e.team, stolen: false };
    case "herald": return { id, at: e.at, kind: "HeraldKill", team: e.team, stolen: false };
    case "horde": return { id, at: e.at, kind: "HordeKill", team: e.team, stolen: false };
    case "atakhan": return { id, at: e.at, kind: "AtakhanKill", team: e.team, stolen: false };
    default: return null;
  }
}

/** Replays a stored match event by event; `until(time)` applies every event at or before `time`. */
function replay(m: StoredMatch) {
  const inventories = m.teams.map(() => new Map<number, number>());
  const kills = m.teams.map(() => 0), deaths = m.teams.map(() => 0);
  const live: LiveEvent[] = [];
  const add = (p: number, id: number) => inventories[p].set(id, (inventories[p].get(id) ?? 0) + 1);
  const remove = (p: number, id: number) => {
    const n = inventories[p].get(id) ?? 0;
    if (n > 1) inventories[p].set(id, n - 1);
    else inventories[p].delete(id);   // an item not held changes nothing
  };
  let next = 0;
  return {
    kills, deaths, live, inventories,
    until(time: number): void {
      for (; next < m.events.length && m.events[next].at <= time; next++) {
        const e = m.events[next];
        if (e.kind === "kill") { if (e.killer !== null) kills[e.killer]++; deaths[e.victim]++; }
        else if (e.kind === "buy") add(e.player, e.item);
        else if (e.kind === "sell" || e.kind === "destroy") remove(e.player, e.item);
        else if (e.kind === "undo") { if (e.before !== 0) remove(e.player, e.before); if (e.after !== 0) add(e.player, e.after); }
        const l = liveEvent(e, live.length);
        if (l !== null) live.push(l);
      }
    },
  };
}

const valueOf = (items: SnapshotItem[]): number => items.reduce((sum, it) => sum + it.price * it.count, 0);   // as in liveData.ts

function itemsOf(inventory: Map<number, number>, prices: ReadonlyMap<number, number>): SnapshotItem[] {
  return [...inventory].map(([id, count]) => ({ id, price: prices.get(id) ?? 0, count }));
}

/** One snapshot per frame from 1:00, seen by the first ORDER player; win: ORDER won. */
export function snapshotsOf(m: StoredMatch, prices: ReadonlyMap<number, number>): Array<{ snapshot: GameSnapshot; win: boolean }> {
  const r = replay(m);
  const me = m.teams.indexOf("ORDER");
  const win = m.winner === "ORDER";
  const out: Array<{ snapshot: GameSnapshot; win: boolean }> = [];
  for (const frame of m.frames) {
    r.until(frame.at);
    if (frame.at < FIRST_SNAPSHOT_S) continue;
    const players: SnapshotPlayer[] = m.teams.map((team, i) => {
      const items = itemsOf(r.inventories[i], prices);
      return {
        champion: m.champions[i], championName: null, riotId: null, team, position: null, level: frame.levels[i], bot: false,
        dead: false, respawnIn: 0, kills: r.kills[i], deaths: r.deaths[i], assists: 0, cs: 0, wardScore: 0,
        items, itemValue: valueOf(items),
      };
    });
    out.push({ snapshot: { time: frame.at, me, opponent: null, gold: 0, players, events: r.live.map((e) => ({ ...e })) }, win });
  }
  return out;
}

/** The replayed inventory value at the last frame is within AGREE of finalItems' value for at least nine players of ten. */
export function inventoryAgrees(m: StoredMatch, prices: ReadonlyMap<number, number>): boolean {
  const last = m.frames.at(-1);
  if (last === undefined) return false;
  const r = replay(m);
  r.until(last.at);
  const agreeing = m.teams.filter((_, i) => {
    const replayed = valueOf(itemsOf(r.inventories[i], prices));
    const final = m.finalItems[i].reduce((sum, id) => sum + (prices.get(id) ?? 0), 0);
    return Math.abs(replayed - final) <= AGREE * final;
  }).length;
  return agreeing >= PLAYERS - 1;
}
