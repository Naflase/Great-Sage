// Maintainer-side client of Riot's public ranked data (league-v4, match-v5) and of Data Dragon's item prices.
// Run by hand through scripts/coach-matches.ts, never by the app, never shipped. Everything with a side effect
// (the clock, the network, the disk) is handed in, so the tests drive it with fakes and never touch Riot.
//
// The developer key travels only in the X-Riot-Token header, only to a *.api.riotgames.com address, and is
// never written or logged. PUUIDs are lookup keys held in memory for the length of one walk: no PUUID, Riot ID
// or name is ever logged or stored, and only the output of inspectMatch (identity-free) is handed to `save`.
import { buildRowsOf, COMPLETED_MIN_GOLD, type BuildRow } from "../../core/coach/buildData.js";
import { inspectMatch, REFUSALS, type StoredMatch } from "../../core/coach/matchData.js";

export const PLATFORMS = { euw1: "europe", eun1: "europe", na1: "americas", kr: "asia" } as const;
export type Platform = keyof typeof PLATFORMS;
export const TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND"] as const;
export const DIVISIONS = ["I", "II", "III", "IV"] as const;
export const LIMITS = [{ count: 20, ms: 1000 }, { count: 100, ms: 120_000 }] as const;  // a developer key's limits
export const KEY_SHAPE = /^RGAPI-[0-9a-f-]{36}$/;
export const DEFAULTS = { platform: "euw1", tier: "EMERALD", games: 2000 } as const;
export const GAMES_MAX = 20_000;
export const RETRIES = 3;                 // after the first try, on a 429
export const RETRY_AFTER_DEFAULT_S = 10;  // when Riot sends no Retry-After
export const RETRY_AFTER_MAX_S = 120;     // a longer pause than the longest window is never useful
export const MARGIN_MS = 50;              // added to each window, so clock jitter never lets one call too many through
export const PER_PLAYER = 10;             // newest ranked games taken from one player's list
export const PATCH_SAMPLE = 40;           // matches read before the most frequent patch is chosen
export const PAGES_MAX = 50;              // league pages read per division: the bound of a walk
export const STALE_AFTER = 200;           // games in a row on another patch, none kept in between, after which the folder's patch is called stale
export const STALE_LOG_EVERY = 50;        // progress line while only other-patch games are seen
export const ERRORS_MAX = 5;              // league pages in a row that fail (no answer) before the run ends as errors
export const DDRAGON = "https://ddragon.leagueoflegends.com";   // the only address that is not Riot's API, fetched without the key

export class KeyRefused extends Error {}

export interface HttpAnswer { status: number; body: string; retryAfter: number | null }   // retryAfter: seconds
export interface Http { get(url: string, headers: Record<string, string>): Promise<HttpAnswer> }
export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export interface Limiter { wait(): Promise<void> }
export interface Riot { json(url: string): Promise<unknown | null> }
export type Urls = ReturnType<typeof riotUrls>;

/** Sliding windows: a call goes out only when every window holds fewer than `count` calls. */
export function createLimiter(o: Clock, limits: ReadonlyArray<{ count: number; ms: number }> = LIMITS): Limiter {
  const sent: number[] = [];   // times of the calls still inside the longest window, oldest first
  const longest = Math.max(...limits.map((l) => l.ms)) + MARGIN_MS;
  return {
    async wait(): Promise<void> {
      for (;;) {
        const t = o.now();
        while (sent.length > 0 && sent[0] <= t - longest) sent.shift();
        let until = t;
        for (const { count, ms } of limits) {
          const recent = sent.filter((s) => s > t - ms - MARGIN_MS);
          if (recent.length >= count) until = Math.max(until, recent[recent.length - count] + ms + MARGIN_MS);
        }
        if (until <= t) break;
        await o.sleep(until - t);
      }
      sent.push(o.now());
    },
  };
}

export function riotUrls(p: Platform) {
  const platform = `https://${p}.api.riotgames.com`;
  const region = `https://${PLATFORMS[p]}.api.riotgames.com`;
  const id = (s: string): string => encodeURIComponent(s);
  return {
    entries: (tier: string, division: string, page: number): string =>
      `${platform}/lol/league/v4/entries/RANKED_SOLO_5x5/${id(tier)}/${id(division)}?page=${page}`,
    ids: (puuid: string, start: number): string =>
      `${region}/lol/match/v5/matches/by-puuid/${id(puuid)}/ids?queue=420&type=ranked&start=${start}&count=100`,
    match: (matchId: string): string => `${region}/lol/match/v5/matches/${id(matchId)}`,
    timeline: (matchId: string): string => `${region}/lol/match/v5/matches/${id(matchId)}/timeline`,
  };
}

