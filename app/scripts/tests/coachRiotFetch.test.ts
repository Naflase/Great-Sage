// The maintainer's Riot client, tested with a fake Http and a fake clock: nothing here reaches Riot or Data Dragon.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { inspectMatch } from "../../core/coach/matchData.js";
import { buildRowsOf, type BuildRow } from "../../core/coach/buildData.js";
import { loadBuilds } from "../../core/coach/buildTable.js";
import { rawMatch, rawParticipant, rawTimeline } from "../../core/tests/coachMatchFixture.js";
import {
  completeIds, createFetchHttp, createLimiter, createRiot, DDRAGON, fetchItemPrices, gather, KEY_SHAPE, KeyRefused, ERRORS_MAX, LIMITS, matchesArgs, PAGES_MAX, PER_PLAYER, STALE_AFTER, STALE_LOG_EVERY,
  patchOf, pickPatch, PLATFORMS, riotUrls, summaryLines, TIERS, DIVISIONS, type Http, type HttpAnswer, type Riot,
} from "../coach/riotFetch.js";
import {
  buildsDir, dataDir, DIR_MODE, doneIds, ensureDir, FILE_BYTES_MAX, FILE_MODE, JSON_BYTES_MAX, readBuildRows, readCompleted, readManifest, readMatches, readPrices,
  saveBuildRows, savedBuildIds, saveManifest, saveMatch, savePrices, savedIds,
} from "../coach/store.js";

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
/** How far over `count` the fullest window [t, t + ms) starting at a call goes: > 0 means the limit was broken. */
const worst = (times: number[], { count, ms }: { count: number; ms: number }): number =>
  Math.max(...times.map((t) => times.filter((x) => x >= t && x < t + ms).length)) - count;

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

  /** A deliberately wrong limiter: fixed buckets that reset at the window's end. It lets a burst straddling the reset through. */
  function fixedBucketLimiter(c: ReturnType<typeof clock>, { count, ms }: { count: number; ms: number }) {
    let start = -Infinity, n = 0;
    return {
      async wait(): Promise<void> {
        if (c.now() - start >= ms) { start = c.now(); n = 0; }
        if (n >= count) { await c.sleep(start + ms - c.now()); start = c.now(); n = 0; }
        n++;
      },
    };
  }
  /** `count - 1` calls at t = 0, one at `ms - 10`, then `count + 5` more from t = `ms`: the times of every call. */
  async function straddle(limiter: { wait(): Promise<void> }, c: ReturnType<typeof clock>, { count, ms }: { count: number; ms: number }): Promise<number[]> {
    const times: number[] = [];
    for (let i = 0; i < count - 1; i++) { await limiter.wait(); times.push(c.now()); }
    c.set(ms - 10);
    await limiter.wait(); times.push(c.now());
    c.set(ms);
    for (let i = 0; i < count + 5; i++) { await limiter.wait(); times.push(c.now()); }
    return times;
  }

  for (const limit of [LIMITS[0], { count: 100, ms: 120_000 }]) {
    it(`is a sliding window, not a bucket: ${limit.count - 1} calls at 0, one at ${limit.ms - 10}, then the next waits for the earliest to leave (${limit.ms} ms window)`, async () => {
      const c = clock();
      const times = await straddle(createLimiter(c, [limit]), c, limit);
      expect(times.slice(0, limit.count)).toEqual([...Array(limit.count - 1).fill(0), limit.ms - 10]);   // nothing waited yet
      expect(times[limit.count]).toBeGreaterThanOrEqual(limit.ms);     // the first call after the limit waits for the call at 0 to leave
      expect(worst(times, limit)).toBeLessThanOrEqual(0);              // no window [t, t + ms) ever holds count + 1 calls
    });

    it(`the same scenario breaks a fixed-bucket limiter (${limit.ms} ms window), so the test above can tell the two apart`, async () => {
      const c = clock();
      const times = await straddle(fixedBucketLimiter(c, limit), c, limit);
      expect(worst(times, limit)).toBeGreaterThan(0);
    });
  }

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
    for (const u of [
      "https://example.com/x", "http://euw1.api.riotgames.com/x", "https://euw1.api.riotgames.com.evil.com/x", "https://ddragon.leagueoflegends.com/api/versions.json",
      "https://evil.com/.api.riotgames.com/x", "https://api.riotgames.com.evil.com/x", "https://euw1.api.riotgames.com@evil.com/x",
      "https://euw1.api.riotgames.com:443/x", "https://EUW1.api.riotgames.com/x", "//euw1.api.riotgames.com/x", " https://euw1.api.riotgames.com/x",
    ]) {
      await expect(riot.json(u)).rejects.toThrow("not Riot's API");
    }
    expect(seen).toEqual([]);   // nothing was sent, so the key is in no recorded call
    expect(JSON.stringify(seen)).not.toContain(KEY);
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
  it("never echoes an option it does not know: a key pasted as an argument stays out of the message", () => {
    const pasted = "RGAPI-00000000-0000-0000-0000-000000000000";
    for (const argv of [["--games", "5", pasted], [pasted], ["--platform", "euw1", pasted, "x"], [`--${pasted}`, "1"]]) {
      const r = matchesArgs(argv);
      expect(r.kind).toBe("error");
      expect(JSON.stringify(r)).not.toContain("RGAPI");
      expect(JSON.stringify(r)).not.toContain("0000");
    }
    expect(matchesArgs(["--games", "5", pasted])).toEqual({ kind: "error", message: "unknown option at position 3" });
  });
});

