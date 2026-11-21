// The loading screen's profiles, over a fake RiotWeb and a fake clock: nothing here reaches Riot.
import { describe, expect, it } from "vitest";
import type { ChampionInfo } from "../../core/coach/lcuData.js";
import type { Profile } from "../../core/coach/riotWebData.js";
import type { RiotWeb, WebAnswer } from "../coach/riotWeb.js";
import { activeGamePath, leaguePath, masteryPath } from "../../core/coach/riotWebData.js";
import { createRiotWeb } from "../coach/riotWeb.js";
import { createLimiter } from "../../core/coach/limiter.js";
import { ACTIVE_GAME_EVERY_MS, ACTIVE_GAME_TRIES, PROFILES_BUDGET_MS, PROFILES_LIMITS, createProfiles } from "../coach/profiles.js";

const puuidOf = (i: number): string => `PUUID-${String(i).padStart(2, "0")}-${"x".repeat(36)}`;
const ME = 2;   // the player's own index in the spectator list; team ORDER with 0, 1, 3 and 4
const champions: ReadonlyMap<number, ChampionInfo> = new Map(
  Array.from({ length: 30 }, (_, i): [number, ChampionInfo] => [i + 1, { key: `Key${i + 1}`, name: `Champion ${i + 1}` }]),
);

function game(over: { queue?: number; map?: number; bots?: number[]; champion?: (i: number) => number } = {}): unknown {
  return {
    gameQueueConfigId: over.queue ?? 420, mapId: over.map ?? 11,
    participants: Array.from({ length: 10 }, (_, i) => ({
      puuid: over.bots?.includes(i) ? "" : puuidOf(i), teamId: i < 5 ? 100 : 200, championId: over.champion ? over.champion(i) : 10 + i,
      bot: over.bots?.includes(i) ?? false, spell1Id: 4, spell2Id: 14, riotId: "Joueur#EUW", perks: { perkIds: [1] },
    })),
  };
}
const ok = (body: unknown): WebAnswer => ({ kind: "ok", body });
const solo = (tier: string, rank: string, wins: number, losses: number): unknown =>
  [{ queueType: "RANKED_FLEX_SR", tier: "GOLD", rank: "I", wins: 1, losses: 1 }, { queueType: "RANKED_SOLO_5x5", tier, rank, wins, losses, leaguePoints: 75, hotStreak: true }];
const top = (...ids: number[]): unknown => ids.map((championId) => ({ championId, championPoints: 123456 }));

type Handler = (kind: "active" | "league" | "mastery", path: string, call: number) => WebAnswer | undefined;

function setup(o: { handler?: Handler; delay?: number; activeDelay?: number; me?: string; wanted?: () => boolean; onSleep?: () => void } = {}) {
  const clock = { t: 1_000_000 };
  const calls: Array<{ platform: string; path: string }> = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const web: RiotWeb = {
    async get(platform, path) {
      calls.push({ platform, path });
      const kind = path.includes("/spectator/") ? "active" : path.includes("/league/") ? "league" : "mastery";
      clock.t += (kind === "active" ? o.activeDelay : undefined) ?? o.delay ?? 0;
      const custom = o.handler?.(kind, path, calls.length);
      if (custom) return custom;
      if (kind === "active") return ok(game());
      if (kind === "league") return ok(solo("EMERALD", "II", 65, 55));
      return ok(top(1, 2, 3, 4));
    },
  };
  const profiles = createProfiles({ web, now: () => clock.t, sleep: async (ms) => { sleeps.push(ms); clock.t += ms; o.onSleep?.(); }, log: (l) => logs.push(l),
    wanted: o.wanted ?? (() => true) });
  const run = () => profiles.fetch({ platform: "euw1", me: o.me ?? puuidOf(ME), champions });
  return { profiles, web, run, calls, sleeps, logs, clock };
}

const idOf = (path: string): number => Number(/PUUID-(\d\d)-/.exec(path)![1]);