const RIOT_HOST = /^https:\/\/[a-z0-9]+\.api\.riotgames\.com\//;

/** The key leaves this function only in the X-Riot-Token header of a Riot API address; `log` receives a status and a count only. */
export function createRiot(o: { key: string; http: Http; limiter: Limiter; sleep(ms: number): Promise<void>; log(line: string): void }): Riot {
  if (!KEY_SHAPE.test(o.key)) throw new KeyRefused("the developer key does not have the shape RGAPI-<uuid>");
  return {
    async json(url: string): Promise<unknown | null> {
      if (!RIOT_HOST.test(url)) throw new Error("refusing to send the developer key to an address that is not Riot's API");
      for (let attempt = 0; ; attempt++) {
        await o.limiter.wait();
        let answer: HttpAnswer;
        try {
          answer = await o.http.get(url, { "X-Riot-Token": o.key });
        } catch {
          o.log("error skip");
          return null;
        }
        if (answer.status === 401 || answer.status === 403) throw new KeyRefused(`Riot refused the developer key (${answer.status})`);
        if (answer.status === 429) {
          if (attempt >= RETRIES) { o.log("429 skip"); return null; }
          const wait = Math.min(RETRY_AFTER_MAX_S, answer.retryAfter ?? RETRY_AFTER_DEFAULT_S);
          o.log(`429 wait ${wait}s`);
          await o.sleep(wait * 1000);
          continue;
        }
        if (answer.status !== 200) { o.log(`${answer.status} skip`); return null; }
        try {
          return JSON.parse(answer.body);
        } catch {
          o.log("200 unreadable skip");
          return null;
        }
      }
    },
  };
}

/** The real transport over fetch. A redirect is an error: a custom header must never follow one to another host. */
export function createFetchHttp(fetchImpl: typeof fetch = fetch, timeoutMs = 30_000): Http {
  return {
    async get(url, headers): Promise<HttpAnswer> {
      const r = await fetchImpl(url, { headers, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      const ra = Number(r.headers.get("retry-after"));
      return { status: r.status, body: await r.text(), retryAfter: r.headers.get("retry-after") !== null && Number.isFinite(ra) && ra >= 0 ? ra : null };
    },
  };
}

// ---- options ---------------------------------------------------------------------------------------------

export const MATCHES_HELP = `usage: npm run coach:matches -- [--platform euw1|eun1|na1|kr] [--tier IRON..DIAMOND] [--games N]
  Fetches public ranked solo games (league-v4, match-v5 and timeline) with a Riot developer key and saves each one,
  identity-free, as data/coach/matchs/<id>.json.gz, next to the item prices of the patch and a manifest.json.
  --platform  default ${DEFAULTS.platform}
  --tier      default ${DEFAULTS.tier} (divisions I to IV)
  --games     games to have in the folder, default ${DEFAULTS.games}, at most ${GAMES_MAX}
  --help      print this and exit
  The key is read from RIOT_API_KEY (RGAPI-...), sent only in the X-Riot-Token header, never written or logged.
  About two calls per game: 2000 games take about 90 minutes at a developer key's limits. Ctrl-C keeps what is saved.`;

export type MatchesArgs =
  | { kind: "help" } | { kind: "error"; message: string }
  | { kind: "run"; platform: Platform; tier: (typeof TIERS)[number]; games: number };

/** Pure: reads no environment, no disk, no network. */
export function matchesArgs(argv: readonly string[]): MatchesArgs {
  if (argv.includes("--help") || argv.includes("-h")) return { kind: "help" };
  let platform: string = DEFAULTS.platform, tier: string = DEFAULTS.tier, games: number = DEFAULTS.games;
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i], value = argv[i + 1];
    if (flag !== "--platform" && flag !== "--tier" && flag !== "--games") return { kind: "error", message: `unknown option at position ${i + 1}` };   // never echo it: it could be a key pasted by mistake
    if (value === undefined) return { kind: "error", message: `${flag} needs a value` };
    if (flag === "--platform") platform = value;
    else if (flag === "--tier") tier = value.toUpperCase();
    else games = /^\d{1,6}$/.test(value) ? Number(value) : NaN;
  }
  if (!Object.hasOwn(PLATFORMS, platform)) return { kind: "error", message: `--platform must be one of ${Object.keys(PLATFORMS).join(", ")}` };
  if (!(TIERS as readonly string[]).includes(tier)) return { kind: "error", message: `--tier must be one of ${TIERS.join(", ")}` };
  if (!Number.isSafeInteger(games) || games < 1 || games > GAMES_MAX) return { kind: "error", message: `--games must be a whole number from 1 to ${GAMES_MAX}` };
  return { kind: "run", platform: platform as Platform, tier: tier as (typeof TIERS)[number], games };
}

