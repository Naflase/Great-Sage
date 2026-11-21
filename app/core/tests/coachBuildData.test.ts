// Maintainer build rows (buildData.ts): identity-free rows of a public game, their aggregation into the committed
// table and the text of that module. No network, no disk.
import { describe, expect, it } from "vitest";
import { BUILD_MIN_GAMES, CHOICES_MAX, LENGTH_BUCKETS, loadBuilds, MATCHUP_MIN_GAMES, type BuildsMeta } from "../coach/buildTable.js";
import { aggregateBuilds, buildRowsOf, buildsModule, COMPLETED_MIN_GOLD, START_S, type BuildRow } from "../coach/buildData.js";
import type { Position } from "../coach/liveData.js";
import { buy, POSITIONS, rawFrames, rawMatch, rawParticipant, rawPerks, rawTimeline, undo } from "./coachMatchFixture.js";

const META: BuildsMeta = { patch: "14.23", platform: "euw1", tier: "EMERALD", games: 3, builtAt: "2026-11-21T10:00:00.000Z" };
const timelineWith = (events: Record<string, unknown>[]) => rawTimeline({ frames: rawFrames(events) });
const participants = (make: (id: number) => Record<string, unknown>) => Array.from({ length: 10 }, (_, i) => make(i + 1));

describe("the rows of one game", () => {
  it("ten rows, one per player, in participant order", () => {
    const rows = buildRowsOf(rawMatch(), rawTimeline())!;
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.champion)).toEqual(["Garen", "LeeSin", "Ahri", "Jinx", "Thresh", "Darius", "Vi", "Zed", "Kaisa", "Nautilus"]);
    expect(rows.map((r) => r.position)).toEqual([...POSITIONS, ...POSITIONS]);
    expect(rows.map((r) => r.win)).toEqual([true, true, true, true, true, false, false, false, false, false]);
    expect(rows[0]).toMatchObject({ seconds: 1800, cs: 160 });   // 150 lane minions + 10 monsters
  });

  it("no identity survives", () => {
    const text = JSON.stringify(buildRowsOf(rawMatch(), rawTimeline()));
    expect(text.length).toBeGreaterThan(100);
    for (const s of ["SECRET-PUUID", "SECRET-SUMMONER", "Joueur", "puuid", "summoner1Id", "summonerName", "riotIdGameName", "riotIdTagline", "individualPosition"]) {
      expect(text).not.toContain(s);
    }
  });

  it("a game the training set refuses gives no row", () => {
    expect(buildRowsOf(rawMatch({ queueId: 450 }), rawTimeline())).toBeNull();
    expect(buildRowsOf(rawMatch({ gameEndedInEarlySurrender: true }), rawTimeline())).toBeNull();
    expect(buildRowsOf(rawMatch({ gameDuration: 120 }), rawTimeline())).toBeNull();
  });

  it("never throws, whatever it is given", () => {
    const hostile = new Proxy({}, { get() { throw new Error("read"); }, has() { throw new Error("has"); }, ownKeys() { throw new Error("keys"); } });
    for (const bad of [null, undefined, 1, "x", [], {}, hostile, { info: hostile }]) {
      expect(buildRowsOf(bad, bad)).toBeNull();
      expect(buildRowsOf(rawMatch(), bad)).toBeNull();
      expect(buildRowsOf(bad, rawTimeline())).toBeNull();
    }
    const rows = buildRowsOf(rawMatch({ participants: participants((id) => rawParticipant(id, { perks: hostile })) }), rawTimeline());
    expect(rows?.every((r) => r.runes === null)).toBe(true);   // an unreadable page costs the runes, not the game
  });

  it("a missing teamPosition gives null", () => {
    for (const teamPosition of [undefined, "", "Invalid", "TOPLANE", 3, null, "top"]) {
      const m = rawMatch({ participants: participants((id) => rawParticipant(id, id === 4 ? { teamPosition } : {})) });
      expect(buildRowsOf(m, rawTimeline())).toBeNull();
    }
  });

  it("ten rows, opponents by position", () => {
    const rows = buildRowsOf(rawMatch(), rawTimeline())!;
    expect(rows[0].opponent).toBe("Darius");    // ORDER TOP faces CHAOS TOP
    expect(rows[5].opponent).toBe("Garen");
    expect(rows.map((r) => r.opponent)).toEqual(["Darius", "Vi", "Zed", "Kaisa", "Nautilus", "Garen", "LeeSin", "Ahri", "Jinx", "Thresh"]);
  });

  it("two players of one team on one position: no opponent is guessed", () => {
    const m = rawMatch({ participants: participants((id) => rawParticipant(id, id === 3 ? { teamPosition: "TOP" } : {})) });
    const rows = buildRowsOf(m, rawTimeline())!;
    expect(rows[0].opponent).toBeNull();   // two ORDER players on TOP: the CHAOS TOP has no single opponent
    expect(rows[2].opponent).toBeNull();
    expect(rows[5].opponent).toBeNull();
    expect(rows[1].opponent).toBe("Vi");
  });

  it("a champion name off the plan 22 rule is Unknown", () => {
    const m = rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? { championName: "Nunu & Willump" } : {})) });
    const rows = buildRowsOf(m, rawTimeline())!;
    expect(rows[0].champion).toBe("Unknown");
    expect(rows[5].opponent).toBe("Unknown");
  });

  it("runes in the client's order", () => {
    const perks = {
      statPerks: { offense: 5005, flex: 5008, defense: 5001 },
      styles: [
        { description: "primaryStyle", style: 8000, selections: [{ perk: 8010 }, { perk: 9111 }, { perk: 9104 }, { perk: 8014 }] },
        { description: "subStyle", style: 8400, selections: [{ perk: 8444 }, { perk: 8242 }] },
      ],
    };
    const m = rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? { perks } : {})) });
    expect(buildRowsOf(m, rawTimeline())![0].runes).toEqual({ primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] });
    // the styles may come in either order: the descriptions say which is which
    const swapped = { ...perks, styles: [perks.styles[1], perks.styles[0]] };
    const m2 = rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? { perks: swapped } : {})) });
    expect(buildRowsOf(m2, rawTimeline())![0].runes).toEqual({ primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] });
  });

  it("a fifth primary selection gives runes null, and so does any other shape; the game's other rows stay", () => {
    const base = rawPerks() as { styles: Array<{ selections: unknown[] }>; statPerks: Record<string, unknown> };
    const variants: unknown[] = [
      { ...base, styles: [{ ...base.styles[0], selections: [...base.styles[0].selections, { perk: 8017 }] }, base.styles[1]] },
      { ...base, styles: [{ ...base.styles[0], selections: base.styles[0].selections.slice(0, 3) }, base.styles[1]] },
      { ...base, styles: [base.styles[0]] },
      { ...base, styles: [base.styles[0], { ...base.styles[1], style: 8000 }] },                    // the same tree twice
      { ...base, styles: [base.styles[0], { ...base.styles[1], description: "primaryStyle" }] },
      { ...base, statPerks: { offense: 5005, flex: 5008 } },
      { ...base, statPerks: { ...base.statPerks, defense: "5001" } },
      { ...base, styles: [{ ...base.styles[0], selections: [{ perk: 0 }, ...base.styles[0].selections.slice(1)] }, base.styles[1]] },
      { styles: [] }, [], null, "x",
    ];
    for (const perks of variants) {
      const rows = buildRowsOf(rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? { perks } : {})) }), rawTimeline())!;
      expect(rows).toHaveLength(10);
      expect(rows[0].runes).toBeNull();
      expect(rows[1].runes).not.toBeNull();
    }
  });

  it("starts and undo", () => {
    const events = [buy(10, 1, 1055), buy(12, 1, 2003), buy(20, 1, 1054), undo(21, 1, 1054, 0), buy(600, 1, 3078),
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => buy(10, p, 1036))];
    const row = buildRowsOf(rawMatch(), timelineWith(events))![0];
    expect(row.starts).toEqual([1055, 2003]);
    expect(row.buys).toEqual([1055, 2003, 3078]);
  });

  it("starts are the purchases up to START_S inclusive, sorted, one id per copy", () => {
    expect(START_S).toBe(60);
    const events = [buy(5, 1, 2003), buy(6, 1, 2003), buy(7, 1, 1055), buy(60, 1, 1036), buy(61, 1, 1001),
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => buy(10, p, 1036))];
    const row = buildRowsOf(rawMatch(), timelineWith(events))![0];
    expect(row.starts).toEqual([1036, 1055, 2003, 2003]);
    expect(row.buys).toEqual([2003, 2003, 1055, 1036, 1001]);
  });

  it("an undo removes the last purchase of its item, of its player only, and ignores one that matches nothing", () => {
    const events = [buy(10, 1, 1055), buy(11, 1, 1055), buy(12, 2, 1055), undo(13, 1, 1055, 0), undo(14, 1, 9999, 0), undo(15, 3, 1055, 0),
      buy(16, 1, 1036), ...[3, 4, 5, 6, 7, 8, 9, 10].map((p) => buy(10, p, 1036))];
    const rows = buildRowsOf(rawMatch(), timelineWith(events))!;
    expect(rows[0].buys).toEqual([1055, 1036]);
    expect(rows[1].buys).toEqual([1055]);
    expect(rows[2].buys).toEqual([1036]);
  });

  it("reads cs as lane plus monster kills; a count off the rules refuses the game", () => {
    const m = rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? { totalMinionsKilled: 201, neutralMinionsKilled: 3 } : {})) });
    expect(buildRowsOf(m, rawTimeline())![0].cs).toBe(204);
    for (const bad of [{ totalMinionsKilled: -1 }, { totalMinionsKilled: "9" }, { neutralMinionsKilled: 1.5 }, { totalMinionsKilled: undefined }, { totalMinionsKilled: 1e9 }]) {
      expect(buildRowsOf(rawMatch({ participants: participants((id) => rawParticipant(id, id === 1 ? bad : {})) }), rawTimeline())).toBeNull();
    }
  });
});

