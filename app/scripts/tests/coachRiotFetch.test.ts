// The maintainer's Riot client, tested with a fake Http and a fake clock: nothing here reaches Riot or Data Dragon.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { inspectMatch } from "../../core/coach/matchData.js";
import { rawMatch, rawTimeline } from "../../core/tests/coachMatchFixture.js";
import {
  createFetchHttp, createLimiter, createRiot, DDRAGON, fetchItemPrices, gather, KEY_SHAPE, KeyRefused, LIMITS, leaguePuuids, matchesArgs,
  patchOf, pickPatch, PLATFORMS, riotUrls, summaryLines, TIERS, DIVISIONS, type Http, type HttpAnswer, type Riot,
} from "../coach/riotFetch.js";
import { dataDir, DIR_MODE, ensureDir, FILE_MODE, readManifest, readMatches, readPrices, saveManifest, saveMatch, savePrices, savedIds } from "../coach/store.js";

const KEY = "RGAPI-12345678-abcd-ef01-2345-6789abcdef01";
const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, "../..");

/** A clock only `sleep` moves. */
function clock(start = 0) {
  let t = start;
  const slept: number[] = [];
  return { now: () => t, sleep: async (ms: number) => { slept.push(ms); t += ms; }, slept, set: (v: number) => { t = v; } };
}