// ---- the walk ---------------------------------------------------------------------------------------------

/** A Riot that answers from a table of urls and records what it was asked. */
function fakeRiot(table: Record<string, unknown>): Riot & { asked: string[] } {
  const asked: string[] = [];
  return { asked, async json(url) { asked.push(url); return Object.hasOwn(table, url) ? table[url] : null; } };
}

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
      [urls.entries("EMERALD", "I", 2)]: [], [urls.entries("EMERALD", "II", 1)]: [], [urls.entries("EMERALD", "III", 1)]: [], [urls.entries("EMERALD", "IV", 1)]: [],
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
    const t2 = await run(w2, { games: 3, already: 2, patch: "14.23" });   // the folder's patch is known: the first good game fills it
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

  describe("build rows", () => {
    const withBuilds = (w: ReturnType<typeof world>, order: string[] = []) => {
      const builds: Array<{ id: string; rows: BuildRow[] }> = [];
      return {
        builds, order,
        over: {
          save: (m: { id: string }) => { w.saved.push(JSON.stringify(m)); order.push(`save:${m.id}`); },
          saveBuild: (id: string, rows: BuildRow[]) => { builds.push({ id, rows }); order.push(`build:${id}`); },
        },
      };
    };

    it("gather calls saveBuild once per kept game, right after save, with ten identity-free rows", async () => {
      const w = world();
      const b = withBuilds(w);
      const t = await run(w, b.over);
      expect(t.kept).toBe(2);
      expect(t.noBuild).toBe(0);
      expect(b.order).toEqual(["save:EUW1_1", "build:EUW1_1", "save:EUW1_2", "build:EUW1_2"]);
      expect(b.builds.map((x) => x.id)).toEqual(["EUW1_1", "EUW1_2"]);
      for (const { rows } of b.builds) {
        expect(rows).toHaveLength(10);
        expect(JSON.stringify(rows)).not.toMatch(/SECRET|Joueur|puuid|riotId|summoner/i);
      }
      expect(b.builds[0].rows).toEqual(buildRowsOf(rawMatch(), rawTimeline()));
    });

    it("a game stored without its build rows is fetched again, and counted once", async () => {
      const stored = new Set(["EUW1_1", "EUW1_2"]), built = new Set(["EUW1_1"]);
      const done = completeIds(stored, built);
      expect([...done]).toEqual(["EUW1_1"]);
      const w = world();
      const b = withBuilds(w);
      const t = await run(w, { ...b.over, patch: "14.23", have: (id) => done.has(id), already: done.size, games: 2 });
      expect(t.existing).toBe(1);                                                   // EUW1_1 has both
      expect(w.riot.asked).not.toContain(urls.match("EUW1_1"));
      expect(w.riot.asked).toContain(urls.match("EUW1_2"));                         // saved before this plan: fetched again for its rows
      expect(b.builds.map((x) => x.id)).toEqual(["EUW1_2"]);
      expect(t.kept).toBe(1);
      expect(t.total).toBe(2);                                                      // 1 complete + 1 refetched, not 3
      expect(t.ended).toBe("full");
      expect(w.riot.asked).not.toContain(urls.match("EUW1_3"));
    });

    it("completeIds is the intersection, and a build file with no match file is not a game", () => {
      expect([...completeIds(new Set(["A_1", "A_2"]), new Set(["A_2", "A_3"]))]).toEqual(["A_2"]);
      expect(completeIds(new Set(), new Set(["A_1"])).size).toBe(0);
    });

    it("a game the training set keeps but whose rows cannot be built counts as noBuild and is marked as checked", async () => {
      const noRole = matchOf("EUW1_2", { participants: Array.from({ length: 10 }, (_, i) => rawParticipant(i + 1, i === 3 ? { teamPosition: "" } : {})) });
      const w = world({ [urls.match("EUW1_2")]: noRole });
      const b = withBuilds(w);
      const t = await run(w, b.over);
      expect(t.kept).toBe(2);
      expect(t.noBuild).toBe(1);
      expect(b.builds.map((x) => [x.id, x.rows.length])).toEqual([["EUW1_1", 10], ["EUW1_2", 0]]);   // the empty list says « seen, nothing to keep »
      expect(summaryLines(t)).toContain("games kept without build rows: 1");
      const clean = world();
      expect(summaryLines(await run(clean, withBuilds(clean).over)).join("\n")).not.toContain("without build rows");
    });

    it("without saveBuild the walk reads no build row and counts no noBuild", async () => {
      const w = world();
      const t = await run(w);
      expect(t.kept).toBe(2);
      expect(t.noBuild).toBe(0);
    });
  });
});

// ---- Data Dragon ------------------------------------------------------------------------------------------

// ---- the lazy walk ---------------------------------------------------------------------------------------