// ---- aggregation ----------------------------------------------------------------------------------------

const row = (o: Partial<BuildRow> = {}): BuildRow => ({
  champion: "Garen", position: "TOP", win: true, seconds: 1800, cs: 180, opponent: null, runes: null, starts: [], buys: [], ...o,
});
const many = (count: number, make: (i: number) => Partial<BuildRow> = () => ({})): BuildRow[] => Array.from({ length: count }, (_, i) => row(make(i)));
const COMPLETED = new Set([3078, 6631, 3053, 3111]);
const page = (first: number, over: Partial<{ primary: number; sub: number }> = {}) =>
  ({ primary: 8000, sub: 8400, perks: [first, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], ...over });

describe("aggregating rows", () => {
  it("a position with fewer than BUILD_MIN_GAMES rows gives no entry, and the share counts every row of the champion", () => {
    const f = aggregateBuilds([...many(25, (i) => ({ win: i < 20 })), ...many(5, () => ({ position: "MIDDLE" }))], COMPLETED, META);
    expect(Object.keys(f.entries)).toEqual(["garen:TOP"]);
    expect(f.entries["garen:TOP"]).toMatchObject({ games: 25, wins: 20 });
    expect(f.entries["garen:TOP"].positionShare).toBe(0.83);
    expect(Object.keys(aggregateBuilds(many(BUILD_MIN_GAMES - 1), COMPLETED, META).entries)).toEqual([]);
    expect(Object.keys(aggregateBuilds(many(BUILD_MIN_GAMES), COMPLETED, META).entries)).toEqual(["garen:TOP"]);
  });

  it("a champion's two spellings are one entry; Unknown has none", () => {
    const f = aggregateBuilds([...many(12, () => ({ champion: "FiddleSticks" })), ...many(12, () => ({ champion: "Fiddlesticks" })), ...many(30, () => ({ champion: "Unknown" }))], COMPLETED, META);
    expect(Object.keys(f.entries)).toEqual(["fiddlesticks:TOP"]);
    expect(f.entries["fiddlesticks:TOP"].games).toBe(24);
  });

  it("the most played page comes first, ties go to more wins then the lower first perk id, and CHOICES_MAX bounds the list", () => {
    expect(CHOICES_MAX).toBe(3);
    const pages = [
      ...many(5, (i) => ({ runes: page(8010), win: i < 3 })),     // three pages of 5 games: 8005 has the fewest wins and the lowest id
      ...many(12, (i) => ({ runes: page(8021), win: i < 6 })),
      ...many(5, (i) => ({ runes: page(8005), win: i < 1 })),
      ...many(5, (i) => ({ runes: page(8009), win: i < 3 })),     // ties with 8010 on games and wins: the lower first perk wins
      ...many(2, () => ({ runes: page(8099) })),
      ...many(3, () => ({ runes: null })),
    ];
    const runes = aggregateBuilds(pages, COMPLETED, META).entries["garen:TOP"].runes;
    expect(runes.map((r) => r.perks[0])).toEqual([8021, 8009, 8010]);
    expect(runes[0]).toEqual({ ...page(8021), games: 12, wins: 6 });
  });

  it("two pages that differ only by one perk, or by the trees, are two pages", () => {
    const rows = [...many(10, () => ({ runes: page(8010) })), ...many(9, () => ({ runes: page(8010, { sub: 8300 }) })), ...many(8, () => ({ runes: { ...page(8010), perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5002] } }))];
    const runes = aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"].runes;
    expect(runes.map((r) => r.games)).toEqual([10, 9, 8]);
  });

  it("starts: the same grouping on the sorted non-empty lists, at most CHOICES_MAX", () => {
    const rows = [
      ...many(10, () => ({ starts: [1055, 2003] })), ...many(6, () => ({ starts: [1054, 2003] })), ...many(3, () => ({ starts: [1055, 2003, 2003] })),
      ...many(2, () => ({ starts: [1036] })), ...many(4, () => ({ starts: [] })),
      ...many(2, () => ({ starts: [1, 2, 3, 4, 5, 6, 7] })),   // more than the table's six: never kept
    ];
    expect(aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"].starts).toEqual([
      { items: [1055, 2003], games: 10 }, { items: [1054, 2003], games: 6 }, { items: [1055, 2003, 2003], games: 3 },
    ]);
  });

  it("core greedy: the most frequent first completed item, then the most frequent second among those rows, then the third", () => {
    const rows = [
      ...many(15, (i) => ({ buys: [1055, 3078, i < 9 ? 6631 : 3053] })),
      ...many(10, () => ({ buys: [6631, 3053, 3111] })),
      ...many(2, () => ({ buys: [1055] })),   // no completed item: counts for no choice
    ];
    const entry = aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"];
    expect(entry.core).toEqual([3078, 6631]);   // third: no row of 3078 + 6631 holds a third completed item
    expect(entry.games).toBe(27);
  });

  it("core: three items, ties to the lower id, a repeated completed item once, components ignored", () => {
    const rows = [
      ...many(10, () => ({ buys: [1001, 3111, 1055, 3078, 3078, 6631] })),
      ...many(10, () => ({ buys: [3053, 3078] })),   // tie 3111 / 3053 on the first: the lower id, 3053
    ];
    expect(aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"].core).toEqual([3053, 3078]);
    const three = many(20, () => ({ buys: [1001, 3111, 1055, 3078, 3078, 6631] }));
    expect(aggregateBuilds(three, COMPLETED, META).entries["garen:TOP"].core).toEqual([3111, 3078, 6631]);
  });

  it("csPerMin is the median of the wins, to 0.1, null without a win", () => {
    const wins = [150, 180, 300].map((cs) => row({ cs }));         // 5, 6 and 10 per minute at 30 minutes
    const losses = many(20, () => ({ win: false, cs: 1500 }));      // never read
    expect(aggregateBuilds([...wins, ...losses], COMPLETED, META).entries["garen:TOP"].csPerMin).toBe(6);
    const even = [200, 201].map((cs) => row({ cs }));              // 6.667 and 6.7: the middle is 6.683
    expect(aggregateBuilds([...even, ...losses], COMPLETED, META).entries["garen:TOP"].csPerMin).toBe(6.7);
    expect(aggregateBuilds(many(20, () => ({ win: false })), COMPLETED, META).entries["garen:TOP"].csPerMin).toBeNull();
  });

  it("csPerMin uses each game's own length", () => {
    const rows = [row({ cs: 300, seconds: 1800 }), row({ cs: 600, seconds: 3600 }), row({ cs: 100, seconds: 600 }), ...many(17, () => ({ win: false }))];
    expect(aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"].csPerMin).toBe(10);   // 10, 10, 10
    const odd = [row({ cs: 100, seconds: 600 }), row({ cs: 150, seconds: 1800 }), row({ cs: 300, seconds: 1800 }), ...many(17, () => ({ win: false }))];
    expect(aggregateBuilds(odd, COMPLETED, META).entries["garen:TOP"].csPerMin).toBe(10);    // 10, 5, 10: the median is 10
  });

  it("an absurd csPerMin is not written (the table's loader would refuse the whole table)", () => {
    const rows = many(20, () => ({ cs: 5000, seconds: 600 }));
    const f = aggregateBuilds(rows, COMPLETED, META);
    expect(f.entries["garen:TOP"].csPerMin).toBeNull();
    expect(loadBuilds(f)).not.toBeNull();
  });

  it("lengths by duration", () => {
    expect(LENGTH_BUCKETS).toEqual([[0, 1500], [1500, 2100], [2100, null]]);
    const rows = [row({ seconds: 1499, win: true }), row({ seconds: 1500, win: false }), row({ seconds: 2099, win: true }), row({ seconds: 2100, win: true }), row({ seconds: 4000, win: false }), ...many(15, () => ({ seconds: 1000, win: false }))];
    expect(aggregateBuilds(rows, COMPLETED, META).entries["garen:TOP"].lengths).toEqual([{ games: 16, wins: 1 }, { games: 2, wins: 1 }, { games: 2, wins: 1 }]);
  });

  it("a matchup of 29 rows is not kept, of 30 is", () => {
    expect(MATCHUP_MIN_GAMES).toBe(30);
    const rows = [
      ...many(30, (i) => ({ opponent: "Darius", win: i < 17 })), ...many(29, () => ({ opponent: "Ahri" })), ...many(5, () => ({ opponent: null })),
      ...many(30, () => ({ opponent: "Unknown" })),
    ];
    expect(aggregateBuilds(rows, COMPLETED, META).matchups).toEqual({ "garen:TOP:darius": { games: 30, wins: 17 } });
  });

  it("the result loads with loadBuilds, entries and matchups included", () => {
    const rows = [
      ...many(40, (i) => ({ win: i % 2 === 0, opponent: "Darius", runes: page(8010), starts: [1055, 2003], buys: [1055, 3078, 6631, 3053], cs: 150 + i })),
      ...many(25, (i) => ({ champion: "Ahri", position: "MIDDLE", win: i < 10, opponent: "Zed", seconds: 1400 + 40 * i })),
    ];
    const f = aggregateBuilds(rows, COMPLETED, META);
    const b = loadBuilds(f);
    expect(b).not.toBeNull();
    expect(b!.entry("Garen", "TOP")).toMatchObject({ games: 40, wins: 20, core: [3078, 6631, 3053] });
    expect(b!.entry("Ahri", "MIDDLE")!.positionShare).toBe(1);
    expect(b!.matchup("garen", "TOP", "DARIUS")).toEqual({ games: 40, wins: 20 });
    expect(b!.share("Garen", "TOP")).toBe(1);
    expect(f.meta).toEqual(META);
  });

  it("no rows gives an empty table that still loads", () => {
    const f = aggregateBuilds([], COMPLETED, META);
    expect(f.entries).toEqual({});
    expect(loadBuilds(f)).not.toBeNull();
  });

  it("a row that is off the table's bounds never makes the table refuse itself", () => {
    const rows = many(30, () => ({ starts: [0, 2003], runes: { primary: 8000, sub: 8000, perks: [1, 2, 3, 4, 5, 6, 7, 8, 9] } }));
    const f = aggregateBuilds(rows, COMPLETED, META);
    expect(loadBuilds(f)).not.toBeNull();
    expect(f.entries["garen:TOP"].runes).toEqual([]);   // primary equal to sub: the loader would refuse it
    expect(f.entries["garen:TOP"].starts).toEqual([]);  // an item id of 0
  });
});

