// The loading screen's profiles, over a fake RiotWeb and a fake clock: nothing here reaches Riot.
import { describe, expect, it } from "vitest";
import type { ChampionInfo } from "../../core/coach/lcuData.js";
import type { Profile } from "../../core/coach/riotWebData.js";
import type { RiotWeb, WebAnswer } from "../coach/riotWeb.js";
import { ACTIVE_GAME_EVERY_MS, ACTIVE_GAME_TRIES, PROFILES_BUDGET_MS, createProfiles } from "../coach/profiles.js";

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

function setup(o: { handler?: Handler; delay?: number; me?: string } = {}) {
  const clock = { t: 1_000_000 };
  const calls: Array<{ platform: string; path: string }> = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const web: RiotWeb = {
    async get(platform, path) {
      calls.push({ platform, path });
      clock.t += o.delay ?? 0;
      const kind = path.includes("/spectator/") ? "active" : path.includes("/league/") ? "league" : "mastery";
      const custom = o.handler?.(kind, path, calls.length);
      if (custom) return custom;
      if (kind === "active") return ok(game());
      if (kind === "league") return ok(solo("EMERALD", "II", 65, 55));
      return ok(top(1, 2, 3, 4));
    },
  };
  const profiles = createProfiles({ web, now: () => clock.t, sleep: async (ms) => { sleeps.push(ms); clock.t += ms; }, log: (l) => logs.push(l) });
  const run = () => profiles.fetch({ platform: "euw1", me: o.me ?? puuidOf(ME), champions });
  return { profiles, run, calls, sleeps, logs, clock };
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
    // the spectator call ends at 3 s, then league and mastery at 6, 9, 12, 15, 18 s for the first three players
    expect(s.calls).toHaveLength(1 + 6);
    expect(r.slice(0, 3).every((p) => p.rank !== null && p.favourites.length === 3)).toBe(true);
    for (const p of r.slice(3)) expect(p).toEqual({ ally: p.ally, champion: p.champion, rank: null, favourites: [] });
  });

  it("the budget ends between a league and its mastery: the rank is kept, no favourites", async () => {
    const s = setup({ delay: 2500 });
    const r = (await s.run())!;
    expect(s.calls).toHaveLength(1 + 7);
    expect(r[3].rank).not.toBeNull();
    expect(r[3].favourites).toEqual([]);
    expect(r[4]).toMatchObject({ rank: null, favourites: [] });
    expect(PROFILES_BUDGET_MS).toBe(20_000);
  });

  it("the budget counts from the start of the fetch, the waits for the game included", async () => {
    const answers: WebAnswer[] = [{ kind: "none" }, { kind: "none" }, { kind: "none" }];
    const s = setup({ delay: 1500, handler: (k) => (k === "active" ? answers.shift() : undefined) });
    const r = (await s.run())!;
    // 4 spectator calls and 3 waits = 4 x 1.5 + 15 = 21 s: nothing is left for the players
    expect(s.calls).toHaveLength(4);
    expect(r).toHaveLength(9);
    expect(r.every((p) => p.rank === null && p.favourites.length === 0)).toBe(true);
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
      for (const line of s.logs) expect(line).toMatch(/^profiles (\d+|none|off)$/);
    }
  });

  it("a web client that throws gives null, never a throw", async () => {
    const web: RiotWeb = { async get() { throw new Error(`boom ${puuidOf(1)}`); } };
    const logs: string[] = [];
    const p = createProfiles({ web, now: () => 0, sleep: async () => {}, log: (l) => logs.push(l) });
    expect(await p.fetch({ platform: "euw1", me: puuidOf(ME), champions })).toBeNull();
    expect(logs).toEqual(["profiles none"]);
  });

  it("starts nothing by itself: creating it calls nothing, waits for nothing", () => {
    const s = setup();
    expect(s.calls).toHaveLength(0);
    expect(s.sleeps).toEqual([]);
    expect(s.logs).toEqual([]);
    expect(s.profiles.off()).toBe(false);
  });
});
