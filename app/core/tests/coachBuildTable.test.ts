import { describe, expect, it } from "vitest";
import { BUILDS } from "../coach/builds.js";
import { BUILD_MIN_GAMES, CHOICES_MAX, EMPTY_BUILDS, LENGTH_BUCKETS, LENGTHS, MATCHUP_MIN_GAMES, buildKey, loadBuilds } from "../coach/buildTable.js";
import { TEST_BUILDS_FILE, testBuilds } from "./coachBuildFixture.js";

type Obj = Record<string, any>;
const copy = (): Obj => structuredClone(TEST_BUILDS_FILE) as unknown as Obj;
const garen = (o: Obj): Obj => o.entries["garen:TOP"];

describe("the builds table", () => {
  it("the shipped table loads and is empty", () => {
    const b = loadBuilds(BUILDS);
    expect(b).not.toBeNull();
    expect(b!.entry("Garen", "TOP")).toBeNull();
    expect(b!.matchup("Garen", "TOP", "Darius")).toBeNull();
    expect(b!.share("Garen", "TOP")).toBe(0);
    expect(b!.meta.games).toBe(0);
  });

  it("the empty table is a table that knows nothing", () => {
    expect(EMPTY_BUILDS.entry("Garen", "TOP")).toBeNull();
    expect(EMPTY_BUILDS.share("Garen", "TOP")).toBe(0);
    expect(EMPTY_BUILDS.meta.patch).toBeNull();
  });

  it("the fixture loads", () => {
    const b = testBuilds();
    expect(b.entry("Garen", "TOP")!.core).toEqual([3078, 6631, 3053]);
    expect(b.entry("Garen", "TOP")!.runes).toHaveLength(3);
    expect(b.entry("Garen", "TOP")!.lengths).toHaveLength(LENGTH_BUCKETS.length);
    expect(b.matchup("Garen", "TOP", "Darius")).toEqual({ games: 52, wins: 24 });
    expect(b.share("Sett", "UTILITY")).toBe(0.4);
    expect(b.share("Sett", "TOP")).toBe(0.55);
    expect(b.share("Garen", "JUNGLE")).toBe(0);
    expect(b.entry("Garen", "JUNGLE")).toBeNull();
    expect(b.matchup("Darius", "TOP", "Garen")).toBeNull();   // read from the first champion's side only
    expect(b.meta.patch).toBe("15.1");
  });

  it("the fixture gives Darius two rune pages, and the other minimal entries none", () => {
    const b = testBuilds();
    expect(b.entry("Darius", "TOP")!.runes).toHaveLength(2);
    expect(b.entry("Sett", "TOP")!.runes).toHaveLength(0);
  });

  it("the named constants are the brief's", () => {
    expect([BUILD_MIN_GAMES, MATCHUP_MIN_GAMES, CHOICES_MAX]).toEqual([20, 30, 3]);
    expect(LENGTH_BUCKETS).toEqual([[0, 1500], [1500, 2100], [2100, null]]);
    expect(LENGTHS).toEqual(["early", "mid", "late"]);
  });

  it("case does not matter", () => {
    const b = testBuilds();
    expect(b.entry("GAREN", "TOP")).toBe(b.entry("Garen", "TOP"));
    expect(b.entry("LeeSin", "JUNGLE")).not.toBeNull();
    expect(b.matchup("GAREN", "TOP", "DARIUS")).toEqual({ games: 52, wins: 24 });
    expect(buildKey("FiddleSticks")).toBe(buildKey("Fiddlesticks"));
  });

  it("a champion name that is a property name finds nothing and does not throw", () => {
    const b = testBuilds();
    expect(b.entry("__proto__", "TOP")).toBeNull();
    expect(b.entry("constructor", "TOP")).toBeNull();
    expect(b.share("toString", "TOP")).toBe(0);
    expect(b.matchup("garen", "TOP", "__proto__")).toBeNull();
  });

  it("the loader keeps a copy: changing the raw table afterwards changes nothing", () => {
    const o = copy();
    const b = loadBuilds(o)!;
    garen(o).core.push(1);
    garen(o).positionShare = 0.1;
    expect(b.entry("Garen", "TOP")!.core).toEqual([3078, 6631, 3053]);
    expect(b.share("Garen", "TOP")).toBe(0.92);
  });

  it("the loader accepts the edges", () => {
    const o = copy();
    garen(o).games = BUILD_MIN_GAMES; garen(o).wins = BUILD_MIN_GAMES; garen(o).csPerMin = 15; garen(o).positionShare = 1;
    o.matchups["garen:TOP:darius"] = { games: MATCHUP_MIN_GAMES, wins: 0 };
    garen(o).starts[0].items = [1, 2, 3, 4, 5, 6];
    expect(loadBuilds(o)).not.toBeNull();
  });

  describe("the loader refuses", () => {
    const refused: Array<[string, (o: Obj) => void]> = [
      ["v 2", (o) => { o.v = 2; }],
      ["an entry of 19 games", (o) => { garen(o).games = 19; garen(o).wins = 10; }],
      ["more wins than games", (o) => { garen(o).wins = 121; }],
      ["a negative win count", (o) => { garen(o).wins = -1; }],
      ["a fractional game count", (o) => { garen(o).games = 120.5; }],
      ["a position share above 1", (o) => { garen(o).positionShare = 1.2; }],
      ["a negative position share", (o) => { garen(o).positionShare = -0.1; }],
      ["a string position share", (o) => { garen(o).positionShare = "0.5"; }],
      ["a NaN position share", (o) => { garen(o).positionShare = Number.NaN; }],
      ["runes with 8 perks", (o) => { garen(o).runes[0].perks.pop(); }],
      ["runes with 10 perks", (o) => { garen(o).runes[0].perks.push(5001); }],
      ["a perk of 0", (o) => { garen(o).runes[0].perks[2] = 0; }],
      ["a fractional perk", (o) => { garen(o).runes[0].perks[2] = 9104.5; }],
      ["equal rune styles", (o) => { garen(o).runes[0].sub = garen(o).runes[0].primary; }],
      ["a style of 0", (o) => { garen(o).runes[0].sub = 0; }],
      ["a rune page of 0 games", (o) => { garen(o).runes[0].games = 0; }],
      ["a rune page with more wins than games", (o) => { garen(o).runes[0].wins = 91; }],
      ["four runes", (o) => { garen(o).runes.push({ ...garen(o).runes[0] }); }],
      ["a start of 7 items", (o) => { garen(o).starts[0].items = [1, 2, 3, 4, 5, 6, 7]; }],
      ["a start of no item", (o) => { garen(o).starts[0].items = []; }],
      ["four starts", (o) => { garen(o).starts.push({ items: [1], games: 1 }, { items: [2], games: 1 }); }],
      ["four core items", (o) => { garen(o).core = [1, 2, 3, 4]; }],
      ["a core item of 0", (o) => { garen(o).core = [0]; }],
      ["csPerMin 40", (o) => { garen(o).csPerMin = 40; }],
      ["a negative csPerMin", (o) => { garen(o).csPerMin = -1; }],
      ["a string csPerMin", (o) => { garen(o).csPerMin = "7"; }],
      ["two lengths", (o) => { garen(o).lengths.pop(); }],
      ["four lengths", (o) => { garen(o).lengths.push({ games: 0, wins: 0 }); }],
      ["a length with more wins than games", (o) => { garen(o).lengths[0].wins = 41; }],
      ["a matchup of 29 games", (o) => { o.matchups["garen:TOP:darius"].games = 29; o.matchups["garen:TOP:darius"].wins = 10; }],
      ["a matchup with more wins than games", (o) => { o.matchups["garen:TOP:darius"].wins = 53; }],
      ["an upper-case entry key", (o) => { o.entries["Garen:TOP"] = o.entries["garen:TOP"]; delete o.entries["garen:TOP"]; }],
      ["the position ADC", (o) => { o.entries["garen:ADC"] = o.entries["garen:TOP"]; }],
      ["an entry key of 31 letters", (o) => { o.entries[`${"a".repeat(31)}:TOP`] = o.entries["garen:TOP"]; }],
      ["an entry key with an apostrophe", (o) => { o.entries["kai'sa:BOTTOM"] = o.entries["jinx:BOTTOM"]; }],
      ["an upper-case matchup key", (o) => { o.matchups["garen:TOP:Darius"] = { games: 40, wins: 20 }; }],
      ["a matchup key with a wrong position", (o) => { o.matchups["garen:ADC:darius"] = { games: 40, wins: 20 }; }],
      ["a matchup key without opponent", (o) => { o.matchups["garen:TOP"] = { games: 40, wins: 20 }; }],
      ["an extra key at the top", (o) => { o.extra = 1; }],
      ["an extra key in the meta", (o) => { o.meta.puuid = "x"; }],
      ["an extra key in an entry", (o) => { garen(o).name = "x"; }],
      ["an extra key in a rune page", (o) => { garen(o).runes[0].name = "x"; }],
      ["an extra key in a matchup", (o) => { o.matchups["garen:TOP:darius"].note = "x"; }],
      ["a missing key in an entry", (o) => { delete garen(o).core; }],
      ["a missing meta", (o) => { delete o.meta; }],
      ["meta tier <b>", (o) => { o.meta.tier = "<b>"; }],
      ["a meta patch of 41 characters", (o) => { o.meta.patch = "a".repeat(41); }],
      ["a numeric meta patch", (o) => { o.meta.patch = 15.1; }],
      ["a negative meta game count", (o) => { o.meta.games = -1; }],
      ["a builtAt that is not a date", (o) => { o.meta.builtAt = "yesterday"; }],
      ["a builtAt that cannot exist", (o) => { o.meta.builtAt = "2026-13-45T00:00:00.000Z"; }],
      ["entries as an array", (o) => { o.entries = []; }],
    ];
    for (const [name, mutate] of refused) {
      it(name, () => {
        const o = copy();
        mutate(o);
        expect(loadBuilds(o)).toBeNull();
      });
    }

    it("an own __proto__ key built with JSON.parse, at every level", () => {
      const json = JSON.stringify(TEST_BUILDS_FILE);
      const top = JSON.parse(json);
      Object.defineProperty(top, "__proto__", { value: { x: 1 }, enumerable: true, configurable: true, writable: true });
      expect(loadBuilds(top)).toBeNull();
      const parsed = JSON.parse(json.replace('"entries":{', '"entries":{"__proto__":{"games":99},'));
      expect(Object.hasOwn(parsed.entries, "__proto__")).toBe(true);
      expect(loadBuilds(parsed)).toBeNull();
      const inMatchups = JSON.parse(json.replace('"matchups":{', '"matchups":{"__proto__":{"games":99,"wins":1},'));
      expect(loadBuilds(inMatchups)).toBeNull();
      const inEntry = JSON.parse(json.replace('"garen:TOP":{', '"garen:TOP":{"__proto__":{},'));
      expect(loadBuilds(inEntry)).toBeNull();
    });

    it("more than 2000 entries, or 20 000 matchups", () => {
      const many = copy();
      for (let i = 0; i < 2000; i++) many.entries[`c${i}:TOP`] = structuredClone(many.entries["sett:TOP"]);
      expect(Object.keys(many.entries).length).toBeGreaterThan(2000);
      expect(loadBuilds(many)).toBeNull();
      const edge = copy();
      for (let i = Object.keys(edge.entries).length; i < 2000; i++) edge.entries[`c${i}:TOP`] = structuredClone(edge.entries["sett:TOP"]);
      expect(Object.keys(edge.entries)).toHaveLength(2000);
      expect(loadBuilds(edge)).not.toBeNull();
      const matchups = copy();
      for (let i = 0; i < 20_000; i++) matchups.matchups[`garen:TOP:c${i}`] = { games: 30, wins: 15 };
      expect(loadBuilds(matchups)).toBeNull();
      const matchupsEdge = copy();
      for (let i = 1; i < 20_000; i++) matchupsEdge.matchups[`garen:TOP:c${i}`] = { games: 30, wins: 15 };
      expect(Object.keys(matchupsEdge.matchups)).toHaveLength(20_000);
      expect(loadBuilds(matchupsEdge)).not.toBeNull();
    });

    it("a hidden own key among the entries or the matchups", () => {
      const e = copy();
      Object.defineProperty(e.entries, "zzz:TOP", { value: structuredClone(e.entries["sett:TOP"]), enumerable: false });
      expect(loadBuilds(e)).toBeNull();
      const m = copy();
      Object.defineProperty(m.matchups, "garen:TOP:zzz", { value: { games: 40, wins: 20 }, enumerable: false });
      expect(loadBuilds(m)).toBeNull();
    });

    it("a sparse array", () => {
      const o = copy();
      garen(o).core = [3078, , 3053];   // eslint-disable-line no-sparse-arrays
      expect(loadBuilds(o)).toBeNull();
    });

    it("a value that is not an object, and never throws", () => {
      for (const v of [null, undefined, [], "x", 1, true, () => 1, { v: 1 }]) expect(loadBuilds(v)).toBeNull();
      const bomb = copy();
      Object.defineProperty(bomb, "meta", { get() { throw new Error("boom"); }, enumerable: true });
      expect(() => loadBuilds(bomb)).not.toThrow();
      expect(loadBuilds(bomb)).toBeNull();
      const proxy = new Proxy({}, { ownKeys() { throw new Error("boom"); }, getPrototypeOf() { throw new Error("boom"); } });
      expect(loadBuilds(proxy)).toBeNull();
    });

    it("a table inheriting its fields instead of owning them", () => {
      const o = Object.create(TEST_BUILDS_FILE);
      expect(loadBuilds(o)).toBeNull();
      const e = copy();
      e.entries["garen:TOP"] = Object.create(e.entries["garen:TOP"]);
      expect(loadBuilds(e)).toBeNull();
    });
  });

  it("the table holds no player data", () => {
    const personal = /puuid|riotId|summonerName|gameName|tagLine|#/i;
    expect(JSON.stringify(BUILDS)).not.toMatch(personal);
    expect(JSON.stringify(TEST_BUILDS_FILE)).not.toMatch(personal);
    expect(JSON.stringify(BUILDS)).not.toMatch(/\d{5,}/);
  });
});