// ---- the walk --------------------------------------------------------------------------------------------

const PUUID = /^[\w-]{1,100}$/;
const MATCH_ID = /^[A-Z0-9]{2,6}_\d{1,15}$/;
const VERSION = /^(\d{1,3})\.(\d{1,3})(\.|$)/;
const own = (o: unknown, k: string): unknown => (typeof o === "object" && o !== null && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined);

/** `14.23` from a match-v5 answer's gameVersion, or null. */
export function patchOf(match: unknown): string | null {
  const v = own(own(match, "info"), "gameVersion");
  const m = typeof v === "string" ? VERSION.exec(v) : null;
  return m === null ? null : `${m[1]}.${m[2]}`;
}

/** The most frequent patch; a tie goes to the newer one. null for none. */
export function pickPatch(patches: ReadonlyArray<string | null>): string | null {
  const n = new Map<string, number>();
  for (const p of patches) if (p !== null) n.set(p, (n.get(p) ?? 0) + 1);
  const key = (p: string): number => { const [a, b] = p.split(".").map(Number); return a * 1000 + b; };
  let best: string | null = null;
  for (const [p, c] of n) if (best === null || c > n.get(best)! || (c === n.get(best)! && key(p) > key(best))) best = p;
  return best;
}

export interface Tally {
  patch: string | null; players: number; candidates: number; kept: number; existing: number; unavailable: number; otherPatch: number;
  noBuild: number;                                     // kept games whose build rows could not be built (a role missing, a count off the rules)
  refused: Record<string, number>; skipped: Record<string, number>;
  wanted: number; total: number;                       // the games wanted in the folder, and the folder's count at the end
  pageErrors: number;                                  // league pages that got no answer (each is retried on the next round)
  ended: "full" | "interrupted" | "exhausted" | "stale" | "errors";   // why the walk stopped
}

/** The ids that have both their match and their build rows: the games the folder counts as done. A game saved before the build rows existed is not one. */
export function completeIds(matches: ReadonlySet<string>, builds: ReadonlySet<string>): Set<string> {
  return new Set([...matches].filter((id) => builds.has(id)));
}

/**
 * Walks the league lazily, page by page (the four divisions in turn) and player by player, and reads each player's
 * newest ranked games as they come: the match answer first (its patch), the timeline only for the chosen patch, then
 * `save` gets the identity-free StoredMatch, then `saveBuild` (when given) the game's ten build rows, or an empty list when they cannot be built. It stops as soon as the folder holds `games` (`already` + kept), `stop()`
 * says so (Ctrl-C), or the league pages are exhausted (PAGES_MAX bounds it). A division closes only on an empty page; a
 * page with no answer is retried on the next round, and ERRORS_MAX of them in a row end the run ("errors"). STALE_AFTER
 * games in a row on another patch with none kept end it too ("stale": a pinned patch no longer played). An id seen in
 * this run, saved, refused or on another patch, is never fetched twice. `have(id)` says whether an id is in the folder already; `patch` pins the
 * patch of a folder that has a manifest. A KeyRefused thrown by `riot` is not caught.
 */