type Seen = { url: string; headers: Record<string, string> };
/** A fake Http: answers from `script` (a list, then the last answer repeats, or a function of the URL). */
function fakeHttp(script: HttpAnswer[] | ((url: string) => HttpAnswer | Error)) {
  const seen: Seen[] = [];
  let i = 0;
  const http: Http = {
    async get(url, headers) {
      seen.push({ url, headers });
      const a = typeof script === "function" ? script(url) : script[Math.min(i++, script.length - 1)];
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return { http, seen };
}
const ok = (body: unknown): HttpAnswer => ({ status: 200, body: JSON.stringify(body), retryAfter: null });
const status = (s: number, retryAfter: number | null = null): HttpAnswer => ({ status: s, body: "", retryAfter });

function riotWith(script: HttpAnswer[] | ((url: string) => HttpAnswer | Error), key = KEY) {
  const c = clock();
  const logs: string[] = [];
  const f = fakeHttp(script);
  const riot = createRiot({ key, http: f.http, limiter: createLimiter(c), sleep: c.sleep, log: (l) => logs.push(l) });
  return { riot, c, logs, ...f };
}

const urls = riotUrls("euw1");

describe("the limiter", () => {
  it("never lets 21 calls through in one second, nor 101 in two minutes", async () => {
    const c = clock();
    const limiter = createLimiter(c);
    const times: number[] = [];
    for (let i = 0; i < 400; i++) { await limiter.wait(); times.push(c.now()); }
    const inside = (t: number, ms: number): number => times.filter((x) => x >= t && x < t + ms).length;
    for (const t of times) {
      expect(inside(t, 1000)).toBeLessThanOrEqual(LIMITS[0].count);
      expect(inside(t, 120_000)).toBeLessThanOrEqual(LIMITS[1].count);
    }
    expect(times[20]).toBeGreaterThanOrEqual(1000);    // the 21st call waits for the first second to pass
    expect(times[100]).toBeGreaterThanOrEqual(120_000); // the 101st waits for the two minutes
  });

  it("lets a call through at once when the windows are empty, and again after a long pause", async () => {
    const c = clock(5000);
    const limiter = createLimiter(c);
    await limiter.wait();
    expect(c.slept).toEqual([]);
    c.set(900_000);
    for (let i = 0; i < 20; i++) await limiter.wait();
    expect(c.slept).toEqual([]);
  });

  it("takes custom limits", async () => {
    const c = clock();
    const limiter = createLimiter(c, [{ count: 2, ms: 100 }]);
    for (let i = 0; i < 3; i++) await limiter.wait();
    expect(c.now()).toBeGreaterThanOrEqual(100);
  });
});

describe("the client", () => {
  it("the key travels only in X-Riot-Token, to Riot's API", async () => {
    const { riot, seen } = riotWith(() => ok({}));
    for (const u of [urls.entries("EMERALD", "I", 1), urls.ids("SECRET-PUUID", 0), urls.match("EUW1_1"), urls.timeline("EUW1_1")]) await riot.json(u);
    expect(seen).toHaveLength(4);
    for (const s of seen) {
      expect(s.url).not.toContain(KEY);
      expect(s.url).not.toContain("RGAPI");
      expect(s.headers).toEqual({ "X-Riot-Token": KEY });
    }
  });

  it("never sends the key to an address that is not Riot's API", async () => {
    const { riot, seen } = riotWith(() => ok({}));
    for (const u of ["https://example.com/x", "http://euw1.api.riotgames.com/x", "https://euw1.api.riotgames.com.evil.com/x", "https://ddragon.leagueoflegends.com/api/versions.json"]) {
      await expect(riot.json(u)).rejects.toThrow("not Riot's API");
    }
    expect(seen).toEqual([]);
  });

  it("nothing logged holds the key, a PUUID or a URL", async () => {
    const answers: Record<string, HttpAnswer | Error> = {
      [urls.ids("SECRET-PUUID", 0)]: status(404),
      [urls.match("EUW1_2")]: status(500),
      [urls.match("EUW1_3")]: new Error(`socket hang up on ${urls.match("EUW1_3")} with ${KEY}`),
      [urls.match("EUW1_4")]: { status: 200, body: "<html>", retryAfter: null },
      [urls.match("EUW1_5")]: status(429, 4),
    };
    const { riot, logs } = riotWith((u) => answers[u] ?? status(404));
    for (const u of Object.keys(answers)) await riot.json(u);
    expect(logs.length).toBeGreaterThan(5);
    for (const line of logs) {
      expect(line).not.toContain(KEY);
      expect(line).not.toContain("RGAPI");
      expect(line).not.toContain("SECRET-PUUID");
      expect(line).not.toMatch(/https?:|riotgames|\/lol\//);
      expect(line).toMatch(/^(\d{3} (wait \d+s|skip|unreadable skip)|error skip)$/);
    }
    expect(logs).toContain("404 skip");
    expect(logs).toContain("429 wait 4s");
  });

  it("a 429 waits Retry-After then retries, three times at most", async () => {
    const a = riotWith([status(429, 7), ok({ fine: true })]);
    expect(await a.riot.json(urls.match("EUW1_1"))).toEqual({ fine: true });
    expect(a.c.slept).toEqual([7000]);
    expect(a.seen).toHaveLength(2);

    const b = riotWith([status(429, 2)]);
    expect(await b.riot.json(urls.match("EUW1_1"))).toBeNull();
    expect(b.seen).toHaveLength(4);                       // the first try and three retries
    expect(b.c.slept.filter((ms) => ms === 2000)).toHaveLength(3);
  });

  it("a 429 without Retry-After waits 10 seconds, and never more than the long window", async () => {
    const a = riotWith([status(429), ok(1)]);
    await a.riot.json(urls.match("EUW1_1"));
    expect(a.c.slept).toEqual([10_000]);
    const b = riotWith([status(429, 99_999), ok(1)]);
    await b.riot.json(urls.match("EUW1_1"));
    expect(b.c.slept).toEqual([120_000]);
    expect(b.logs).toEqual(["429 wait 120s"]);
  });

  it("401 and 403 throw KeyRefused, and the message does not hold the key", async () => {
    for (const s of [401, 403]) {
      const { riot } = riotWith([status(s)]);
      const err = (await riot.json(urls.match("EUW1_1")).catch((e: unknown) => e)) as Error;
      expect(err).toBeInstanceOf(KeyRefused);
      expect(String(err.message)).not.toContain(KEY);
    }
  });

  it("404 and other errors give null", async () => {
    for (const a of [status(404), status(500), status(503), { status: 200, body: "not json", retryAfter: null }]) {
      expect(await riotWith([a]).riot.json(urls.match("EUW1_1"))).toBeNull();
    }
    expect(await riotWith(() => new Error("down")).riot.json(urls.match("EUW1_1"))).toBeNull();
  });

  it("a malformed key is refused", () => {
    expect(KEY_SHAPE.test(KEY)).toBe(true);
    for (const bad of ["", "RGAPI-abc", KEY.toUpperCase(), `${KEY} `, `x${KEY}`, "RGAPI-12345678-ABCD-EF01-2345-6789ABCDEF01", "sk-ant-123"]) {
      expect(KEY_SHAPE.test(bad)).toBe(false);
      expect(() => riotWith([ok(1)], bad)).toThrow(KeyRefused);
    }
  });

  it("every call goes through the limiter", async () => {
    const c = clock();
    const { http } = fakeHttp(() => ok(1));
    const riot = createRiot({ key: KEY, http, limiter: createLimiter(c), sleep: c.sleep, log: () => {} });
    for (let i = 0; i < 21; i++) await riot.json(urls.match("EUW1_1"));
    expect(c.now()).toBeGreaterThanOrEqual(1000);
  });
});

describe("the real transport", () => {
  it("follows no redirect, passes the headers, and reads Retry-After", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("body", { status: 429, headers: { "retry-after": "12" } });
    }) as unknown as typeof fetch;
    const a = await createFetchHttp(fake).get("https://euw1.api.riotgames.com/x", { "X-Riot-Token": KEY });
    expect(a).toEqual({ status: 429, body: "body", retryAfter: 12 });
    expect(calls[0].init.redirect).toBe("error");
    expect(calls[0].init.headers).toEqual({ "X-Riot-Token": KEY });
    const none = (async () => new Response("", { status: 200 })) as unknown as typeof fetch;
    expect((await createFetchHttp(none).get("https://x", {})).retryAfter).toBeNull();
    const junk = (async () => new Response("", { status: 429, headers: { "retry-after": "soon" } })) as unknown as typeof fetch;
    expect((await createFetchHttp(junk).get("https://x", {})).retryAfter).toBeNull();
  });
});

