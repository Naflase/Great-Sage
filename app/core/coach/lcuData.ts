// Every fact about the League client (LCU) lives here: where its lockfile is, the paths it answers,
// the fields of its answers, and the parsers that are the trust boundary between its bodies and the
// Sage. No real client has been observed: each value below is written from public documentation and
// is « to confirm (T19) » against a recording. A correction touches this file and its tests only.
// Every parser takes the raw body text, parses it inside a try, reads own properties only and never
// throws. The champion-select parser reads exactly the fields it names: no identity, no name and no
// summoner spell of any cell, ally or enemy.
import { cleanChampionName, cleanGameName, cleanShort } from "../untrusted.js";
import type { Position, Team } from "./liveData.js";

export const LCU_HOST = "127.0.0.1";                                                  // to confirm (T19)
export const LCU_LOCKFILE = "/Applications/League of Legends.app/Contents/LoL/lockfile"; // to confirm (T19)
export const LCU_USER = "riot";                                                       // to confirm (T19): the Basic user
export const LOCKFILE_MAX_BYTES = 256;
// to confirm (T19): every path and the shape of its answer.
export const LCU_PATHS = Object.freeze({
  phase: "/lol-gameflow/v1/gameflow-phase", gameflow: "/lol-gameflow/v1/session", champSelect: "/lol-champ-select/v1/session",
  summoner: "/lol-summoner/v1/current-summoner", region: "/riotclient/region-locale",
  champions: "/lol-game-data/assets/v1/champion-summary.json", items: "/lol-game-data/assets/v1/items.json",
  perks: "/lol-perks/v1/perks", styles: "/lol-perks/v1/styles", pages: "/lol-perks/v1/pages", inventory: "/lol-perks/v1/inventory",
  eog: "/lol-end-of-game/v1/eog-stats-block",                                         // to confirm (plan 24 T14)
} as const);
export type LcuRead = keyof typeof LCU_PATHS;
/** The client's own lists and the player's lookup key and region, read once per client (watcher and recorder). */
export const STATIC_READS = ["champions", "items", "perks", "styles", "summoner", "region"] as const satisfies readonly LcuRead[];
/** One rune page, the target of the only write (PUT). To confirm (T19). */
export const pagePath = (id: number): string => `/lol-perks/v1/pages/${id}`;
// to confirm (T19): 400 draft, 420 solo/duo, 430 blind, 440 flex, 490 quickplay.
export const RIFT_QUEUES: ReadonlySet<number> = new Set([400, 420, 430, 440, 490]);
export const RIFT_MAP = 11;                                                           // to confirm (T19)
// to confirm (T19): the platform routing values of Riot's web API.
export const PLATFORMS = ["euw1", "eun1", "na1", "kr", "jp1", "br1", "la1", "la2", "oc1", "tr1", "ru", "me1", "ph2", "sg2", "th2", "tw2", "vn2"] as const;
export type RiotPlatform = (typeof PLATFORMS)[number];

/** Read only to connect: never logged, never stored, sent only in the Authorization header to LCU_HOST. */
export interface LcuAuth { port: number; password: string }
export type ClientPhase = "none" | "lobby" | "matchmaking" | "readyCheck" | "champSelect" | "gameStart" | "inProgress" | "reconnect" | "endOfGame" | "other";
export interface ChampSelectView {
  timer: "planning" | "banPick" | "finalization" | "other";
  side: Team | null;          // the local player's team
  position: Position | null;  // the local player's assignedPosition; null in blind pick
  champion: number | null;    // the local player's locked champion id
  allies: number[];           // locked champion ids of the four others, cell order
  enemies: number[];          // champion ids the enemy side shows (non-zero), cell order
}
export interface ChampionInfo { key: string; name: string | null }   // key: the alias, as SnapshotPlayer.champion
export interface GameItem { id: number; name: string; price: number; components: number[] }
/** One player's damage to champions in one game, at most. To confirm (plan 24 T14). */
export const EOG_DAMAGE_MAX = 1_000_000;
/** The end of one game, from the client: the champion played, the length, the player's damage to champions and their team's total. */
export interface EogStats { champion: number; seconds: number; damage: number; teamDamage: number }
export interface OwnedPage { id: number; name: string; editable: boolean; current: boolean; primary: number; sub: number; perks: number[] }