describe("the profiles of a loading screen", () => {
  it("ten participants give nine profiles: league then mastery for each, in spectator order, after the one spectator call", async () => {
    const s = setup();
    const r = (await s.run())!;
    expect(r).toHaveLength(9);
    expect(s.calls).toHaveLength(1 + 18);
    expect(s.calls[0].path).toBe(`/lol/spectator/v5/active-games/by-summoner/${puuidOf(ME)}`);
    const order = [0, 1, 3, 4, 5, 6, 7, 8, 9];
    const expected = order.flatMap((i) => [`/lol/league/v4/entries/by-puuid/${puuidOf(i)}`, `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuidOf(i)}/top?count=3`]);
    expect(s.calls.slice(1).map((c) => c.path)).toEqual(expected);
    expect(s.calls.every((c) => c.platform === "euw1")).toBe(true);
    expect(r.map((p) => p.champion)).toEqual(order.map((i) => `Champion ${10 + i}`));
    expect(r.map((p) => p.ally)).toEqual([true, true, true, true, false, false, false, false, false]);
    expect(r[0]).toEqual({
      ally: true, champion: "Champion 10", rank: { tier: "EMERALD", division: "II", wins: 65, losses: 55 },
      favourites: ["Champion 1", "Champion 2", "Champion 3"],
    });
  });

  it("allies are the players of the user's own team, whichever it is", async () => {
    const s = setup({ me: puuidOf(7) });
    const r = (await s.run())!;
    expect(r).toHaveLength(9);
    expect(r.filter((p) => p.ally).map((p) => p.champion)).toEqual(["Champion 15", "Champion 16", "Champion 18", "Champion 19"]);
    expect(r.filter((p) => !p.ally).map((p) => p.champion)).toEqual(["Champion 10", "Champion 11", "Champion 12", "Champion 13", "Champion 14"]);
  });

  it("the player's own puuid is never asked for its league or its mastery", async () => {
    const s = setup();
    await s.run();
    expect(s.calls.slice(1).some((c) => c.path.includes(puuidOf(ME)))).toBe(false);
  });

  it("a bot is skipped: no call for it and no profile", async () => {
    const s = setup({ handler: (k) => (k === "active" ? ok(game({ bots: [7] })) : undefined) });
    const r = (await s.run())!;
    expect(r).toHaveLength(8);
    expect(r.some((p) => p.champion === "Champion 17")).toBe(false);
    expect(s.calls).toHaveLength(1 + 16);
  });

  it("none three times then ok: the profiles after 15 s", async () => {
    const answers: WebAnswer[] = [{ kind: "none" }, { kind: "none" }, { kind: "none" }];
    const s = setup({ handler: (k) => (k === "active" ? answers.shift() : undefined) });
    const t0 = s.clock.t;
    const r = await s.run();
    expect(r).toHaveLength(9);
    expect(s.sleeps).toEqual([5000, 5000, 5000]);
    expect(s.clock.t - t0).toBe(15_000);
    expect(s.calls.filter((c) => c.path.includes("/spectator/"))).toHaveLength(4);
    expect(s.logs).toEqual(["profiles 9"]);
  });

  it("none four times: null, four tries, and the player's own lookups only", async () => {
    const s = setup({ handler: (k) => (k === "active" ? { kind: "none" } : undefined) });
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(ACTIVE_GAME_TRIES);
    expect(s.sleeps).toEqual([ACTIVE_GAME_EVERY_MS, ACTIVE_GAME_EVERY_MS, ACTIVE_GAME_EVERY_MS]);
    expect(s.logs).toEqual(["profiles none"]);
    expect(s.profiles.off()).toBe(false);
  });

  it("refused on the third call: null, off() true, and no fourth call, now or at the next loading screen", async () => {
    const s = setup({ handler: (_k, _p, call) => (call === 3 ? { kind: "refused" } : undefined) });
    expect(s.profiles.off()).toBe(false);
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(3);
    expect(s.profiles.off()).toBe(true);
    expect(s.logs).toEqual(["profiles off"]);
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(3);
    expect(s.logs).toEqual(["profiles off"]);
  });

  it("reset() brings the profiles back after a refusal; without it the next fetch makes no call", async () => {
    let refuse = true;
    const s = setup({ handler: (k) => (k === "active" && refuse ? { kind: "refused" } : undefined) });
    expect(await s.run()).toBeNull();
    expect(s.profiles.off()).toBe(true);
    refuse = false;
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(1);   // still off: no second call
    s.profiles.reset();
    expect(s.profiles.off()).toBe(false);
    expect(await s.run()).toHaveLength(9);
    expect(s.calls).toHaveLength(1 + 1 + 18);
  });

  it("a key refused again after a reset turns the profiles off again", async () => {
    const s = setup({ handler: (k) => (k === "active" ? { kind: "refused" } : undefined) });
    await s.run(); s.profiles.reset(); await s.run();
    expect(s.calls).toHaveLength(2);
    expect(s.profiles.off()).toBe(true);
  });

  it("reset() on a fetcher that is not off changes nothing", async () => {
    const s = setup();
    s.profiles.reset();
    expect(s.profiles.off()).toBe(false);
    expect(await s.run()).toHaveLength(9);
  });

  it("refused on the spectator call: off, one call, no wait", async () => {
    const s = setup({ handler: (k) => (k === "active" ? { kind: "refused" } : undefined) });
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(1);
    expect(s.sleeps).toEqual([]);
    expect(s.profiles.off()).toBe(true);
  });

  it("busy or down on the spectator call: null at once, no retry, no wait", async () => {
    for (const kind of ["busy", "down"] as const) {
      const s = setup({ handler: (k) => (k === "active" ? { kind } : undefined) });
      expect(await s.run()).toBeNull();
      expect(s.calls).toHaveLength(1);
      expect(s.sleeps).toEqual([]);
      expect(s.profiles.off()).toBe(false);
      expect(s.logs).toEqual(["profiles none"]);
    }
  });

  it("busy on one league: that rank is null, its mastery and the rest are kept, nothing is retried", async () => {
    const s = setup({ handler: (k, p) => (k === "league" && idOf(p) === 5 ? { kind: "busy" } : undefined) });
    const r = (await s.run())!;
    expect(r).toHaveLength(9);
    const five = r.find((p) => p.champion === "Champion 15")!;
    expect(five.rank).toBeNull();
    expect(five.favourites).toEqual(["Champion 1", "Champion 2", "Champion 3"]);
    expect(r.filter((p) => p.rank === null)).toHaveLength(1);
    expect(s.calls).toHaveLength(19);
  });

  it("a down mastery gives no favourites, a malformed league no rank", async () => {
    const s = setup({ handler: (k, p) => (k === "mastery" && idOf(p) === 0 ? { kind: "down" } : k === "league" && idOf(p) === 1 ? ok({ not: "a list" }) : undefined) });
    const r = (await s.run())!;
    expect(r[0].favourites).toEqual([]);
    expect(r[0].rank).not.toBeNull();
    expect(r[1].rank).toBeNull();
    expect(r[1].favourites).toHaveLength(3);
  });

  it("a league with no solo entry is unranked, a 404 is unknown", async () => {
    const s = setup({ handler: (k, p) => (k === "league" ? (idOf(p) === 0 ? ok([]) : idOf(p) === 1 ? { kind: "none" } : undefined) : undefined) });
    const r = (await s.run())!;
    expect(r[0].rank).toBe("unranked");
    expect(r[1].rank).toBeNull();
  });

  it("past 20 s of a slow fake: the remaining players without rank or favourites, and no call after the budget", async () => {
    const s = setup({ delay: 3000 });
    const r = (await s.run())!;
    expect(r).toHaveLength(9);
    // the game is found at 3 s; the budget runs from there: calls at 0, 3, ..., 18 s after it, none at 21 s
    expect(s.calls).toHaveLength(1 + 7);
    expect(r.slice(0, 3).every((p) => p.rank !== null && p.favourites.length === 3)).toBe(true);
    expect(r[3].rank).not.toBeNull();
    expect(r[3].favourites).toEqual([]);
    for (const p of r.slice(4)) expect(p).toEqual({ ally: p.ally, champion: p.champion, rank: null, favourites: [] });
  });

  it("the budget ends between two players: four complete profiles, the others bare", async () => {
    const s = setup({ delay: 2500 });
    const r = (await s.run())!;
    expect(s.calls).toHaveLength(1 + 8);
    expect(r.slice(0, 4).every((p) => p.rank !== null && p.favourites.length === 3)).toBe(true);
    expect(r[4]).toMatchObject({ rank: null, favourites: [] });
    expect(PROFILES_BUDGET_MS).toBe(20_000);
  });

  it("the budget starts when the game is found: the waits for it do not eat it", async () => {
    const answers: WebAnswer[] = [{ kind: "none" }, { kind: "none" }, { kind: "none" }];
    const s = setup({ activeDelay: 1500, delay: 100, handler: (k) => (k === "active" ? answers.shift() : undefined) });
    const r = (await s.run())!;
    // 4 spectator calls and 3 waits take 21 s, longer than the budget: the players are still all asked for
    expect(s.calls).toHaveLength(4 + 18);
    expect(r).toHaveLength(9);
    expect(r.every((p) => p.rank !== null && p.favourites.length === 3)).toBe(true);
  });

  it("no profile with a rank or a favourite: null, not nine bare champion names", async () => {
    const s = setup({ handler: (k) => (k === "active" ? undefined : { kind: "down" }) });
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(1 + 18);
    expect(s.logs).toEqual(["profiles none"]);
    const busy = setup({ handler: (k) => (k === "active" ? undefined : { kind: "busy" }) });
    expect(await busy.run()).toBeNull();
  });

  it("one rank is enough to keep the profiles", async () => {
    const s = setup({ handler: (k, p) => (k === "active" ? undefined : k === "league" && idOf(p) === 9 ? undefined : { kind: "down" }) });
    const r = (await s.run())!;
    expect(r).toHaveLength(9);
    expect(r.filter((p) => p.rank !== null)).toHaveLength(1);
  });

  it("one favourite alone is enough too", async () => {
    const s = setup({ handler: (k, p) => (k === "active" ? undefined : k === "mastery" && idOf(p) === 0 ? undefined : { kind: "down" }) });
    expect(await s.run()).toHaveLength(9);
  });

  it("ARAM (450), a map other than the Rift, or a player not among the ten: null", async () => {
    for (const body of [game({ queue: 450 }), game({ map: 12 }), game({ queue: 420, champion: () => 0 })]) {
      const s = setup({ handler: (k) => (k === "active" ? ok(body) : undefined) });
      expect(await s.run()).toBeNull();
      expect(s.calls).toHaveLength(1);
      expect(s.logs).toEqual(["profiles none"]);
    }
    const s = setup({ me: puuidOf(11) });
    expect(await s.run()).toBeNull();
    const other = setup({ handler: (k) => (k === "active" ? ok(game({ bots: [ME] })) : undefined) });
    expect(await other.run()).toBeNull();
    expect(other.calls).toHaveLength(1);
  });

  it("a puuid of another shape for the player: null and no call", async () => {
    const s = setup({ me: "../../x" });
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(0);
  });

  it("a champion the client does not know drops that player's profile and is skipped in favourites", async () => {
    const s = setup({
      handler: (k, p) => (k === "active" ? ok(game({ champion: (i) => (i === 6 ? 999 : 10 + i) })) : k === "mastery" && idOf(p) === 0 ? ok(top(1, 999, 3)) : undefined),
    });
    const r = (await s.run())!;
    expect(r).toHaveLength(8);
    expect(s.calls).toHaveLength(1 + 16);
    expect(s.calls.some((c) => c.path.includes(puuidOf(6)))).toBe(false);
    expect(r[0].favourites).toEqual(["Champion 1", "Champion 3"]);
  });

  it("a champion without a localised name shows its key", async () => {
    const s = setup();
    const odd = new Map(champions); odd.set(10, { key: "Aatrox", name: null });
    const r = (await s.profiles.fetch({ platform: "euw1", me: puuidOf(ME), champions: odd }))!;
    expect(r[0].champion).toBe("Aatrox");
  });

  it("a profile is tier, division, win rate with games and three champions: no puuid, Riot ID, LP, spell or perk", async () => {
    const s = setup();
    const r = (await s.run())!;
    const out = JSON.stringify(r);
    for (const leak of ["PUUID", "Joueur", "EUW", "75", "hotStreak", "spell", "perk", "123456", "leaguePoints"]) expect(out).not.toContain(leak);
    for (const p of r) expect(Object.keys(p).sort()).toEqual(["ally", "champion", "favourites", "rank"]);
    expect(Object.keys((r[0] as Profile).rank as object).sort()).toEqual(["division", "losses", "tier", "wins"]);
  });

  it("nothing logged holds a puuid, a key, a name or a path", async () => {
    const runs: Array<ReturnType<typeof setup>> = [
      setup(), setup({ handler: (k) => (k === "active" ? { kind: "none" } : undefined) }),
      setup({ handler: (_k, _p, c) => (c === 3 ? { kind: "refused" } : undefined) }), setup({ handler: (k) => (k === "league" ? { kind: "busy" } : undefined) }),
    ];
    for (const s of runs) {
      await s.run();
      for (const line of s.logs) expect(line).toMatch(/^profiles (\d+|none|off|stopped)$/);
    }
  });

  it("a web client that throws gives null, never a throw", async () => {
    const web: RiotWeb = { async get() { throw new Error(`boom ${puuidOf(1)}`); } };
    const logs: string[] = [];
    const p = createProfiles({ web, now: () => 0, sleep: async () => {}, log: (l) => logs.push(l), wanted: () => true });
    expect(await p.fetch({ platform: "euw1", me: puuidOf(ME), champions })).toBeNull();
    expect(logs).toEqual(["profiles none"]);
  });

  it("a second fetch while one runs returns the same promise and makes no extra call", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = setup({ handler: undefined });
    const web: RiotWeb = { async get(platform, path) { await gate; return s.web.get(platform, path); } };
    const p = createProfiles({ web, now: () => 0, sleep: async () => {}, log: () => {}, wanted: () => true });
    const a = p.fetch({ platform: "euw1", me: puuidOf(ME), champions });
    const b = p.fetch({ platform: "euw1", me: puuidOf(ME), champions });
    expect(b).toBe(a);
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(rb).toBe(ra);
    expect(s.calls).toHaveLength(1 + 18);
    // once it ended, the next fetch is a new one
    const c = p.fetch({ platform: "euw1", me: puuidOf(ME), champions });
    expect(c).not.toBe(a);
    await c;
    expect(s.calls).toHaveLength(2 * (1 + 18));
  });

  it("an in-flight fetch that fails frees the slot", async () => {
    let fail = true;
    const web: RiotWeb = { async get() { if (fail) throw new Error("x"); return { kind: "down" }; } };
    const p = createProfiles({ web, now: () => 0, sleep: async () => {}, log: () => {}, wanted: () => true });
    expect(await p.fetch({ platform: "euw1", me: puuidOf(ME), champions })).toBeNull();
    fail = false;
    expect(await p.fetch({ platform: "euw1", me: puuidOf(ME), champions })).toBeNull();
  });

  it("the three path builders produce paths the real web client's path check accepts", async () => {
    const seen: string[] = [];
    const web = createRiotWeb({
      key: async () => "RGAPI-0badc0de-7e57-4a11-9e1d-5ec12e7deadb",
      http: { async get(url) { seen.push(url); return { status: 200, body: "[]" }; } },
      limiter: { wait: async () => {} }, log: () => {},
    });
    const p = puuidOf(3);
    for (const path of [activeGamePath(p), leaguePath(p), masteryPath(p)]) {
      expect(await web.get("euw1", path)).toEqual({ kind: "ok", body: [] });
    }
    expect(seen).toEqual([
      `https://euw1.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${p}`,
      `https://euw1.api.riotgames.com/lol/league/v4/entries/by-puuid/${p}`,
      `https://euw1.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/${p}/top?count=3`,
    ]);
  });

  it("switched off after the spectator answer (coach or profils off at the loading screen): no further call, null, off untouched (A-I1)", async () => {
    let wanted = true, first = true;
    const s = setup({ wanted: () => wanted, handler: (k) => { if (k === "active" && first) { first = false; wanted = false; } return undefined; } });
    expect(await s.run()).toBeNull();
    expect(s.calls).toHaveLength(1);
    expect(s.profiles.off()).toBe(false);   // no « key refused » notice follows
    expect(s.logs).toEqual(["profiles stopped"]);
    wanted = true;
    expect(await s.run()).toHaveLength(9);   // the next game, switched on again
  });

  it("switched off during a wait for the game, or between two players: nothing more is asked (A-I1)", async () => {
    let wanted = true;
    const waits = setup({ wanted: () => wanted, onSleep: () => { wanted = false; }, handler: (k) => (k === "active" ? { kind: "none" } : undefined) });
    expect(await waits.run()).toBeNull();
    expect(waits.calls).toHaveLength(1);
    wanted = true;
    let n = 0;
    const mid = setup({ wanted: () => wanted, handler: () => { if (++n === 6) wanted = false; return undefined; } });
    expect(await mid.run()).toBeNull();
    expect(mid.calls).toHaveLength(6);
    expect(mid.profiles.off()).toBe(false);
  });

  it("not wanted at the start: no call at all", async () => {
    const s = setup({ wanted: () => false });
    expect(await s.run()).toBeNull();
    expect(s.calls).toEqual([]);
    const thrown = setup({ wanted: () => { throw new Error("x"); } });
    expect(await thrown.run()).toBeNull();
    expect(thrown.calls).toEqual([]);
  });

  it("Riot's ten calls every ten seconds (A-M7): nineteen calls never put eleven in ten seconds, and all nine profiles come in about ten", async () => {
    expect(PROFILES_LIMITS).toEqual([{ count: 10, ms: 10_000 }]);
    const clock = { t: 5_000_000 };
    const sent: number[] = [];
    const sleep = async (ms: number) => { clock.t += ms; };
    const answer = (url: string): string => (url.includes("/spectator/") ? JSON.stringify(game()) : url.includes("/league/")
      ? JSON.stringify(solo("EMERALD", "II", 65, 55)) : JSON.stringify(top(1, 2, 3)));
    const web = createRiotWeb({
      key: async () => "RGAPI-0badc0de-7e57-4a11-9e1d-5ec12e7deadb",
      // each answer 100 to 300 ms after it was asked
      http: { async get(url) { sent.push(clock.t); clock.t += 100 + (sent.length * 37) % 201; return { status: 200, body: answer(url) }; } },
      limiter: createLimiter({ now: () => clock.t, sleep }, PROFILES_LIMITS), log: () => {},
    });
    const p = createProfiles({ web, now: () => clock.t, sleep, log: () => {}, wanted: () => true });
    const t0 = clock.t;
    const r = (await p.fetch({ platform: "euw1", me: puuidOf(ME), champions }))!;
    expect(sent).toHaveLength(1 + 18);
    for (const t of sent) expect(sent.filter((u) => u > t - 10_000 && u <= t).length).toBeLessThanOrEqual(10);
    expect(r.every((x) => x.rank !== null && x.favourites.length === 3)).toBe(true);   // all within the players' budget
    expect(clock.t - t0).toBeGreaterThan(10_000);
    expect(clock.t - t0).toBeLessThan(PROFILES_BUDGET_MS);
  });

  it("switched off while a call waits for Riot's limit: that call is never sent (A-I1, A-M7)", async () => {
    const clock = { t: 5_000_000 };
    const sent: string[] = [];
    let wanted = true;
    // the limiter's wait (the eleventh call) is when the user turns the profiles off
    const sleep = async (ms: number) => { clock.t += ms; if (ms > 1000) wanted = false; };
    const web = createRiotWeb({
      key: async () => "RGAPI-0badc0de-7e57-4a11-9e1d-5ec12e7deadb",
      http: { async get(url) { sent.push(url); clock.t += 150; return { status: 200, body: url.includes("/spectator/") ? JSON.stringify(game()) : "[]" }; } },
      limiter: createLimiter({ now: () => clock.t, sleep }, PROFILES_LIMITS), log: () => {},
    });
    const p = createProfiles({ web, now: () => clock.t, sleep, log: () => {}, wanted: () => wanted });
    expect(await p.fetch({ platform: "euw1", me: puuidOf(ME), champions })).toBeNull();
    expect(sent).toHaveLength(10);
    expect(p.off()).toBe(false);
  });

  it("starts nothing by itself: creating it calls nothing, waits for nothing", () => {
    const s = setup();
    expect(s.calls).toHaveLength(0);
    expect(s.sleeps).toEqual([]);
    expect(s.logs).toEqual([]);
    expect(s.profiles.off()).toBe(false);
  });
});