describe("the urls", () => {
  it("riotUrls('euw1') uses euw1 for the league and europe for the matches", () => {
    const u = riotUrls("euw1");
    expect(u.entries("EMERALD", "II", 3)).toBe("https://euw1.api.riotgames.com/lol/league/v4/entries/RANKED_SOLO_5x5/EMERALD/II?page=3");
    expect(u.ids("abc", 0)).toBe("https://europe.api.riotgames.com/lol/match/v5/matches/by-puuid/abc/ids?queue=420&type=ranked&start=0&count=100");
    expect(u.match("EUW1_7")).toBe("https://europe.api.riotgames.com/lol/match/v5/matches/EUW1_7");
    expect(u.timeline("EUW1_7")).toBe("https://europe.api.riotgames.com/lol/match/v5/matches/EUW1_7/timeline");
  });

  it("routes each platform to its region, and percent-encodes the PUUID", () => {
    expect(PLATFORMS).toEqual({ euw1: "europe", eun1: "europe", na1: "americas", kr: "asia" });
    expect(riotUrls("na1").match("NA1_1")).toContain("https://americas.api.riotgames.com/");
    expect(riotUrls("kr").entries("GOLD", "I", 1)).toContain("https://kr.api.riotgames.com/");
    expect(urls.ids("a/b?c d", 100)).toContain("/by-puuid/a%2Fb%3Fc%20d/ids?");
    expect(urls.ids("a/b", 100)).toContain("start=100");
  });

  it("the tiers and divisions are the plan's", () => {
    expect(TIERS).toEqual(["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND"]);
    expect(DIVISIONS).toEqual(["I", "II", "III", "IV"]);
    expect(LIMITS).toEqual([{ count: 20, ms: 1000 }, { count: 100, ms: 120_000 }]);
  });
});

describe("the options", () => {
  it("has defaults EUW, Emerald, 2000 games", () => {
    expect(matchesArgs([])).toEqual({ kind: "run", platform: "euw1", tier: "EMERALD", games: 2000 });
  });
  it("reads the three options", () => {
    expect(matchesArgs(["--platform", "kr", "--tier", "gold", "--games", "50"])).toEqual({ kind: "run", platform: "kr", tier: "GOLD", games: 50 });
  });
  it("refuses the unknown, the missing and the out of range", () => {
    for (const a of [["--platform", "xx"], ["--tier", "WOOD"], ["--games", "0"], ["--games", "abc"], ["--games", "99999999"], ["--games"], ["--key", "x"], ["stray"]]) {
      expect(matchesArgs(a).kind).toBe("error");
    }
  });
  it("--help wins", () => { expect(matchesArgs(["--games", "x", "--help"])).toEqual({ kind: "help" }); });
});