export async function gather(o: {
  riot: Riot; urls: Urls; tier: string; games: number; already: number; have(id: string): boolean; save(m: StoredMatch): void;
  saveBuild?(id: string, rows: BuildRow[]): void;
  patch?: string | null; stop?(): boolean; pagesMax?: number; log(line: string): void;
}): Promise<Tally> {
  const t: Tally = {
    patch: o.patch ?? null, players: 0, candidates: 0, kept: 0, existing: 0, unavailable: 0, otherPatch: 0, noBuild: 0, refused: {}, skipped: {},
    wanted: o.games, total: o.already, pageErrors: 0, ended: "exhausted",
  };
  let staleRun = 0;                         // games in a row on another patch, none kept in between
  let failing = 0;                          // league pages in a row with no answer
  const stopped = (): boolean => o.stop?.() === true;
  const full = (): boolean => o.already + t.kept >= o.games;
  const stale = (): boolean => staleRun >= STALE_AFTER;
  const broken = (): boolean => failing >= ERRORS_MAX;
  const done = (): boolean => full() || stopped() || stale() || broken();
  const finish = (): Tally => {
    t.total = o.already + t.kept;
    t.ended = full() ? "full" : stopped() ? "interrupted" : stale() ? "stale" : broken() ? "errors" : "exhausted";
    return t;
  };
  const otherPatch = (): void => {
    t.otherPatch++;
    if (++staleRun % STALE_LOG_EVERY === 0 && !stale()) o.log(`${staleRun} games in a row on another patch, none kept`);
  };

  const take = async (id: string, match: unknown): Promise<void> => {
    if (t.patch === null) { t.refused.version = (t.refused.version ?? 0) + 1; return; }   // no readable version in the sample
    if (patchOf(match) !== t.patch) { otherPatch(); return; }
    const timeline = await o.riot.json(o.urls.timeline(id));
    if (timeline === null) { t.unavailable++; return; }
    const r = inspectMatch(match, timeline);
    if (r.stored === null) {
      const code = r.refused ?? "shape";
      t.refused[code] = (t.refused[code] ?? 0) + 1;
      return;
    }
    if (r.stored.patch !== t.patch) { otherPatch(); return; }
    o.save(r.stored);
    if (o.saveBuild !== undefined) {
      const rows = buildRowsOf(match, timeline);
      if (rows === null) t.noBuild++;
      o.saveBuild(id, rows ?? []);   // an empty list marks the game as seen, so a later run does not fetch it again for nothing
    }
    t.kept++;
    staleRun = 0;
    for (const [k, n] of Object.entries(r.skipped)) t.skipped[k] = (t.skipped[k] ?? 0) + n;
    if (t.kept % 25 === 0) o.log(`${t.kept} games kept`);
  };

  const held: Array<{ id: string; match: unknown }> = [];   // the sample read before the patch is chosen
  const release = async (): Promise<void> => {
    t.patch = pickPatch(held.map((h) => patchOf(h.match)));
    for (const h of held.splice(0)) { if (done()) break; await take(h.id, h.match); }
  };
  const seen = new Set<string>(), players = new Set<string>();
  const visit = async (id: string): Promise<void> => {
    if (seen.has(id)) return;
    seen.add(id);
    t.candidates++;
    if (o.have(id)) { t.existing++; return; }
    const match = await o.riot.json(o.urls.match(id));
    if (match === null) { t.unavailable++; return; }
    if (t.patch !== null) { await take(id, match); return; }
    held.push({ id, match });
    if (held.length >= PATCH_SAMPLE) await release();
  };

  const pagesMax = o.pagesMax ?? PAGES_MAX;
  const next = new Map<string, number>(DIVISIONS.map((d) => [d, 1]));   // the page each open division reads next
  walk: while (next.size > 0) {
    for (const division of [...next.keys()]) {
      if (done()) break walk;
      const page = next.get(division)!;
      const entries = await o.riot.json(o.urls.entries(o.tier, division, page));
      if (entries === null) { t.pageErrors++; failing++; continue; }   // not closed: the same page is retried on the next round
      failing = 0;
      if (!Array.isArray(entries) || entries.length === 0) { next.delete(division); continue; }   // a genuinely empty page closes it
      if (page >= pagesMax) next.delete(division); else next.set(division, page + 1);
      for (const e of entries) {
        if (done()) break walk;
        const puuid = own(e, "puuid");
        if (typeof puuid !== "string" || !PUUID.test(puuid) || players.has(puuid)) continue;
        players.add(puuid);
        t.players++;
        const list = await o.riot.json(o.urls.ids(puuid, 0));
        if (!Array.isArray(list)) continue;
        for (const id of list.slice(0, PER_PLAYER)) {
          if (done()) break walk;
          if (typeof id === "string" && MATCH_ID.test(id)) await visit(id);
        }
      }
    }
  }
  if (held.length > 0 && !stopped()) await release();
  o.log(`${t.players} players, ${t.candidates} games seen`);
  return finish();
}

const KEY_OK = /^[A-Za-z0-9_:.-]{1,60}$/;