// to confirm (T19): LeagueClient:<pid>:<port>:<password>:https
const LOCK_NAME = "LeagueClient";
const LOCK_PROTOCOL = "https";
const PID = /^\d{1,10}$/;                                    // to confirm (T19)
const PORT = /^\d{1,5}$/;                                    // to confirm (T19)
const PORT_MIN = 1024;
const PORT_MAX = 65535;
const PASSWORD = /^[A-Za-z0-9_-]{8,128}$/;                   // to confirm (T19)
const TEAM_MAX = 5;
const TURNS_MAX = 30;
const TURN_MAX = 10;
const CHAMPIONS_MAX = 400;
const ALIAS = /^[A-Za-z0-9]{1,30}$/;                         // to confirm (T19)
const ITEMS_MAX = 1500;
const ITEM_ID_MAX = 999_999;
const PRICE_MAX = 20_000;
const COMPONENTS_MAX = 6;
const PERKS_MAX = 400;
const STYLES_MAX = 12;
const PAGES_MAX = 100;
const PAGE_NAME_MAX = 40;
const PAGE_PERKS_MAX = 12;
const OWNED_PAGES_MAX = 100;
const EOG_SECONDS_MAX = 14_400;                              // four hours
const EOG_TEAMS = 2;                                         // to confirm (plan 24 T14)
const EOG_DAMAGE = "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS";        // to confirm (plan 24 T14)
const PUUID = /^[A-Za-z0-9_-]{40,100}$/;                     // to confirm (T19)
/** The one definition of a puuid's shape: an opaque lookup key, checked before it is read or placed in a path. */
export const isPuuid = (v: unknown): v is string => typeof v === "string" && PUUID.test(v);

// to confirm (T19): the gameflow-phase values.
const PHASES = new Map<string, ClientPhase>([
  ["None", "none"], ["Lobby", "lobby"], ["Matchmaking", "matchmaking"], ["ReadyCheck", "readyCheck"], ["ChampSelect", "champSelect"],
  ["GameStart", "gameStart"], ["InProgress", "inProgress"], ["Reconnect", "reconnect"],
  ["WaitingForStats", "endOfGame"], ["PreEndOfGame", "endOfGame"], ["EndOfGame", "endOfGame"],
]);
// to confirm (T19): team 1 is ORDER (blue), the assignedPosition and timer.phase spellings.
const SIDES = new Map<unknown, Team>([[1, "ORDER"], [2, "CHAOS"]]);
const POSITIONS = new Map<unknown, Position>([["top", "TOP"], ["jungle", "JUNGLE"], ["middle", "MIDDLE"], ["bottom", "BOTTOM"], ["utility", "UTILITY"]]);
const TIMERS = new Map<unknown, ChampSelectView["timer"]>([["PLANNING", "planning"], ["BAN_PICK", "banPick"], ["FINALIZATION", "finalization"]]);
// to confirm (T19): the region-locale values.
const REGIONS = new Map<unknown, RiotPlatform>([
  ["EUW", "euw1"], ["EUNE", "eun1"], ["NA", "na1"], ["KR", "kr"], ["JP", "jp1"], ["BR", "br1"], ["LAN", "la1"], ["LAS", "la2"],
  ["OCE", "oc1"], ["TR", "tr1"], ["RU", "ru"], ["ME", "me1"], ["PH", "ph2"], ["SG", "sg2"], ["TH", "th2"], ["TW", "tw2"], ["VN", "vn2"],
]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: unknown, k: string): unknown => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
/** An own list field; absent (not null) is the empty list. */
const listOr = (o: unknown, k: string): unknown => (isObj(o) && Object.hasOwn(o, k) ? o[k] : []);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isId = (v: unknown): v is number => isInt(v, 1, Number.MAX_SAFE_INTEGER);
const isItemId = (v: unknown): v is number => isInt(v, 1, ITEM_ID_MAX);

/** The parsed body, or undefined when it is not JSON. */
function json(body: string): unknown {
  try { return typeof body === "string" ? JSON.parse(body) : undefined; } catch { return undefined; }
}

/** Runs a reader; any throw yields `fallback`. */
function guard<T>(read: () => T, fallback: T): T {
  try { return read(); } catch { return fallback; }
}

/** `v` when it is an array of min..max objects, else null. */
function objects(v: unknown, min: number, max: number): Obj[] | null {
  return Array.isArray(v) && v.length >= min && v.length <= max && v.every(isObj) ? v : null;
}

/** The entries of a list of at most `max`; a longer list or a non-list gives none. */
const entries = (v: unknown, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : []);

export function parseLockfile(text: string): LcuAuth | null {
  if (typeof text !== "string" || text.length > LOCKFILE_MAX_BYTES) return null;
  const fields = text.trim().split(":");
  if (fields.length !== 5) return null;
  const [name, pid, port, password, protocol] = fields;
  if (name !== LOCK_NAME || !PID.test(pid) || !PORT.test(port) || !PASSWORD.test(password) || protocol !== LOCK_PROTOCOL) return null;
  const n = Number(port);
  return n >= PORT_MIN && n <= PORT_MAX ? { port: n, password } : null;
}