// ---- the walk ---------------------------------------------------------------------------------------------

/** A Riot that answers from a table of urls and records what it was asked. */
function fakeRiot(table: Record<string, unknown>): Riot & { asked: string[] } {
  const asked: string[] = [];
  return { asked, async json(url) { asked.push(url); return Object.hasOwn(table, url) ? table[url] : null; } };
}

describe("the league walk", () => {
  const entries = (...puuids: string[]) => puuids.map((puuid) => ({ puuid, leaguePoints: 10, summonerName: "NeverUsed" }));

  it("walks pages until an empty one, keeps PUUIDs distinct, a quarter of the want per division", async () => {
    const table: Record<string, unknown> = {
      [urls.entries("EMERALD", "I", 1)]: entries("p1", "p2", "p2"),
      [urls.entries("EMERALD", "I", 2)]: entries("p3"),
      [urls.entries("EMERALD", "I", 3)]: [],
      [urls.entries("EMERALD", "II", 1)]: entries("q1", "p1"),
      [urls.entries("EMERALD", "III", 1)]: entries("r1"),
    };
    const riot = fakeRiot(table);
    const got = await leaguePuuids(riot, urls, { tier: "EMERALD", want: 100 });
    expect(got).toEqual(["p1", "p2", "p3", "q1", "r1"]);
    expect(riot.asked).toContain(urls.entries("EMERALD", "I", 3));
    expect(riot.asked).not.toContain(urls.entries("EMERALD", "I", 4));
    expect(riot.asked).toContain(urls.entries("EMERALD", "IV", 1));   // an unanswered page is the end of a division
  });

  it("stops a division at its quarter of the want", async () => {
    const riot = fakeRiot({ [urls.entries("GOLD", "I", 1)]: entries("a", "b", "c", "d", "e", "f"), [urls.entries("GOLD", "I", 2)]: entries("g") });
    const got = await leaguePuuids(riot, urls, { tier: "GOLD", want: 8 });
    expect(got).toEqual(["a", "b"]);
    expect(riot.asked).not.toContain(urls.entries("GOLD", "I", 2));
  });

  it("ignores an entry without a usable puuid", async () => {
    const riot = fakeRiot({ [urls.entries("GOLD", "I", 1)]: [{ summonerId: "old" }, { puuid: 5 }, { puuid: "bad id!" }, { puuid: "ok-1" }, null, "x"] });
    expect(await leaguePuuids(riot, urls, { tier: "GOLD", want: 40 })).toEqual(["ok-1"]);
  });
});

describe("the patch", () => {
  it("is read from gameVersion", () => {
    expect(patchOf(rawMatch())).toBe("14.23");
    expect(patchOf(rawMatch({ gameVersion: "15.1" }))).toBe("15.1");
    for (const bad of [null, {}, { info: {} }, rawMatch({ gameVersion: "x" }), rawMatch({ gameVersion: 14 })]) expect(patchOf(bad)).toBeNull();
  });
  it("picks the most frequent, the newer on a tie, null for none", () => {
    expect(pickPatch(["14.22", "14.23", "14.23", null])).toBe("14.23");
    expect(pickPatch(["14.9", "14.10"])).toBe("14.10");
    expect(pickPatch([null, null])).toBeNull();
    expect(pickPatch([])).toBeNull();
  });
});