describe("walking the league lazily", () => {
  const matchFor = (id: string, over: Record<string, unknown> = {}) => { const m = rawMatch(over); m.metadata.matchId = id; return m; };
  const timelineFor = (id: string) => { const t = rawTimeline(); t.metadata.matchId = id; return t; };
  const idOf = (k: number): string => `EUW1_${1000 + k}`;

  /**
   * Division I holds `players` players on pages of 100; player j's newest games are j × PER_PLAYER + 0..PER_PLAYER-1;
   * `good(k)` says whether game k is a kept one (30 % by default: 3 of 10), the others are refused (queue 450).
   */
  function league(o: { players: number; good?: (k: number) => boolean; share?: boolean; version?: (k: number) => string | undefined }) {
    const good = o.good ?? ((k: number) => [1, 4, 8].includes(k % PER_PLAYER));
    const gameOf = (j: number, i: number): number => (o.share ? i : j * PER_PLAYER + i);
    const answer = (url: string): unknown => {
      let m: RegExpExecArray | null;
      if ((m = /entries\/RANKED_SOLO_5x5\/EMERALD\/I\?page=(\d+)$/.exec(url))) {
        const from = (Number(m[1]) - 1) * 100;
        return Array.from({ length: Math.max(0, Math.min(100, o.players - from)) }, (_, i) => ({ puuid: `P${from + i}` }));
      }
      if (/entries\//.test(url)) return [];
      if ((m = /by-puuid\/P(\d+)\/ids/.exec(url))) return Array.from({ length: PER_PLAYER }, (_, i) => idOf(gameOf(Number(m![1]), i)));
      if ((m = /matches\/EUW1_(\d+)\/timeline$/.exec(url))) return timelineFor(`EUW1_${m[1]}`);
      if ((m = /matches\/EUW1_(\d+)$/.exec(url))) return matchFor(`EUW1_${m[1]}`, {
        ...(good(Number(m[1]) - 1000) ? {} : { queueId: 450 }), ...(o.version?.(Number(m[1]) - 1000) === undefined ? {} : { gameVersion: o.version(Number(m[1]) - 1000) }),
      });
      return null;
    };
    const asked: string[] = [];
    const riot: Riot = { async json(url) { asked.push(url); return answer(url) ?? null; } };
    return { riot, asked, answer };
  }
  const walk = (riot: Riot, over: Partial<Parameters<typeof gather>[0]> = {}) => {
    const saved: string[] = [];
    const run = gather({ riot, urls, tier: "EMERALD", games: 15, already: 0, have: () => false, save: (m) => saved.push(m.id), log: () => {}, ...over });
    return run.then((t) => ({ t, saved }));
  };
  const matchCalls = (asked: string[]): string[] => asked.filter((u) => /matches\/EUW1_\d+$/.test(u));

  it("a yield of 30 % still reaches the target while pages remain, and stops as soon as it does", async () => {
    const w = league({ players: 300 });
    const { t, saved } = await walk(w.riot);
    expect(t.kept).toBe(15);
    expect(saved).toHaveLength(15);
    expect(t.ended).toBe("full");
    expect(t.total).toBe(15);
    expect(t.players).toBeLessThan(10);                                              // not the whole page, not the whole league
    expect(w.asked.filter((u) => u.includes("by-puuid"))).toHaveLength(t.players);
    expect(w.asked.some((u) => u.includes("/P20/"))).toBe(false);
    expect(summaryLines(t).at(-1)).toBe("done: 15 games in the folder");
  });

  it("reads more pages when one is not enough", async () => {
    const w = league({ players: 300, good: (k) => k % PER_PLAYER === 3 });   // 10 %: 150 games need 150 players, 2 pages
    const { t } = await walk(w.riot, { games: 150 });
    expect(t.kept).toBe(150);
    expect(w.asked).toContain(urls.entries("EMERALD", "I", 2));
  });

  it("never fetches an id twice in a run, refused or not, even when two players share it", async () => {
    const w = league({ players: 20, share: true, good: (k) => k === 1 });
    const { t } = await walk(w.riot, { games: 5 });
    const calls = matchCalls(w.asked);
    expect(new Set(calls).size).toBe(calls.length);
    expect(calls).toHaveLength(PER_PLAYER);
    expect(t.candidates).toBe(PER_PLAYER);
    expect(t.kept).toBe(1);
  });

  it("a relaunch with a partly filled folder skips what is saved without fetching it, and continues to the target", async () => {
    const first = league({ players: 300 });
    const a = await walk(first.riot, { games: 6 });
    expect(a.t.kept).toBe(6);
    const folder = new Set(a.saved);
    const second = league({ players: 300 });
    const b = await walk(second.riot, { games: 15, already: folder.size, have: (id) => folder.has(id), patch: a.t.patch });
    expect(b.t.kept).toBe(9);
    expect(b.t.total).toBe(15);
    expect(b.t.existing).toBe(6);
    expect(b.t.ended).toBe("full");
    for (const id of folder) {
      expect(second.asked).not.toContain(urls.match(id));
      expect(second.asked).not.toContain(urls.timeline(id));
      expect(b.saved).not.toContain(id);
    }
  });

  it("exhausted pages end cleanly, under the target, with a clear final line", async () => {
    const w = league({ players: 12 });   // 120 games, 36 good
    const { t } = await walk(w.riot, { games: 50 });
    expect(t.kept).toBe(36);
    expect(t.ended).toBe("exhausted");
    expect(t.total).toBe(36);
    expect(w.asked).toContain(urls.entries("EMERALD", "I", 2));   // the empty page that says it is over
    expect(w.asked).not.toContain(urls.entries("EMERALD", "I", 3));
    expect(summaryLines(t).at(-1)).toBe("the league pages are exhausted: 36 of the 50 games wanted are in the folder; run it again later for newer games");
  });

  it("an interrupted run says so", async () => {
    const w = league({ players: 300 });
    const saved: string[] = [];
    const t = await gather({ riot: w.riot, urls, tier: "EMERALD", games: 50, already: 0, have: () => false, save: (m) => saved.push(m.id), log: () => {}, stop: () => saved.length >= 3 });
    expect(t.kept).toBe(3);
    expect(t.ended).toBe("interrupted");
    expect(summaryLines(t).at(-1)).toBe("interrupted: 3 of the 50 games wanted are in the folder");
  });

  it("PAGES_MAX bounds the walk of an endless league", async () => {
    expect(PAGES_MAX).toBe(50);
    const asked: string[] = [];
    let n = 0;
    const riot: Riot = {
      async json(url) {
        asked.push(url);
        if (url.includes("entries/") && url.includes("/I?")) return [{ puuid: `E${n++}` }];
        if (url.includes("entries/")) return [];
        return null;
      },
    };
    const { t } = await walk(riot, { games: 5, pagesMax: 3 });
    expect(asked.filter((u) => /\/I\?page=/.test(u))).toHaveLength(3);
    expect(t.players).toBe(3);
    expect(t.ended).toBe("exhausted");
  });

  it("a manifest on a patch that is no longer played ends as stale after exactly STALE_AFTER games, never a timeline, the limiter awaited before every call", async () => {
    const w = league({ players: 300 });                       // every game is on 14.23
    const c = clock();
    const f = fakeHttp((url) => { const a = w.answer(url); return a === undefined ? status(404) : ok(a); });
    const times: number[] = [], logs: string[] = [];
    const inner = createLimiter(c);
    const riot = createRiot({ key: KEY, http: f.http, limiter: { wait: async () => { await inner.wait(); times.push(c.now()); } }, sleep: c.sleep, log: () => {} });
    const { t } = await walk(riot, { patch: "14.22", games: 100, log: (l) => logs.push(l) });
    expect(t.ended).toBe("stale");
    expect(t.otherPatch).toBe(STALE_AFTER);
    expect(t.kept).toBe(0);
    expect(matchCalls(f.seen.map((s) => s.url))).toHaveLength(STALE_AFTER);
    expect(f.seen.some((s) => s.url.endsWith("/timeline"))).toBe(false);
    expect(times).toHaveLength(f.seen.length);
    const batches = logs.filter((l) => l.includes("in a row"));
    expect(batches).toEqual(Array.from({ length: STALE_AFTER / STALE_LOG_EVERY - 1 }, (_, i) => `${(i + 1) * STALE_LOG_EVERY} games in a row on another patch, none kept`));
    for (const l of logs) expect(l).not.toMatch(/https?:|P\d|EUW1_/);
    const last = summaryLines(t).at(-1)!;
    expect(last).toContain("the folder's patch (14.22) is no longer the one played");
    expect(last).toContain(`${STALE_AFTER} games in a row`);
    expect(last).toContain("data/coach/matchs");
    expect(last).toContain("data/coach/builds");   // the build rows of the old patch must go with its games
    expect(last).not.toContain("exhausted");
  });

  it("one kept game resets the count: the same league, with a good game every 200, is never stale", async () => {
    const w = league({ players: 60, good: (k) => k % 200 === 199, version: (k) => (k % 200 === 199 ? undefined : "14.22.1.1") });
    const { t } = await walk(w.riot, { patch: "14.23", games: 100 });
    expect(t.kept).toBe(3);
    expect(t.otherPatch).toBe(597);                            // far more than STALE_AFTER in all, never that many in a row
    expect(t.ended).toBe("exhausted");
  });

  it("a page with no answer does not close its division: it is retried on the next round and its players are read", async () => {
    let failedOnce = false;
    const asked: string[] = [];
    const ids: Record<string, string> = { A1: "EUW1_2001", B1: "EUW1_2002" };
    const riot: Riot = {
      async json(url) {
        asked.push(url);
        if (url === urls.entries("EMERALD", "II", 1)) { if (!failedOnce) { failedOnce = true; return null; } return [{ puuid: "B1" }]; }
        if (url === urls.entries("EMERALD", "I", 1)) return [{ puuid: "A1" }];
        if (url.includes("/entries/")) return [];
        let m: RegExpExecArray | null;
        if ((m = /by-puuid\/(\w+)\/ids/.exec(url))) return [ids[m[1]]];
        if ((m = /matches\/(EUW1_\d+)\/timeline$/.exec(url))) return timelineFor(m[1]);
        if ((m = /matches\/(EUW1_\d+)$/.exec(url))) return matchFor(m[1]);
        return null;
      },
    };
    const { t } = await walk(riot, { games: 5 });
    expect(asked.filter((u) => u === urls.entries("EMERALD", "II", 1))).toHaveLength(2);
    expect(asked).toContain(urls.entries("EMERALD", "II", 2));   // II went on to its next page: it was never closed by the failure
    expect(t.players).toBe(2);
    expect(t.kept).toBe(2);
    expect(t.pageErrors).toBe(1);
    expect(t.ended).toBe("exhausted");
  });

  it("ERRORS_MAX failures in a row end the run as errors, not as exhausted", async () => {
    const asked: string[] = [];
    const riot: Riot = { async json(url) { asked.push(url); return null; } };
    const { t } = await walk(riot, { games: 5 });
    expect(ERRORS_MAX).toBe(5);
    expect(asked).toHaveLength(ERRORS_MAX);
    expect(asked.every((u) => u.includes("/entries/"))).toBe(true);
    expect(t.ended).toBe("errors");
    expect(t.pageErrors).toBe(5);
    const lines = summaryLines(t);
    expect(lines.at(-1)).toContain("stopped after 5 league pages in a row got no answer");
    expect(lines.join("\n")).not.toContain("exhausted");
  });

  it("failures that are not in a row do not end the run, even when they add up to ERRORS_MAX", async () => {
    let n = 0;
    const riot: Riot = { async json(url) { if (!url.includes("/entries/")) return null; const k = n++; return k < ERRORS_MAX - 1 || k === ERRORS_MAX ? null : []; } };
    const { t } = await walk(riot, { games: 5 });    // four failures, one empty page that closes a division, a fifth failure, then empty pages
    expect(t.pageErrors).toBe(ERRORS_MAX);
    expect(t.ended).toBe("exhausted");
  });

  it("a genuinely empty page closes its division", async () => {
    const asked: string[] = [];
    const riot: Riot = { async json(url) { asked.push(url); return []; } };
    const { t } = await walk(riot, { games: 5 });
    expect(asked).toHaveLength(4);                             // one page per division, no retry
    expect(t.pageErrors).toBe(0);
    expect(t.ended).toBe("exhausted");
  });

  it("the limiter is awaited before every call, the league pages and the by-puuid lists included", async () => {
    const w = league({ players: 300 });
    const c = clock();
    const f = fakeHttp((url) => { const a = w.answer(url); return a === undefined ? status(404) : ok(a); });
    const times: number[] = [];
    const inner = createLimiter(c);
    const riot = createRiot({ key: KEY, http: f.http, limiter: { wait: async () => { await inner.wait(); times.push(c.now()); } }, sleep: c.sleep, log: () => {} });
    const { t } = await walk(riot);
    expect(t.kept).toBe(15);
    expect(f.seen.length).toBeGreaterThan(40);
    expect(times).toHaveLength(f.seen.length);
    expect(f.seen.every((s) => s.headers["X-Riot-Token"] === KEY)).toBe(true);
    expect(worst(times, LIMITS[0])).toBeLessThanOrEqual(0);   // the real limiter held: never 21 calls in a second of fake time
    expect(c.now()).toBeGreaterThan(1000);
  });
});

describe("Data Dragon prices", () => {
  const item = { data: { "1055": { gold: { total: 450 } }, "2003": { gold: { total: 50 }, consumed: true }, "3340": { gold: { total: 0 } }, x: { gold: { total: 1 } }, "1001": { gold: {} }, "1002": {} } };
  const dd = () => fakeHttp((u) => u.endsWith("versions.json") ? ok(["14.24.1", "14.23.1", "14.23.0", "14.22.1"]) : u.endsWith("/item.json") ? ok(item) : status(404));

  it("reads gold.total and the consumed flag, with no header, from the newest version of the patch", async () => {
    const f = dd();
    const p = await fetchItemPrices(f.http, "14.23");
    expect(p).toEqual({ patch: "14.23", version: "14.23.1", prices: { "1055": 450, "2003": 50, "3340": 0 }, consumables: [2003], completed: [] });
    expect(f.seen.map((s) => s.url)).toEqual([`${DDRAGON}/api/versions.json`, `${DDRAGON}/cdn/14.23.1/data/en_US/item.json`]);
    for (const s of f.seen) expect(s.headers).toEqual({});
  });

  it("marks 3078 completed, 1055 and 2003 and a trinket not", async () => {
    const rift = { "11": true }, gold = (total: number, purchasable = true) => ({ total, purchasable });
    const data = {
      "3078": { gold: gold(3333), maps: rift, tags: ["Damage"] },
      "1055": { gold: gold(450), maps: rift, into: ["3078"] },
      "2003": { gold: gold(50), maps: rift, consumed: true, tags: ["Consumable"] },
      "3340": { gold: gold(0), maps: rift, tags: ["Trinket"] },
      "3363": { gold: gold(0), maps: rift, tags: ["Trinket", "Vision"] },
      "6631": { gold: gold(3300), maps: rift, into: [] },                            // an empty `into` is no `into`
      "3001": { gold: gold(2000), maps: rift },                                      // exactly COMPLETED_MIN_GOLD
      "1999": { gold: gold(1999), maps: rift },                                      // one gold short
      "3100": { gold: gold(3000), maps: rift, into: ["3101"] },                      // builds into something
      "3101": { gold: gold(3000, false), maps: rift },                               // not purchasable
      "3102": { gold: gold(3000), maps: { "11": false, "12": true } },               // not on the Rift
      "3103": { gold: gold(3000) },                                                  // no maps at all
      "3104": { gold: gold(3000), maps: rift, consumed: true },                      // consumed
      "3105": { gold: gold(2500), maps: rift, tags: ["Consumable"] },                // a consumable by tag
      "3106": { gold: { total: 3000 }, maps: rift },                                 // no purchasable flag
    };
    const f = fakeHttp((u) => u.endsWith("versions.json") ? ok(["14.23.1"]) : ok({ data }));
    const p = await fetchItemPrices(f.http, "14.23");
    expect([...p.completed].sort((a, b) => a - b)).toEqual([3001, 3078, 6631]);
    expect(p.consumables).toEqual([2003, 3104]);                                     // plan 22's list is unchanged
    expect(p.prices["3078"]).toBe(3333);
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

  it("skips and counts a file that is too large, and a gzip bomb that inflates past the bound", () => {
    const dir = tmp();
    const stored = inspectMatch(rawMatch(), rawTimeline()).stored!;
    saveMatch(dir, stored);
    // both are otherwise valid stored matches, so only the bounds can refuse them
    const big = gzipSync(JSON.stringify({ ...stored, id: "EUW1_5", pad: randomBytes(FILE_BYTES_MAX).toString("hex") }));   // incompressible: over the file bound
    expect(big.length).toBeGreaterThan(FILE_BYTES_MAX);
    writeFileSync(join(dir, "EUW1_5.json.gz"), big);
    const bomb = gzipSync(JSON.stringify({ ...stored, id: "EUW1_6" }) + " ".repeat(JSON_BYTES_MAX));   // a few kilobytes that inflate past the bound
    expect(bomb.length).toBeLessThan(FILE_BYTES_MAX);
    writeFileSync(join(dir, "EUW1_6.json.gz"), bomb);
    expect(readMatches(dir)).toEqual({ matches: [stored], unreadable: 2 });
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
    for (const bad of [{ tier: "CHALLENGER_X" }, { tier: "emerald" }, { platform: "euw1 " }, { platform: "xx9" }, { platform: "__proto__" }, { tier: "constructor" }]) {
      saveManifest(dir, { ...manifest, ...bad });
      expect(readManifest(dir)).toBeNull();
    }
    saveManifest(dir, { ...manifest, platform: "kr", tier: "DIAMOND" });
    expect(readManifest(dir)).toMatchObject({ platform: "kr", tier: "DIAMOND" });
    expect(() => savePrices(dir, { patch: "../x", prices: {}, consumables: [] })).toThrow();
  });
});

describe("the builds folder", () => {
  const made: string[] = [];
  afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "coach-builds-")); made.push(d); return d; };
  const rows = buildRowsOf(rawMatch(), rawTimeline())!;

  it("sits next to the matches folder, under data/", () => {
    expect(buildsDir("/r")).toBe("/r/data/coach/builds");
  });

  it("writes gzipped identity-free rows with mode 0600 and reads them back", () => {
    const dir = join(tmp(), "data/coach/builds");
    ensureDir(dir);
    saveBuildRows(dir, "EUW1_7000000001", rows);
    const file = join(dir, "EUW1_7000000001.json.gz");
    expect(statSync(file).mode & 0o777).toBe(FILE_MODE);
    expect(gunzipSync(readFileSync(file)).toString()).not.toMatch(/SECRET|Joueur|puuid|riotId|summoner/i);
    expect(readdirSync(dir)).toEqual(["EUW1_7000000001.json.gz"]);   // no temporary file left
    expect(savedBuildIds(dir)).toEqual(new Set(["EUW1_7000000001"]));
    expect(readBuildRows(dir)).toEqual({ rows, unreadable: 0, leftOut: 0 });
  });

  it("refuses an id that is not a match id, and a row list that is neither empty nor ten rows", () => {
    const dir = tmp();
    expect(() => saveBuildRows(dir, "../../x", rows)).toThrow();
    expect(() => saveBuildRows(dir, "EUW1_1", rows.slice(0, 9))).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("an empty list is a game seen with nothing to keep: it counts as saved and reads as no row", () => {
    const dir = tmp();
    saveBuildRows(dir, "EUW1_1", []);
    expect(savedBuildIds(dir)).toEqual(new Set(["EUW1_1"]));
    expect(readBuildRows(dir)).toEqual({ rows: [], unreadable: 0, leftOut: 0 });
  });

  it("counts a corrupt, oversized, bomb or off-shape file as unreadable, and keeps the readable ones", () => {
    const dir = tmp();
    saveBuildRows(dir, "EUW1_1", rows);
    saveBuildRows(dir, "EUW1_2", rows);
    writeFileSync(join(dir, "EUW1_3.json.gz"), "not gzip");
    writeFileSync(join(dir, "EUW1_4.json.gz"), gzipSync(JSON.stringify({ v: 1, id: "EUW1_4", rows: [{ champion: "Garen" }] })));            // a row off-shape
    writeFileSync(join(dir, "EUW1_5.json.gz"), gzipSync(JSON.stringify({ v: 1, id: "EUW1_9", rows })));                                        // the id of another file
    writeFileSync(join(dir, "EUW1_6.json.gz"), gzipSync(JSON.stringify({ v: 1, id: "EUW1_6", rows: rows.map((r) => ({ ...r, puuid: "SECRET" })) })));   // an extra key
    writeFileSync(join(dir, "EUW1_7.json.gz"), gzipSync(JSON.stringify({ v: 1, id: "EUW1_7", rows }) + " ".repeat(JSON_BYTES_MAX)));         // inflates past the bound
    writeFileSync(join(dir, "EUW1_9.json.gz"), gzipSync(JSON.stringify({ v: 1, id: "EUW1_9", rows, puuid: "SECRET" })));                   // an extra key on the file
    writeFileSync(join(dir, "EUW1_8.json.gz"), randomBytes(FILE_BYTES_MAX + 1));                                                              // too large
    writeFileSync(join(dir, "notes.txt"), "ignored");
    const r = readBuildRows(dir);
    expect(r.rows).toHaveLength(20);
    expect(r.unreadable).toBe(7);
  });

  it("reads only the files of the games it is allowed, and counts the others as left out", () => {
    const dir = tmp();
    saveBuildRows(dir, "EUW1_1", rows);
    saveBuildRows(dir, "EUW1_2", rows);
    saveBuildRows(dir, "EUW1_3", []);
    writeFileSync(join(dir, "EUW1_4.json.gz"), "not gzip");
    expect(readBuildRows(dir, new Set(["EUW1_1"]))).toEqual({ rows, unreadable: 0, leftOut: 3 });   // an unreadable file of a game not allowed is left out, not unreadable
    expect(readBuildRows(dir, new Set(["EUW1_1", "EUW1_4"]))).toEqual({ rows, unreadable: 1, leftOut: 2 });
    expect(readBuildRows(dir, new Set()).rows).toEqual([]);
    expect(readBuildRows(dir).leftOut).toBe(0);                                                       // no allowed set: every file is read
  });

  it("doneIds: a game stored without its build rows is not done, so the walk fetches it again", async () => {
    const root = tmp();
    const matchs = dataDir(root), builds = buildsDir(root);
    ensureDir(matchs); ensureDir(builds);
    const stored = inspectMatch(rawMatch(), rawTimeline()).stored!;
    saveMatch(matchs, { ...stored, id: "EUW1_1" });
    saveMatch(matchs, { ...stored, id: "EUW1_2" });                 // saved before the build rows existed
    saveBuildRows(builds, "EUW1_1", rows);
    saveBuildRows(builds, "EUW1_9", rows);                          // rows of a game that is not stored: never a done game
    const done = doneIds(matchs, builds);
    expect(done).toEqual(new Set(["EUW1_1"]));
    const asked: string[] = [];
    const riot: Riot = { async json(url) { asked.push(url); return null; } };
    const league = [{ puuid: "P1" }];
    const table: Record<string, unknown> = {
      [urls.entries("EMERALD", "I", 1)]: league, [urls.entries("EMERALD", "I", 2)]: [], [urls.entries("EMERALD", "II", 1)]: [],
      [urls.entries("EMERALD", "III", 1)]: [], [urls.entries("EMERALD", "IV", 1)]: [], [urls.ids("P1", 0)]: ["EUW1_1", "EUW1_2"],
    };
    riot.json = async (url) => { asked.push(url); return Object.hasOwn(table, url) ? table[url] : null; };
    const t = await gather({ riot, urls, tier: "EMERALD", games: 100, already: done.size, have: (id) => done.has(id), save: () => {}, log: () => {} });
    expect(t.existing).toBe(1);
    expect(asked).not.toContain(urls.match("EUW1_1"));
    expect(asked).toContain(urls.match("EUW1_2"));
  });

  it("reads the completed items of a patch, and nothing from an old prices file or an off-shape one", () => {
    const dir = tmp();
    expect(readCompleted(dir, "14.23")).toBeNull();
    savePrices(dir, { patch: "14.23", prices: { "3078": 3333 }, consumables: [], completed: [3078] });
    expect(readCompleted(dir, "14.23")).toEqual(new Set([3078]));
    expect(readCompleted(dir, "14.22")).toBeNull();
    expect(readCompleted(dir, "../x")).toBeNull();
    savePrices(dir, { patch: "14.23", prices: { "3078": 3333 }, consumables: [] });            // a plan 22 file: no list
    expect(readCompleted(dir, "14.23")).toBeNull();
    expect(readPrices(dir, "14.23")!.prices.get(3078)).toBe(3333);                              // its readers do not care
    writeFileSync(join(dir, "items-14.23.json"), JSON.stringify({ patch: "14.23", prices: {}, consumables: [], completed: [3078, "x"] }));
    expect(readCompleted(dir, "14.23")).toBeNull();
    writeFileSync(join(dir, "items-14.23.json"), JSON.stringify({ patch: "14.23", prices: { "3078": 1 }, consumables: [], completed: [3078] }));
    expect(readPrices(dir, "14.23")).not.toBeNull();                                            // plan 22's reader ignores the new field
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

  describe("coach-builds.ts", () => {
    const tsx = join(appDir, "node_modules/.bin/tsx");
    const script = join(appDir, "scripts/coach-builds.ts");
    const made: string[] = [];
    afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });
    const sandbox = (): { root: string; out: string } => { const d = mkdtempSync(join(tmpdir(), "coach-builds-run-")); made.push(d); return { root: join(d, "root"), out: join(d, "builds.ts") }; };
    const exec = (root: string, args: string[]) => spawnSync(tsx, [script, ...args], {
      cwd: dirname(root), encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: dirname(root), SAGE_ROOT: root },   // no RIOT_API_KEY
    });
    /** `games` games of the fixture, 10 rows each, with their manifest and prices. */
    function fill(root: string, games: number, completed: number[] | null = [3078], stored = true): void {
      const builds = buildsDir(root), matchs = dataDir(root);
      ensureDir(builds); ensureDir(matchs);
      const rows = buildRowsOf(rawMatch(), rawTimeline())!;
      const match = inspectMatch(rawMatch(), rawTimeline()).stored!;
      for (let i = 0; i < games; i++) {
        saveBuildRows(builds, `EUW1_${i + 1}`, rows);
        if (stored) saveMatch(matchs, { ...match, id: `EUW1_${i + 1}` });
      }
      saveManifest(matchs, { v: 1, platform: "euw1", tier: "EMERALD", patch: "14.23", count: games, fetchedAt: "2026-11-21T10:00:00.000Z" });
      savePrices(matchs, { patch: "14.23", prices: { "3078": 3333, "1055": 450 }, consumables: [], ...(completed === null ? {} : { completed }) });
    }

    it("aggregates only the rows of the games the matches folder holds, and says how many build files it left out", () => {
      const { root, out } = sandbox();
      fill(root, 30);
      saveBuildRows(buildsDir(root), "EUW1_901", buildRowsOf(rawMatch(), rawTimeline())!);   // a game of an old patch, its match file moved away
      saveBuildRows(buildsDir(root), "EUW1_902", []);
      for (let i = 31; i <= 40; i++) saveBuildRows(buildsDir(root), `EUW1_${i}`, buildRowsOf(rawMatch(), rawTimeline())!);
      const r = exec(root, ["--out", out]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("30 games, 10 entries, 10 matchups");   // not 40, not 41
      expect(r.stdout).toContain("12 build files left out");
      expect(r.stdout).toContain("data/coach/matchs");
      expect(JSON.parse(readFileSync(out, "utf8").split("export const BUILDS: unknown = ")[1].replace(/;\n$/, "")).meta.games).toBe(30);
    });

    it("with no stored game for its build files writes nothing: the folders do not agree", () => {
      const { root, out } = sandbox();
      fill(root, 30, [3078], false);
      const r = exec(root, ["--out", out]);   // no match file at all
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("30 build files left out");
      expect(existsSync(out)).toBe(false);
    });

    it("--help prints its use and reads nothing", () => {
      const { root } = sandbox();
      const r = exec(root, ["--help"]);
      expect(r.status).toBe(0);
      for (const word of ["coach:builds", "core/coach/builds.ts", "coach:matches", "--out"]) expect(r.stdout).toContain(word);
      expect(existsSync(root)).toBe(false);
    });

    it("with no data folder says to run coach:matches, exits 1 and creates nothing", () => {
      const { root, out } = sandbox();
      const r = exec(root, ["--out", out]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("coach:matches");
      expect(existsSync(root)).toBe(false);
      expect(existsSync(out)).toBe(false);
    });

    it("without a completed list in the prices file asks to run coach:matches again and writes nothing", () => {
      const { root, out } = sandbox();
      fill(root, 25, null);
      const r = exec(root, ["--out", out]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("coach:matches");
      expect(existsSync(out)).toBe(false);
    });

    it("with no entry (too few games) writes nothing and exits 1", () => {
      const { root, out } = sandbox();
      fill(root, 3);
      writeFileSync(out, "// the old table\n");
      const r = exec(root, ["--out", out]);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("0 entries");
      expect(readFileSync(out, "utf8")).toBe("// the old table\n");
    });

    it("with enough games prints the counts and writes a module whose table loads", () => {
      const { root, out } = sandbox();
      fill(root, 30);
      const r = exec(root, ["--out", out]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("30 games, 10 entries, 10 matchups");   // ten champion-and-position pairs, ten duels, in each of the 30 games
      expect(r.stdout + r.stderr).not.toMatch(/RGAPI|SECRET|Joueur/);
      const text = readFileSync(out, "utf8");
      expect(text.startsWith("// Generated by scripts/coach-builds.ts on ")).toBe(true);
      expect(text).toContain("30 ranked games, euw1, EMERALD, patch 14.23.");
      expect(text).not.toMatch(/SECRET|Joueur|puuid/);
      const json = JSON.parse(text.slice(text.indexOf("export const BUILDS: unknown = ") + "export const BUILDS: unknown = ".length, text.length - ";\n".length));
      const b = loadBuilds(json)!;
      expect(b).not.toBeNull();
      expect(b.entry("Garen", "TOP")).toMatchObject({ games: 30, wins: 30, core: [], positionShare: 1 });
      expect(b.entry("Garen", "TOP")!.starts).toEqual([{ items: [1055, 2003, 2003], games: 30 }]);
      expect(b.matchup("Garen", "TOP", "Darius")).toEqual({ games: 30, wins: 30 });
      expect(b.meta).toMatchObject({ games: 30, patch: "14.23", platform: "euw1", tier: "EMERALD" });
    });
  });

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