export function parsePhase(body: string): ClientPhase | null {
  const v = json(body);
  return typeof v === "string" ? (PHASES.get(v) ?? "other") : null;
}

/** to confirm (T19): gameData.queue.id and map.id. */
export function parseGameflow(body: string): { queue: number; map: number } | null {
  return guard(() => {
    const s = json(body);
    const queue = own(own(own(s, "gameData"), "queue"), "id");
    const map = own(own(s, "map"), "id");
    return Number.isInteger(queue) && Number.isInteger(map) ? { queue: queue as number, map: map as number } : null;
  }, null);
}

/**
 * to confirm (T19): isSpectating, localPlayerCellId, myTeam[].{cellId, team, assignedPosition, championId},
 * theirTeam[].championId, actions[][].{actorCellId, championId, completed, type}, timer.phase.
 * Nothing else of the session is read.
 */
export function parseChampSelect(body: string): ChampSelectView | null {
  return guard(() => {
    const s = json(body);
    if (!isObj(s) || own(s, "isSpectating") === true) return null;
    const me = own(s, "localPlayerCellId");
    const myTeam = objects(own(s, "myTeam"), 1, TEAM_MAX);
    const theirTeam = objects(own(s, "theirTeam"), 0, TEAM_MAX);
    const turns = own(s, "actions");
    if (!Number.isInteger(me) || !myTeam || !theirTeam || !Array.isArray(turns) || turns.length > TURNS_MAX) return null;
    const actions: Obj[] = [];
    for (const turn of turns) {
      const list = objects(turn, 0, TURN_MAX);
      if (!list) return null;
      actions.push(...list);
    }
    const mine = myTeam.find((c) => own(c, "cellId") === me);
    if (!mine) return null;
    /** The champion of a cell's last completed pick, when it is a positive integer. */
    const lockedBy = (cellId: unknown): number | null => {
      if (!Number.isInteger(cellId)) return null;
      let last: Obj | undefined;
      for (const a of actions) {
        if (own(a, "type") === "pick" && own(a, "completed") === true && own(a, "actorCellId") === cellId) last = a;
      }
      const id = own(last, "championId");
      return isId(id) ? id : null;
    };
    /**
     * A cell's champion once its pick is locked: the cell's own championId, which follows a trade in finalization (a
     * trade changes myTeam but not the actions), else the locked pick. Before the lock the cell shows a hover: none.
     * to confirm (T19): that a trade shows in myTeam[].championId and never in actions.
     */
    const championOf = (cell: Obj): number | null => {
      const locked = lockedBy(own(cell, "cellId"));
      if (locked === null) return null;
      const shown = own(cell, "championId");
      return isId(shown) ? shown : locked;
    };
    const allies: number[] = [];
    for (const c of myTeam) {
      const id = own(c, "cellId") === me ? null : championOf(c);
      if (id !== null) allies.push(id);
    }
    const enemies = theirTeam.map((c) => own(c, "championId")).filter(isId);
    return {
      timer: TIMERS.get(own(own(s, "timer"), "phase")) ?? "other",
      side: SIDES.get(own(mine, "team")) ?? null,
      position: POSITIONS.get(own(mine, "assignedPosition")) ?? null,
      champion: championOf(mine),
      allies,
      enemies,
    };
  }, null);
}

/** to confirm (T19): champion-summary.json → {id, name, alias}, alias equal to the Live API's key. */
export function parseChampions(body: string): Map<number, ChampionInfo> {
  const out = new Map<number, ChampionInfo>();
  return guard(() => {
    for (const e of entries(json(body), CHAMPIONS_MAX)) {
      const id = own(e, "id");
      const alias = own(e, "alias");
      if (!isId(id) || typeof alias !== "string" || !ALIAS.test(alias) || out.has(id)) continue;
      out.set(id, { key: alias, name: cleanChampionName(own(e, "name")) });
    }
    return out;
  }, out);
}

/** to confirm (T19): items.json → {id, name, priceTotal, from}. */
export function parseItems(body: string): Map<number, GameItem> {
  const out = new Map<number, GameItem>();
  return guard(() => {
    for (const e of entries(json(body), ITEMS_MAX)) {
      const id = own(e, "id");
      const name = cleanGameName(own(e, "name"));
      const price = own(e, "priceTotal");
      const from = listOr(e, "from");
      if (!isItemId(id) || name === null || !isInt(price, 0, PRICE_MAX) || out.has(id)) continue;
      if (!Array.isArray(from) || from.length > COMPONENTS_MAX || !from.every(isItemId)) continue;
      out.set(id, { id, name, price, components: [...from] });
    }
    return out;
  }, out);
}