describe("gathering games", () => {
  const matchOf = (id: string, over: Record<string, unknown> = {}) => {
    const m = rawMatch(over);
    m.metadata.matchId = id;
    return m;
  };
  const timelineOf = (id: string) => {
    const t = rawTimeline();
    t.metadata.matchId = id;
    return t;
  };
  /** One division, two players sharing EUW1_1; `extra` adds answers. */
  function world(extra: Record<string, unknown> = {}) {
    const table: Record<string, unknown> = {
      [urls.entries("EMERALD", "I", 1)]: [{ puuid: "SECRET-PUUID-A" }, { puuid: "SECRET-PUUID-B" }],
      [urls.ids("SECRET-PUUID-A", 0)]: ["EUW1_1", "EUW1_2", "bad id"],
      [urls.ids("SECRET-PUUID-B", 0)]: ["EUW1_1", "EUW1_3", "EUW1_4"],
      [urls.match("EUW1_1")]: matchOf("EUW1_1"),
      [urls.timeline("EUW1_1")]: timelineOf("EUW1_1"),
      [urls.match("EUW1_2")]: matchOf("EUW1_2"),
      [urls.timeline("EUW1_2")]: timelineOf("EUW1_2"),
      [urls.match("EUW1_3")]: matchOf("EUW1_3", { gameVersion: "14.22.1.1" }),
      [urls.timeline("EUW1_3")]: timelineOf("EUW1_3"),
      ...extra,
    };
    return { riot: fakeRiot(table), saved: [] as string[], logs: [] as string[] };
  }
  const run = (w: ReturnType<typeof world>, over: Partial<Parameters<typeof gather>[0]> = {}) =>
    gather({
      riot: w.riot, urls, tier: "EMERALD", games: 100, already: 0, have: () => false,
      save: (m) => w.saved.push(JSON.stringify(m)), log: (l) => w.logs.push(l), ...over,
    });

  it("deduplicates ids, keeps the most frequent patch, never fetches the timeline of another patch", async () => {
    const w = world();
    const t = await run(w);
    expect(t.patch).toBe("14.23");
    expect(t.kept).toBe(2);
    expect(t.otherPatch).toBe(1);                                   // EUW1_3
    expect(t.unavailable).toBe(1);                                  // EUW1_4 has no answer
    expect(t.candidates).toBe(4);                                   // EUW1_1 once, the bad id dropped
    expect(w.riot.asked.filter((u) => u === urls.match("EUW1_1"))).toHaveLength(1);
    expect(w.riot.asked).not.toContain(urls.timeline("EUW1_3"));
    expect(w.saved).toHaveLength(2);
  });

  it("saves only identity-free stored matches, never a raw answer, and logs no identifier", async () => {
    const w = world();
    await run(w);
    for (const text of w.saved) {
      expect(text).not.toMatch(/SECRET|Joueur|puuid|riotId|summoner/i);
      expect(JSON.parse(text).v).toBe(1);
    }
    for (const line of w.logs) expect(line).not.toMatch(/SECRET|https?:|puuid/i);
  });

  it("counts a refused game by its reason code, and sums the skipped events of the kept ones", async () => {
    const w = world({ [urls.match("EUW1_2")]: matchOf("EUW1_2", { queueId: 450 }) });
    const t = await run(w);
    expect(t.kept).toBe(1);
    expect(t.refused).toEqual({ queue: 1 });
    const lines = summaryLines(t);
    expect(lines[0]).toBe("kept 1 games, patch 14.23");
    expect(lines).toContain("refused: queue 1");
    const direct = inspectMatch(rawMatch(), rawTimeline());
    expect(t.skipped).toEqual(direct.skipped);
    expect(Object.keys(direct.skipped).length).toBeGreaterThan(0);   // the fixture's default events include some it skips
    expect(lines.some((l) => l.startsWith("skipped events in the kept games:"))).toBe(true);
  });

  it("skips the ids already in the folder and stops when the folder has enough games", async () => {
    const w = world();
    const t = await run(w, { have: (id) => id === "EUW1_1" });
    expect(t.existing).toBe(1);
    expect(w.riot.asked).not.toContain(urls.match("EUW1_1"));
    const w2 = world();
    const t2 = await run(w2, { games: 3, already: 2 });
    expect(t2.kept).toBe(1);
    expect(w2.riot.asked).not.toContain(urls.match("EUW1_3"));
    const w3 = world();
    const t3 = await run(w3, { games: 2, already: 2 });
    expect(t3.kept).toBe(0);
    expect(w3.riot.asked).toEqual([]);
  });

  it("keeps the folder's patch when one is pinned", async () => {
    const w = world();
    const t = await run(w, { patch: "14.22" });
    expect(t.patch).toBe("14.22");
    expect(t.kept).toBe(1);          // only EUW1_3 is on that patch
    expect(t.otherPatch).toBe(2);
  });

  it("stops between calls when asked, keeping what is saved", async () => {
    const w = world();
    const t = await run(w, { stop: () => w.saved.length >= 1 });
    expect(t.kept).toBe(1);
    expect(w.saved).toHaveLength(1);
  });

  it("lets a refused key end the walk", async () => {
    const riot: Riot = { async json() { throw new KeyRefused("no"); } };
    await expect(gather({ riot, urls, tier: "EMERALD", games: 5, already: 0, have: () => false, save: () => {}, log: () => {} })).rejects.toBeInstanceOf(KeyRefused);
  });

  it("a game whose version cannot be read is never kept", async () => {
    const w = world({
      [urls.match("EUW1_1")]: matchOf("EUW1_1", { gameVersion: "x" }), [urls.match("EUW1_2")]: matchOf("EUW1_2", { gameVersion: "y" }),
    });
    const t = await run(w);
    expect(t.patch).toBe("14.22");   // the one readable version in the sample is the most frequent
    expect(t.kept).toBe(1);          // EUW1_3 alone
    expect(t.otherPatch).toBe(2);    // the two unreadable ones count as not on the patch
    expect(w.riot.asked).not.toContain(urls.timeline("EUW1_1"));
  });

  it("summaryLines prints counts and codes only", async () => {
    const w = world({ [urls.match("EUW1_2")]: matchOf("EUW1_2", { gameEndedInEarlySurrender: true }) });
    const lines = summaryLines(await run(w));
    expect(lines.join("\n")).not.toMatch(/SECRET|Joueur|https?:/);
    expect(lines).toContain("refused: surrender 1");
  });
});

