// Maintainer-side build rows: what a public ranked game says about the runes, starting items, purchases and CS of
// each of its ten players, with no identity, and their aggregation into the pre-game builds table (builds.ts).
// Used only by scripts/coach-matches.ts, coach-builds.ts and their tests, never by the app at run time.
// buildRowsOf reads own properties of the listed fields only (never puuid, Riot ID, summoner name or id, spells,
// challenges, frame positions), never throws, and refuses a game rather than guess. Every match-v5 field named
// here is to confirm (T20): no real answer has been seen.
import { BUILD_MIN_GAMES, buildKey, CHOICES_MAX, LENGTH_BUCKETS, loadBuilds, MATCHUP_MIN_GAMES, type BuildEntry, type BuildsFile, type BuildsMeta } from "./buildTable.js";
import type { Position } from "./liveData.js";
import { inspectMatch } from "./matchData.js";

export const START_S = 60;                // purchases up to this game second (inclusive) are the starting items
export const COMPLETED_MIN_GOLD = 2000;   // an item is « completed » from this total price up (to confirm (T20), see fetchItemPrices)

const PLAYERS = 10;
const ID_MAX = 999_999;                   // an item, a rune or a style id
const CS_MAX = 5000;                      // lane minions or monsters killed by one player: above it the game is off-shape
const BUYS_MAX = 200;                     // purchases kept per player (a real game holds 40 to 80)
const START_ITEMS_MAX = 6;                // the table's bound of one starting list
const CORE_ITEMS = 3;
const CS_PER_MIN_MAX = 15;                // the table's bound
const CHAMPION = /^[A-Za-z0-9]{1,30}$/;
const POSITIONS: readonly Position[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
const UNKNOWN = "Unknown";

export interface BuildRow {
  champion: string; position: Position; win: boolean; seconds: number; cs: number; opponent: string | null;
  runes: { primary: number; sub: number; perks: number[] } | null;   // perks: four primary, two secondary, offense, flex, defense
  starts: number[];                                                  // sorted, one id per copy bought up to START_S
  buys: number[];                                                    // item ids in buying order, undone ones removed
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: unknown, k: string): unknown => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;

interface Player { id: number; team: number; row: Omit<BuildRow, "opponent" | "starts" | "buys"> }

const validPage = (r: BuildRow["runes"]): r is NonNullable<BuildRow["runes"]> =>
  r !== null && isInt(r.primary, 1, ID_MAX) && isInt(r.sub, 1, ID_MAX) && r.primary !== r.sub
  && r.perks.length === 9 && r.perks.every((p) => isInt(p, 1, ID_MAX));

function runesOf(perks: unknown): BuildRow["runes"] {
  const stats = own(perks, "statPerks");
  const styles = own(perks, "styles");
  if (!isObj(stats) || !Array.isArray(styles) || styles.length !== 2) return null;
  const tree = (description: string, selections: number): { style: number; perks: number[] } | null => {
    const found = styles.filter((s) => own(s, "description") === description);
    if (found.length !== 1) return null;
    const style = own(found[0], "style"), chosen = own(found[0], "selections");
    if (!isInt(style, 1, ID_MAX) || !Array.isArray(chosen) || chosen.length !== selections) return null;
    const ids = chosen.map((c) => own(c, "perk"));
    return ids.every((p): p is number => isInt(p, 1, ID_MAX)) ? { style, perks: ids } : null;
  };
  const primary = tree("primaryStyle", 4), sub = tree("subStyle", 2);
  const shards = [own(stats, "offense"), own(stats, "flex"), own(stats, "defense")];
  if (primary === null || sub === null || primary.style === sub.style || !shards.every((s): s is number => isInt(s, 1, ID_MAX))) return null;
  return { primary: primary.style, sub: sub.style, perks: [...primary.perks, ...sub.perks, ...shards] };
}

function readPlayers(match: unknown, seconds: number): Player[] | null {
  const raws = own(own(match, "info"), "participants");
  if (!Array.isArray(raws) || raws.length !== PLAYERS) return null;
  const players: Player[] = [];
  for (const p of raws) {
    const id = own(p, "participantId"), team = own(p, "teamId"), position = own(p, "teamPosition"), name = own(p, "championName");
    const minions = own(p, "totalMinionsKilled"), monsters = own(p, "neutralMinionsKilled"), win = own(p, "win");
    if (!isInt(id, 1, PLAYERS) || !isInt(team, 1, 1000) || typeof win !== "boolean") return null;
    if (typeof position !== "string" || !(POSITIONS as readonly string[]).includes(position)) return null;   // every row needs its position
    if (!isInt(minions, 0, CS_MAX) || !isInt(monsters, 0, CS_MAX)) return null;
    players.push({
      id, team, row: {
        champion: typeof name === "string" && CHAMPION.test(name) ? name : UNKNOWN, position: position as Position, win, seconds,
        cs: minions + monsters, runes: runesOf(own(p, "perks")),
      },
    });
  }
  return players.sort((a, b) => a.id - b.id);
}

/** Each player's purchases in order, an ITEM_UNDO removing the last purchase of its `beforeId`. */
function readBuys(timeline: unknown): Array<Array<{ id: number; at: number }>> {
  const buys: Array<Array<{ id: number; at: number }>> = Array.from({ length: PLAYERS }, () => []);
  const frames = own(own(timeline, "info"), "frames");
  if (!Array.isArray(frames)) return buys;
  for (const frame of frames) {
    const events = own(frame, "events");
    if (!Array.isArray(events)) continue;
    for (const e of events) {
      const type = own(e, "type"), p = own(e, "participantId");
      if ((type !== "ITEM_PURCHASED" && type !== "ITEM_UNDO") || !isInt(p, 1, PLAYERS)) continue;
      const mine = buys[p - 1];
      if (type === "ITEM_PURCHASED") {
        const id = own(e, "itemId"), at = own(e, "timestamp");
        if (isInt(id, 1, ID_MAX) && typeof at === "number" && Number.isFinite(at) && at >= 0 && mine.length < BUYS_MAX) mine.push({ id, at });
      } else {
        const before = own(e, "beforeId");
        let i = isInt(before, 1, ID_MAX) ? mine.length - 1 : -1;
        while (i >= 0 && mine[i].id !== before) i--;
        if (i >= 0) mine.splice(i, 1);
      }
    }
  }
  return buys;
}

const hasKeys = (o: Obj, keys: readonly string[]): boolean => Reflect.ownKeys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const idList = (v: unknown): boolean => Array.isArray(v) && v.length <= BUYS_MAX && v.every((i) => isInt(i, 1, ID_MAX));
const champion = (v: unknown): boolean => typeof v === "string" && (v === UNKNOWN || CHAMPION.test(v));

/** Whether `v`, read back from disk, is a row exactly as buildRowsOf writes it: no other key, every value in its bound. */
export function isBuildRow(v: unknown): v is BuildRow {
  if (!isObj(v) || !hasKeys(v, ["champion", "position", "win", "seconds", "cs", "opponent", "runes", "starts", "buys"])) return false;
  const { position, seconds, runes, opponent } = v;
  const page = runes === null || (isObj(runes) && hasKeys(runes, ["primary", "sub", "perks"]) && Array.isArray(runes.perks)
    && validPage({ primary: runes.primary as number, sub: runes.sub as number, perks: runes.perks as number[] }));
  return champion(v.champion) && typeof position === "string" && (POSITIONS as readonly string[]).includes(position) && typeof v.win === "boolean"
    && typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 && seconds <= 14_400 && isInt(v.cs, 0, 2 * CS_MAX)
    && (opponent === null || champion(opponent)) && page && idList(v.starts) && idList(v.buys);
}

/** The ten rows of a game the training set keeps (same refusals), or null. Never throws, no identity in a row. */
export function buildRowsOf(match: unknown, timeline: unknown): BuildRow[] | null {
  try {
    if (inspectMatch(match, timeline).stored === null) return null;
    const duration = own(own(match, "info"), "gameDuration");
    if (typeof duration !== "number" || !Number.isFinite(duration)) return null;
    const players = readPlayers(match, duration);
    if (players === null) return null;
    const buys = readBuys(timeline);
    const count = (team: number, position: Position): number => players.filter((p) => p.team === team && p.row.position === position).length;
    return players.map((p) => {
      const others = players.filter((q) => q.team !== p.team && q.row.position === p.row.position);
      const unique = others.length === 1 && count(p.team, p.row.position) === 1;   // two players of one role: no opponent is guessed
      const mine = buys[p.id - 1];
      return {
        ...p.row, opponent: unique ? others[0].row.champion : null,
        starts: mine.filter((b) => b.at <= START_S * 1000).map((b) => b.id).sort((a, b) => a - b),
        buys: mine.map((b) => b.id),
      };
    });
  } catch {
    return null;
  }
}

// ---- aggregation -----------------------------------------------------------------------------------------

interface Tally<V> { value: V; games: number; wins: number }

/** The CHOICES_MAX most played values: more games, then more wins, then the lower first id, then the key. */
function topChoices<V>(rows: readonly BuildRow[], pick: (r: BuildRow) => { key: string; value: V; first: number } | null): Array<Tally<V>> {
  const groups = new Map<string, Tally<V> & { first: number }>();
  for (const r of rows) {
    const c = pick(r);
    if (c === null) continue;
    const g = groups.get(c.key) ?? { value: c.value, games: 0, wins: 0, first: c.first };
    g.games++;
    if (r.win) g.wins++;
    groups.set(c.key, g);
  }
  const ranked = [...groups.entries()].sort(([ka, a], [kb, b]) => b.games - a.games || b.wins - a.wins || a.first - b.first || (ka < kb ? -1 : ka > kb ? 1 : 0));
  return ranked.slice(0, CHOICES_MAX).map(([, g]) => ({ value: g.value, games: g.games, wins: g.wins }));
}

const validStart = (s: readonly number[]): boolean => s.length >= 1 && s.length <= START_ITEMS_MAX && s.every((i) => isInt(i, 1, ID_MAX));

/** The greedy core: the most frequent first completed item, then the most frequent second among the rows holding it, then the third. Ties: the lower id. */
function coreOf(rows: readonly BuildRow[], completed: ReadonlySet<number>): number[] {
  let pool = rows.map((r) => [...new Set(r.buys.filter((b) => completed.has(b)))]);   // a completed item bought twice counts once
  const core: number[] = [];
  for (let depth = 0; depth < CORE_ITEMS; depth++) {
    const counts = new Map<number, number>();
    for (const c of pool) if (c.length > depth) counts.set(c[depth], (counts.get(c[depth]) ?? 0) + 1);
    let best: number | null = null;
    for (const [id, n] of counts) if (best === null || n > counts.get(best)! || (n === counts.get(best) && id < best)) best = id;
    if (best === null) break;
    core.push(best);
    pool = pool.filter((c) => c[depth] === best);
  }
  return core;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 === 1 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

function entryOf(group: readonly BuildRow[], champion: number, completed: ReadonlySet<number>): BuildEntry {
  const csPerMin = median(group.filter((r) => r.win && r.seconds > 0).map((r) => r.cs / (r.seconds / 60)));
  const hasWin = group.some((r) => r.win && r.seconds > 0);
  const cs = Math.round(csPerMin * 10) / 10;
  return {
    games: group.length, wins: group.filter((r) => r.win).length, positionShare: Math.round((group.length / champion) * 100) / 100,
    runes: topChoices(group, (r) => (validPage(r.runes)
      ? { key: [r.runes.primary, r.runes.sub, ...r.runes.perks].join(","), value: r.runes, first: r.runes.perks[0] } : null))
      .map((c) => ({ primary: c.value.primary, sub: c.value.sub, perks: [...c.value.perks], games: c.games, wins: c.wins })),
    starts: topChoices(group, (r) => { const s = [...r.starts].sort((a, b) => a - b); return validStart(s) ? { key: s.join(","), value: s, first: s[0] } : null; })
      .map((c) => ({ items: c.value, games: c.games })),
    core: coreOf(group, completed),
    csPerMin: hasWin && cs <= CS_PER_MIN_MAX ? cs : null,
    lengths: LENGTH_BUCKETS.map(([from, to]) => {
      const inside = group.filter((r) => r.seconds >= from && (to === null || r.seconds < to));
      return { games: inside.length, wins: inside.filter((r) => r.win).length };
    }),
  };
}

/** The table of `rows`: entries per champion and position (BUILD_MIN_GAMES), matchups (MATCHUP_MIN_GAMES). Unknown champions are left out. */
export function aggregateBuilds(rows: readonly BuildRow[], completed: ReadonlySet<number>, meta: BuildsMeta): BuildsFile {
  const known = rows.filter((r) => r.champion !== UNKNOWN);
  const byChampion = new Map<string, number>();
  const groups = new Map<string, BuildRow[]>(), duels = new Map<string, BuildRow[]>();
  const push = (m: Map<string, BuildRow[]>, k: string, r: BuildRow): void => { const g = m.get(k); if (g) g.push(r); else m.set(k, [r]); };
  for (const r of known) {
    const c = buildKey(r.champion);
    byChampion.set(c, (byChampion.get(c) ?? 0) + 1);
    push(groups, `${c}:${r.position}`, r);
    if (r.opponent !== null && r.opponent !== UNKNOWN) push(duels, `${c}:${r.position}:${buildKey(r.opponent)}`, r);
  }
  const entries: BuildsFile["entries"] = {}, matchups: BuildsFile["matchups"] = {};
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!;
    if (group.length >= BUILD_MIN_GAMES) entries[key] = entryOf(group, byChampion.get(key.split(":")[0])!, completed);
  }
  for (const key of [...duels.keys()].sort()) {
    const group = duels.get(key)!;
    if (group.length >= MATCHUP_MIN_GAMES) matchups[key] = { games: group.length, wins: group.filter((r) => r.win).length };
  }
  return { v: 1, meta, entries, matchups };
}

/** The text of core/coach/builds.ts. Throws for a table the loader would refuse, so nothing off-shape is ever written. */
export function buildsModule(f: BuildsFile): string {
  if (loadBuilds(f) === null) throw new Error("buildsModule: the table is refused by loadBuilds");
  const { games, platform, tier, patch, builtAt } = f.meta;
  return `// Generated by scripts/coach-builds.ts on ${builtAt}; do not edit by hand. ${games} ranked games, ${platform}, ${tier}, patch ${patch}.\n`
    + `export const BUILDS: unknown = ${JSON.stringify(f, null, 2)};\n`;
}