/** What the run prints at the end: counts and reason codes only. */
export function summaryLines(t: Tally): string[] {
  const lines = [`kept ${t.kept} games${t.patch === null ? "" : `, patch ${t.patch}`}`];
  if (t.existing > 0) lines.push(`already in the folder: ${t.existing} of the games seen`);
  if (t.otherPatch > 0) lines.push(`on another patch: ${t.otherPatch}`);
  if (t.unavailable > 0) lines.push(`unavailable: ${t.unavailable}`);
  if (t.noBuild > 0) lines.push(`games kept without build rows: ${t.noBuild}`);
  const refused = REFUSALS.filter((r) => (t.refused[r] ?? 0) > 0);
  lines.push(refused.length === 0 ? "refused: none" : `refused: ${refused.map((r) => `${r} ${t.refused[r]}`).join(", ")}`);
  const skipped = Object.entries(t.skipped).filter(([, n]) => n > 0);
  if (skipped.length > 0) lines.push(`skipped events in the kept games: ${skipped.map(([k, n]) => `${KEY_OK.test(k) ? k : "other"} ${n}`).join(", ")}`);
  if (t.pageErrors > 0) lines.push(`league pages with no answer: ${t.pageErrors}`);
  if (t.ended === "stale") lines.push(`the folder's patch${t.patch === null ? "" : ` (${t.patch})`} is no longer the one played: ${STALE_AFTER} games in a row were on another patch and none was kept. Start a new set: move or delete the old data/coach/matchs and data/coach/builds folders (the build rows go with their games), then run it again; ${t.total} of the ${t.wanted} games wanted are in the old one`);
  else if (t.ended === "errors") lines.push(`stopped after ${ERRORS_MAX} league pages in a row got no answer (Riot unreachable, rate-limited or down): ${t.total} of the ${t.wanted} games wanted are in the folder; run it again later`);
  else if (t.ended === "exhausted") lines.push(`the league pages are exhausted: ${t.total} of the ${t.wanted} games wanted are in the folder; run it again later for newer games`);
  else if (t.ended === "interrupted") lines.push(`interrupted: ${t.total} of the ${t.wanted} games wanted are in the folder`);
  else lines.push(`done: ${t.total} games in the folder`);
  return lines;
}

// ---- Data Dragon -----------------------------------------------------------------------------------------

export interface ItemPrices { patch: string; version: string; prices: Record<string, number>; consumables: number[]; completed: number[] }
const DD_VERSION = /^\d{1,3}(\.\d{1,3}){1,3}$/;
const ITEM_ID = /^\d{1,6}$/;

/** A finished item of Summoner's Rift: for sale, built into nothing, at least COMPLETED_MIN_GOLD, neither used up nor a trinket. To confirm (T20): no real item.json has been read. */
function isCompleted(item: unknown, total: number): boolean {
  const into = own(item, "into"), tags = own(item, "tags");
  return own(own(item, "gold"), "purchasable") === true && own(own(item, "maps"), "11") === true
    && (into === undefined || (Array.isArray(into) && into.length === 0)) && total >= COMPLETED_MIN_GOLD && own(item, "consumed") !== true
    && !(Array.isArray(tags) && tags.some((t) => t === "Consumable" || t === "Trinket"));
}

/** Data Dragon's item.json of `patch`: gold.total of each item, the ids flagged `consumed`, and the completed items. Fetched without the key. */
export async function fetchItemPrices(http: Http, patch: string): Promise<ItemPrices> {
  const get = async (url: string): Promise<unknown> => {
    const r = await http.get(url, {});
    if (r.status !== 200) throw new Error(`Data Dragon answered ${r.status}`);
    return JSON.parse(r.body);
  };
  const versions = await get(`${DDRAGON}/api/versions.json`);
  const version = Array.isArray(versions) ? versions.find((v): v is string => typeof v === "string" && DD_VERSION.test(v) && v.startsWith(`${patch}.`)) : undefined;
  if (version === undefined) throw new Error(`Data Dragon has no version for patch ${patch}`);
  const data = own(await get(`${DDRAGON}/cdn/${version}/data/en_US/item.json`), "data");
  if (typeof data !== "object" || data === null) throw new Error("Data Dragon's item.json has no data");
  const prices: Record<string, number> = {};
  const consumables: number[] = [], completed: number[] = [];
  for (const [id, item] of Object.entries(data)) {
    if (!ITEM_ID.test(id)) continue;
    const total = own(own(item, "gold"), "total");
    if (typeof total !== "number" || !Number.isFinite(total) || total < 0) continue;
    prices[id] = total;
    if (own(item, "consumed") === true) consumables.push(Number(id));
    if (isCompleted(item, total)) completed.push(Number(id));
  }
  if (Object.keys(prices).length === 0) throw new Error("Data Dragon's item.json holds no price");
  return { patch, version, prices, consumables, completed };
}