// ---- Data Dragon ------------------------------------------------------------------------------------------

describe("Data Dragon prices", () => {
  const item = { data: { "1055": { gold: { total: 450 } }, "2003": { gold: { total: 50 }, consumed: true }, "3340": { gold: { total: 0 } }, x: { gold: { total: 1 } }, "1001": { gold: {} }, "1002": {} } };
  const dd = () => fakeHttp((u) => u.endsWith("versions.json") ? ok(["14.24.1", "14.23.1", "14.23.0", "14.22.1"]) : u.endsWith("/item.json") ? ok(item) : status(404));

  it("reads gold.total and the consumed flag, with no header, from the newest version of the patch", async () => {
    const f = dd();
    const p = await fetchItemPrices(f.http, "14.23");
    expect(p).toEqual({ patch: "14.23", version: "14.23.1", prices: { "1055": 450, "2003": 50, "3340": 0 }, consumables: [2003] });
    expect(f.seen.map((s) => s.url)).toEqual([`${DDRAGON}/api/versions.json`, `${DDRAGON}/cdn/14.23.1/data/en_US/item.json`]);
    for (const s of f.seen) expect(s.headers).toEqual({});
  });

  it("fails clearly for a patch Data Dragon does not know, or an answer that is not a price list", async () => {
    await expect(fetchItemPrices(dd().http, "13.1")).rejects.toThrow("no version for patch 13.1");
    await expect(fetchItemPrices(fakeHttp(() => status(503)).http, "14.23")).rejects.toThrow("503");
    const empty = fakeHttp((u) => u.endsWith("versions.json") ? ok(["14.23.1"]) : ok({ data: {} }));
    await expect(fetchItemPrices(empty.http, "14.23")).rejects.toThrow("no price");
  });
});

// ---- the data folder --------------------------------------------------------------------------------------