describe("the table module", () => {
  const rows = [...many(40, (i) => ({ win: i % 3 === 0, opponent: "Darius", runes: page(8010), starts: [1055, 2003], buys: [1055, 3078], position: "TOP" as Position }))];
  const file = aggregateBuilds(rows, COMPLETED, META);
  const text = buildsModule(file);

  it("has the generated header, one export and a final newline", () => {
    expect(text.split("\n")[0]).toBe("// Generated by scripts/coach-builds.ts on 2026-11-21T10:00:00.000Z; do not edit by hand. 3 ranked games, euw1, EMERALD, patch 14.23.");
    expect(text.split("\n")[1]).toBe("export const BUILDS: unknown = {");
    expect(text.endsWith("};\n")).toBe(true);
    expect(text.split("\n")[2]).toMatch(/^ {2}"v": 1,$/);   // two-space indent
  });

  it("the JSON cut from the text loads and gives the same entries", () => {
    const start = text.indexOf("export const BUILDS: unknown = ") + "export const BUILDS: unknown = ".length;
    const json = JSON.parse(text.slice(start, text.length - ";\n".length));
    expect(json).toEqual(file);
    expect(loadBuilds(json)!.entry("Garen", "TOP")).toEqual(loadBuilds(file)!.entry("Garen", "TOP"));
    expect(Object.keys(json.entries)).toEqual(["garen:TOP"]);
  });

  it("refuses a file the loader would refuse, so nothing off-shape is ever written", () => {
    expect(() => buildsModule({ ...file, v: 2 as 1 })).toThrow();
    expect(() => buildsModule({ ...file, meta: { ...META, platform: "euw1\nexport const X = 1" } })).toThrow();
  });

  it("COMPLETED_MIN_GOLD is 2000", () => {
    expect(COMPLETED_MIN_GOLD).toBe(2000);
  });
});
