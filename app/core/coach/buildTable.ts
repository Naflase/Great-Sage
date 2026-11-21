// The builds table: per champion and position, the rune pages, starting items, core items, CS target and
// win rates by game length, aggregated from public games; per matchup, a win count. The table is committed
// data (builds.ts, empty until T20). It comes only through loadBuilds, which never throws and refuses the
// whole table on anything off-shape, as plan 22's loadWinModel does.
import type { Position } from "./liveData.js";

export const BUILD_MIN_GAMES = 20; export const MATCHUP_MIN_GAMES = 30; export const BUCKET_MIN_GAMES = 15; export const CHOICES_MAX = 3;
export const LENGTH_BUCKETS = [[0, 1500], [1500, 2100], [2100, null]] as const;   // game seconds: before 25 min, 25 to 35, after 35
export type Length = "early" | "mid" | "late";
export const LENGTHS: readonly Length[] = ["early", "mid", "late"];
export interface RuneChoice { primary: number; sub: number; perks: number[]; games: number; wins: number }   // perks: 9 ids, the client's order
export interface StartChoice { items: number[]; games: number }                                            // sorted ids, one per copy
export interface BuildEntry { games: number; wins: number; positionShare: number; runes: RuneChoice[]; starts: StartChoice[];
  core: number[]; csPerMin: number | null; lengths: Array<{ games: number; wins: number }> }               // lengths: one per LENGTH_BUCKETS
export interface BuildsMeta { patch: string | null; platform: string | null; tier: string | null; games: number; builtAt: string | null }
export interface BuildsFile { v: 1; meta: BuildsMeta; entries: Record<string, BuildEntry>; matchups: Record<string, { games: number; wins: number }> }
export interface Builds {
  meta: BuildsMeta;
  entry(champion: string, position: Position): BuildEntry | null;
  matchup(champion: string, position: Position, opponent: string): { games: number; wins: number } | null;
  share(champion: string, position: Position): number;                  // 0 when unknown
}

export const buildKey = (champion: string): string => champion.toLowerCase();   // « FiddleSticks » and « Fiddlesticks » meet

const COUNT_MAX = 1e9;   // sanity cap on any count, far above any real number of games
const ENTRIES_MAX = 2000; const MATCHUPS_MAX = 20_000; const PERKS = 9; const START_ITEMS_MAX = 6; const CORE_MAX = 3; const CS_MAX = 15;
const META_TEXT = /^[\w.:-]{1,40}$/;
const ENTRY_KEY = /^[a-z0-9]{1,30}:(TOP|JUNGLE|MIDDLE|BOTTOM|UTILITY)$/;
const MATCHUP_KEY = /^[a-z0-9]{1,30}:(TOP|JUNGLE|MIDDLE|BOTTOM|UTILITY):[a-z0-9]{1,30}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= COUNT_MAX;
const id = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const metaText = (v: unknown): v is string | null => v === null || (typeof v === "string" && META_TEXT.test(v));
/** Exactly these own keys, no more (a « __proto__ » own key is an extra key), none missing. */
const shaped = (o: Obj, keys: readonly string[]): boolean => {
  const keysOwn = Reflect.ownKeys(o);
  return keysOwn.length === keys.length && keys.every((k) => Object.hasOwn(o, k));
};
const ids = (v: unknown, min: number, max: number): number[] | null => {
  if (!Array.isArray(v) || v.length < min || v.length > max) return null;
  const list = [...v];   // the copy turns holes into undefined
  return list.every(id) ? list : null;
};
const list = (v: unknown, max: number): unknown[] | null => (Array.isArray(v) && v.length <= max ? [...v] : null);
const record = (o: unknown): Obj | null => (isObj(o) && Reflect.ownKeys(o).every((k) => typeof k === "string") ? o : null);