describe("the data folder", () => {
  const made: string[] = [];
  afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "coach-store-")); made.push(d); return d; };

  it("writes a gzipped identity-free match with mode 0600 in a 0700 folder, and reads it back", () => {
    const dir = join(tmp(), "data/coach/matchs");
    ensureDir(dir);
    const stored = inspectMatch(rawMatch(), rawTimeline()).stored!;
    saveMatch(dir, stored);
    expect(statSync(dir).mode & 0o777).toBe(DIR_MODE);
    const file = join(dir, "EUW1_7000000001.json.gz");
    expect(statSync(file).mode & 0o777).toBe(FILE_MODE);
    expect(gunzipSync(readFileSync(file)).toString()).not.toMatch(/SECRET|Joueur|puuid/i);
    expect(readdirSync(dir)).toEqual(["EUW1_7000000001.json.gz"]);   // no temporary file left
    expect([...savedIds(dir)]).toEqual(["EUW1_7000000001"]);
    expect(readMatches(dir)).toEqual({ matches: [stored], unreadable: 0 });
  });

  it("refuses an id that is not a match id, and counts a corrupt file as unreadable", () => {
    const dir = tmp();
    const stored = inspectMatch(rawMatch(), rawTimeline()).stored!;
    expect(() => saveMatch(dir, { ...stored, id: "../../x" })).toThrow();
    saveMatch(dir, stored);
    saveMatch(dir, { ...stored, id: "EUW1_2" });
    writeFileSync(join(dir, "EUW1_3.json.gz"), "not gzip");
    writeFileSync(join(dir, "EUW1_4.json.gz"), "");
    const r = readMatches(dir);
    expect(r.matches.map((m) => m.id).sort()).toEqual(["EUW1_2", "EUW1_7000000001"]);
    expect(r.unreadable).toBe(2);
  });

  it("round-trips the manifest and the prices, and refuses off-shape files", () => {
    const dir = tmp();
    expect(readManifest(dir)).toBeNull();
    expect(readPrices(dir, "14.23")).toBeNull();
    const manifest = { v: 1 as const, platform: "euw1", tier: "EMERALD", patch: "14.23", count: 2, fetchedAt: "2026-11-21T10:00:00.000Z" };
    saveManifest(dir, manifest);
    expect(readManifest(dir)).toEqual(manifest);
    savePrices(dir, { patch: "14.23", prices: { "1055": 450, "2003": 50 }, consumables: [2003] });
    const p = readPrices(dir, "14.23")!;
    expect(p.prices.get(1055)).toBe(450);
    expect([...p.consumables]).toEqual([2003]);
    expect(readPrices(dir, "14.22")).toBeNull();
    expect(statSync(join(dir, "manifest.json")).mode & 0o777).toBe(FILE_MODE);
    expect(() => savePrices(dir, { patch: "../x", prices: {}, consumables: [] })).toThrow();
  });
});

// ---- the shells -------------------------------------------------------------------------------------------

describe("the scripts' --help", () => {
  const tsx = join(appDir, "node_modules/.bin/tsx");
  for (const [script, mustSay] of [["coach-matches.ts", ["--platform", "--tier", "--games", "RIOT_API_KEY"]], ["coach-train.ts", ["--agree-without-consumables"]]] as const) {
    it(`${script} --help prints its options and exits 0 without a key, a data folder or a network`, () => {
      const empty = mkdtempSync(join(tmpdir(), "coach-help-"));
      try {
        const r = spawnSync(tsx, [join(appDir, "scripts", script), "--help"], {
          cwd: empty, encoding: "utf8", timeout: 60_000,
          env: { PATH: process.env.PATH, HOME: empty, SAGE_ROOT: join(empty, "nowhere") },   // no RIOT_API_KEY
        });
        expect(r.status).toBe(0);
        for (const word of mustSay) expect(r.stdout).toContain(word);
        expect(r.stdout).not.toMatch(/RGAPI-[0-9a-f-]{36}/);
        expect(existsSync(join(empty, "nowhere"))).toBe(false);
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });
  }

  it("coach-train.ts with no data folder says to run coach:matches, exits 1, and creates nothing", () => {
    const empty = mkdtempSync(join(tmpdir(), "coach-train-"));
    try {
      const r = spawnSync(tsx, [join(appDir, "scripts/coach-train.ts")], {
        cwd: empty, encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: empty, SAGE_ROOT: join(empty, "nowhere") },
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("coach:matches");
      expect(existsSync(join(empty, "nowhere"))).toBe(false);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("coach-matches.ts refuses a missing or malformed key before any network call, without echoing it", () => {
    const empty = mkdtempSync(join(tmpdir(), "coach-key-"));
    try {
      for (const key of [undefined, "RGAPI-not-a-key-SECRETSECRET"]) {
        const r = spawnSync(join(appDir, "node_modules/.bin/tsx"), [join(appDir, "scripts/coach-matches.ts"), "--games", "1"], {
          cwd: empty, encoding: "utf8", timeout: 60_000,
          env: { PATH: process.env.PATH, HOME: empty, SAGE_ROOT: join(empty, "nowhere"), ...(key ? { RIOT_API_KEY: key } : {}) },
        });
        expect(r.status).toBe(1);
        expect(r.stderr + r.stdout).not.toContain("SECRETSECRET");
        expect(r.stderr).toContain("RIOT_API_KEY");
        expect(existsSync(join(empty, "nowhere"))).toBe(false);
      }
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