/** to confirm (T19): perks → {id, name}. A refused name keeps its id (null). */
export function parsePerks(body: string): Map<number, string | null> {
  const out = new Map<number, string | null>();
  return guard(() => {
    for (const e of entries(json(body), PERKS_MAX)) {
      const id = own(e, "id");
      if (isId(id) && !out.has(id)) out.set(id, cleanGameName(own(e, "name")));
    }
    return out;
  }, out);
}

/** to confirm (T19): styles → {id}. */
export function parseStyles(body: string): Set<number> {
  const out = new Set<number>();
  return guard(() => {
    for (const e of entries(json(body), STYLES_MAX)) {
      const id = own(e, "id");
      if (isId(id)) out.add(id);
    }
    return out;
  }, out);
}

/** to confirm (T19): pages → {id, name, isEditable, current, primaryStyleId, subStyleId, selectedPerkIds}. */
function readPage(p: unknown): OwnedPage | null {
  const id = own(p, "id");
  const name = own(p, "name");
  const editable = own(p, "isEditable");
  const current = own(p, "current");
  const primary = own(p, "primaryStyleId");
  const sub = own(p, "subStyleId");
  const perks = listOr(p, "selectedPerkIds");
  if (!isId(id) || typeof name !== "string" || typeof editable !== "boolean" || typeof current !== "boolean"
    || !Number.isInteger(primary) || !Number.isInteger(sub) || !Array.isArray(perks) || perks.length > PAGE_PERKS_MAX || !perks.every(isId)) return null;
  // The name is only compared (the Sage's own page), never shown.
  return { id, name: cleanShort(name, PAGE_NAME_MAX) ?? "", editable, current, primary: primary as number, sub: sub as number, perks: [...perks] };
}

/** Every page, or null when one is malformed (the writer then writes nothing). */
export function parsePages(body: string): OwnedPage[] | null {
  return guard(() => {
    const list = json(body);
    if (!Array.isArray(list) || list.length > PAGES_MAX) return null;
    const pages: OwnedPage[] = [];
    for (const p of list) {
      const page = readPage(p);
      if (!page) return null;
      pages.push(page);
    }
    return pages;
  }, null);
}

/** to confirm (T19): inventory → ownedPageCount. */
export function parseInventory(body: string): number | null {
  const n = own(json(body), "ownedPageCount");
  return isInt(n, 0, OWNED_PAGES_MAX) ? n : null;
}

/** to confirm (T19): current-summoner → puuid, an opaque lookup key held in memory only. */
export function parseSummoner(body: string): string | null {
  const p = own(json(body), "puuid");
  return isPuuid(p) ? p : null;
}

/** to confirm (T19): region-locale → region. */
export function parseRegion(body: string): RiotPlatform | null {
  return REGIONS.get(own(json(body), "region")) ?? null;
}

/** A player's own stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS when it is a finite number 0..EOG_DAMAGE_MAX, else null. */
function damageOf(player: unknown): number | null {
  const d = own(own(player, "stats"), EOG_DAMAGE);
  return typeof d === "number" && Number.isFinite(d) && d >= 0 && d <= EOG_DAMAGE_MAX ? d : null;
}

/**
 * to confirm (plan 24 T14): eog-stats-block → gameLength (seconds), localPlayer.{championId, stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS},
 * teams[2].{isPlayerTeam, players[].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS}. Nothing else is read: no name, Riot ID, puuid,
 * summoner id, game id, item, spell or perk, and nothing of the other team's players.
 */
export function parseEog(body: string): EogStats | null {
  return guard(() => {
    const s = json(body);
    if (!isObj(s)) return null;
    const seconds = own(s, "gameLength");
    const me = own(s, "localPlayer");
    const champion = own(me, "championId");
    const damage = damageOf(me);
    const teams = objects(own(s, "teams"), EOG_TEAMS, EOG_TEAMS);
    if (!isInt(seconds, 0, EOG_SECONDS_MAX) || !isObj(me) || !isId(champion) || damage === null || !teams) return null;
    const mine = teams.filter((t) => own(t, "isPlayerTeam") === true);
    if (mine.length !== 1) return null;
    const players = objects(own(mine[0], "players"), 1, TEAM_MAX);
    if (!players) return null;
    let sum = 0;
    for (const p of players) {
      const d = damageOf(p);
      if (d === null) return null;
      sum += d;
    }
    const teamDamage = Math.round(sum);
    const mineRounded = Math.round(damage);
    // The local player is one of their team's players: a total below their own damage is not their team.
    return teamDamage < mineRounded ? null : { champion, seconds, damage: mineRounded, teamDamage };
  }, null);
}