/** What the loader returns is shared by every consumer: nobody can change it in place. */
function deepFreeze<T>(o: T): T {
  if (typeof o === "object" && o !== null) {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

function readRate(v: unknown, min: number): { games: number; wins: number } | null {
  if (!isObj(v) || !shaped(v, ["games", "wins"])) return null;
  const games = own(v, "games"), wins = own(v, "wins");
  return count(games) && count(wins) && games >= min && wins <= games ? { games, wins } : null;
}

function readRune(v: unknown): RuneChoice | null {
  if (!isObj(v) || !shaped(v, ["primary", "sub", "perks", "games", "wins"])) return null;
  const primary = own(v, "primary"), sub = own(v, "sub"), games = own(v, "games"), wins = own(v, "wins");
  const perks = ids(own(v, "perks"), PERKS, PERKS);
  if (!id(primary) || !id(sub) || primary === sub || perks === null || !count(games) || games < 1 || !count(wins) || wins > games) return null;
  return { primary, sub, perks, games, wins };
}

function readStart(v: unknown): StartChoice | null {
  if (!isObj(v) || !shaped(v, ["items", "games"])) return null;
  const items = ids(own(v, "items"), 1, START_ITEMS_MAX), games = own(v, "games");
  return items !== null && count(games) && games >= 1 ? { items, games } : null;
}

function readEntry(v: unknown): BuildEntry | null {
  if (!isObj(v) || !shaped(v, ["games", "wins", "positionShare", "runes", "starts", "core", "csPerMin", "lengths"])) return null;
  const games = own(v, "games"), wins = own(v, "wins"), share = own(v, "positionShare"), cs = own(v, "csPerMin");
  if (!count(games) || games < BUILD_MIN_GAMES || !count(wins) || wins > games) return null;
  if (typeof share !== "number" || !(share >= 0 && share <= 1)) return null;
  if (!(cs === null || (typeof cs === "number" && cs >= 0 && cs <= CS_MAX))) return null;
  const rawRunes = list(own(v, "runes"), CHOICES_MAX), rawStarts = list(own(v, "starts"), CHOICES_MAX);
  const core = ids(own(v, "core"), 0, CORE_MAX), rawLengths = list(own(v, "lengths"), LENGTH_BUCKETS.length);
  if (rawRunes === null || rawStarts === null || core === null || rawLengths === null || rawLengths.length !== LENGTH_BUCKETS.length) return null;
  const runes: RuneChoice[] = [], starts: StartChoice[] = [], lengths: Array<{ games: number; wins: number }> = [];
  for (const r of rawRunes) { const x = readRune(r); if (x === null || x.games > games) return null; runes.push(x); }
  for (const s of rawStarts) { const x = readStart(s); if (x === null || x.games > games) return null; starts.push(x); }
  for (const l of rawLengths) { const x = readRate(l, 0); if (x === null) return null; lengths.push(x); }
  return { games, wins, positionShare: share, runes, starts, core, csPerMin: cs, lengths };
}

function readMeta(v: unknown): BuildsMeta | null {
  if (!isObj(v) || !shaped(v, ["patch", "platform", "tier", "games", "builtAt"])) return null;
  const patch = own(v, "patch"), platform = own(v, "platform"), tier = own(v, "tier"), games = own(v, "games"), builtAt = own(v, "builtAt");
  if (!metaText(patch) || !metaText(platform) || !metaText(tier) || !count(games)) return null;
  if (!(builtAt === null || (typeof builtAt === "string" && ISO_DATE.test(builtAt) && !Number.isNaN(Date.parse(builtAt))))) return null;
  return { patch, platform, tier, games, builtAt };
}

function read(raw: unknown): Builds | null {
  if (!isObj(raw) || !shaped(raw, ["v", "meta", "entries", "matchups"]) || own(raw, "v") !== 1) return null;
  const meta = readMeta(own(raw, "meta"));
  const rawEntries = record(own(raw, "entries")), rawMatchups = record(own(raw, "matchups"));
  if (meta === null || rawEntries === null || rawMatchups === null) return null;
  const entryKeys = Object.keys(rawEntries), matchupKeys = Object.keys(rawMatchups);
  if (entryKeys.length !== Reflect.ownKeys(rawEntries).length || matchupKeys.length !== Reflect.ownKeys(rawMatchups).length) return null;   // a non-enumerable own key
  if (entryKeys.length > ENTRIES_MAX || matchupKeys.length > MATCHUPS_MAX) return null;
  const entries = new Map<string, BuildEntry>(), matchups = new Map<string, { games: number; wins: number }>();
  for (const k of entryKeys) {
    const entry = ENTRY_KEY.test(k) ? readEntry(own(rawEntries, k)) : null;
    if (entry === null) return null;
    entries.set(k, deepFreeze(entry));
  }
  for (const k of matchupKeys) {
    const matchup = MATCHUP_KEY.test(k) ? readRate(own(rawMatchups, k), MATCHUP_MIN_GAMES) : null;
    if (matchup === null) return null;
    matchups.set(k, deepFreeze(matchup));
  }
  const entry = (champion: string, position: Position): BuildEntry | null => entries.get(`${buildKey(champion)}:${position}`) ?? null;
  return Object.freeze({
    meta: deepFreeze(meta),
    entry,
    matchup: (champion: string, position: Position, opponent: string) => matchups.get(`${buildKey(champion)}:${position}:${buildKey(opponent)}`) ?? null,
    share: (champion: string, position: Position) => entry(champion, position)?.positionShare ?? 0,
  });
}

/** A checked table, or null for anything off-shape; never throws. */
export function loadBuilds(raw: unknown): Builds | null {
  try {
    return read(raw);
  } catch {
    return null;
  }
}

export const EMPTY_BUILDS: Builds = deepFreeze({
  meta: { patch: null, platform: null, tier: null, games: 0, builtAt: null },
  entry: () => null,
  matchup: () => null,
  share: () => 0,
});
