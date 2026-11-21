import { describe, expect, it } from "vitest";
import { EMPTY_BUILDS } from "../coach/buildTable.js";
import { parseChampions, parseChampSelect, parseItems, parsePerks, parseStyles, type ChampSelectView } from "../coach/lcuData.js";
import { matchPlanOf, opponentOf, planOf, positionOf, samePick, OPPONENT_MIN, OPPONENT_OTHER_MAX, OPPONENT_SURE, STRONG_RATE, WEAK_RATE, type ClientLists } from "../coach/matchPlan.js";
import { fullChampSelect, rawChampSelect, rawStatics } from "./coachLcuFixture.js";
import { testBuilds } from "./coachBuildFixture.js";

const statics = rawStatics();
const lists = (): ClientLists => ({
  champions: parseChampions(JSON.stringify(statics.champions)), items: parseItems(JSON.stringify(statics.items)),
  perks: parsePerks(JSON.stringify(statics.perks)), styles: parseStyles(JSON.stringify(statics.styles)),
});
const view = (raw: unknown = rawChampSelect()): ChampSelectView => parseChampSelect(JSON.stringify(raw))!;
const SETT = 875, DARIUS = 122, LEE = 64, AHRI = 103, JINX = 222, THRESH = 412;
const finalization = (enemies: number[]): ChampSelectView => ({ ...view(fullChampSelect()), enemies });

describe("the plan of the fixture's champion select", () => {
  const plan = planOf(view(), lists(), testBuilds())!;
  it("names Darius, sure, and the matchup as a whole percent", () => {
    expect(plan.champion).toBe("Garen");
    expect(plan.position).toBe("TOP");
    expect(plan.opponent).toEqual({ champion: "Darius", name: "Darius", sure: true });
    expect(plan.matchup).toEqual({ rate: 46, games: 52 });
  });
  it("keeps the rune pages the client knows, in table order, the page with perk 9999 dropped", () => {
    expect(plan.runes.map((r) => r.keystone)).toEqual(["Conquérant", "Poigne de l'immortel"]);
    expect(plan.runes[0]).toEqual({ keystone: "Conquérant", primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] });
  });
  it("names each starting set by its most expensive item, once", () => {
    expect(plan.starts).toEqual(["Lame de Doran", "Bouclier de Doran"]);
  });
  it("a perk whose name the client sends refused still counts, a keystone refused drops its page", () => {
    const l = lists();
    l.perks = new Map(l.perks).set(9104, null);
    expect(planOf(view(), l, testBuilds())!.runes).toHaveLength(2);
    l.perks = new Map(l.perks).set(8010, null);
    expect(planOf(view(), l, testBuilds())!.runes.map((r) => r.keystone)).toEqual(["Poigne de l'immortel"]);
  });
  it("a page with a style the client lacks is dropped", () => {
    const l = lists();
    l.styles = new Set([8000]);
    expect(planOf(view(), l, testBuilds())!.runes).toEqual([]);
  });
  it("the core items come with their price and components", () => {
    expect(plan.core[0]).toEqual({ id: 3078, name: "Trinité", price: 3333, components: [3057, 3067] });
    expect(plan.core.map((i) => i.id)).toEqual([3078, 6631, 3053]);
  });
  it("an unknown item id is dropped from the core and a start set with one is dropped", () => {
    const l = lists();
    const items = new Map(l.items);
    items.delete(6631);
    items.delete(1054);
    l.items = items;
    const p = planOf(view(), l, testBuilds())!;
    expect(p.core.map((i) => i.id)).toEqual([3078, 3053]);
    expect(p.starts).toEqual(["Lame de Doran"]);
  });
  it("two start sets with the same name count once", () => {
    const l = lists();
    l.items = new Map(l.items).set(1054, { id: 1054, name: "Lame de Doran", price: 450, components: [] });
    expect(planOf(view(), l, testBuilds())!.starts).toEqual(["Lame de Doran"]);
  });
  it("the strong and weak lengths and the CS target come from the buckets", () => {
    expect(plan.strong).toBe("early");   // 24 / 40 = 60 %
    expect(plan.weak).toBe("late");      // 13 / 30 = 43 %
    expect(plan.csPerMin).toBe(7);
  });
  it("matchPlanOf hands the core, the CS target and the champion to the in-game messages", () => {
    expect(matchPlanOf(plan)).toEqual({ items: plan.core, csPerMin: 7, champion: "Garen" });
  });
  it("the named constants", () => {
    expect([OPPONENT_SURE, OPPONENT_OTHER_MAX, OPPONENT_MIN, STRONG_RATE, WEAK_RATE]).toEqual([0.75, 0.25, 0.10, 0.52, 0.48]);
  });
});

describe("strong and weak moments", () => {
  const withLengths = (lengths: Array<{ games: number; wins: number }>) => {
    const b = testBuilds();
    return { ...b, entry: (c: string, p: any) => { const e = b.entry(c, p); return e && c === "Garen" ? { ...e, lengths } : e; } };
  };
  it("a bucket under 15 games is ignored", () => {
    const p = planOf(view(), lists(), withLengths([{ games: 14, wins: 14 }, { games: 50, wins: 25 }, { games: 14, wins: 0 }]))!;
    expect(p.strong).toBeNull();
    expect(p.weak).toBeNull();
  });
  it("52 % is strong and 48 % is weak, 51 % is neither", () => {
    expect(planOf(view(), lists(), withLengths([{ games: 50, wins: 26 }, { games: 50, wins: 25 }, { games: 50, wins: 24 }]))).toMatchObject({ strong: "early", weak: "late" });
    expect(planOf(view(), lists(), withLengths([{ games: 100, wins: 51 }, { games: 100, wins: 50 }, { games: 100, wins: 49 }]))).toMatchObject({ strong: null, weak: null });
  });
  it("one bucket strong and another weak: both are named, the middle one is neither", () => {
    const p = planOf(view(), lists(), withLengths([{ games: 50, wins: 30 }, { games: 50, wins: 25 }, { games: 50, wins: 20 }]))!;
    expect(p.strong).toBe("early");   // 60 %
    expect(p.weak).toBe("late");      // 40 %
    const q = planOf(view(), lists(), withLengths([{ games: 50, wins: 20 }, { games: 50, wins: 25 }, { games: 50, wins: 30 }]))!;
    expect([q.strong, q.weak]).toEqual(["late", "early"]);
  });
  it("when every bucket is above 52 % there is a strong length and no weak one", () => {
    const p = planOf(view(), lists(), withLengths([{ games: 50, wins: 30 }, { games: 50, wins: 30 }, { games: 50, wins: 30 }]))!;
    expect(p.strong).toBe("early");
    expect(p.weak).toBeNull();
  });
});

describe("when there is a plan", () => {
  it("no lock, no plan", () => {
    expect(planOf({ ...view(), champion: null }, lists(), testBuilds())).toBeNull();
    expect(planOf({ ...view(), champion: 99999 }, lists(), testBuilds())).toBeNull();
  });
  it("blind pick: the position comes from the table", () => {
    const raw = rawChampSelect();
    raw.myTeam[2].assignedPosition = "";
    const v = view(raw);
    expect(v.position).toBeNull();
    expect(planOf(v, lists(), testBuilds())!.position).toBe("TOP");
    expect(positionOf(v, "Garen", testBuilds())).toBe("TOP");
  });
  it("a champion the table does not know and no position: null", () => {
    expect(planOf({ ...view(), position: null, champion: 1 }, lists(), testBuilds())).toBeNull();
    expect(positionOf({ ...view(), position: null }, "Annie", testBuilds())).toBeNull();
  });
  it("a position share under half names no position", () => {
    expect(positionOf({ ...view(), position: null }, "Sett", testBuilds())).toBe("TOP");   // 0.55
    expect(positionOf({ ...view(), position: null }, "Sett", { ...testBuilds(), share: (c: string, p: any) => (p === "TOP" ? 0.49 : 0.3) })).toBeNull();
  });
  it("the assigned position wins over the table", () => {
    expect(positionOf({ ...view(), position: "UTILITY" }, "Garen", testBuilds())).toBe("UTILITY");
  });
});

describe("the opponent", () => {
  const known = lists();
  it("Sett alone at top during bans is not known", () => {
    expect(opponentOf({ ...view(), enemies: [SETT] }, "TOP", known, testBuilds())).toBeNull();
    expect(planOf({ ...view(), enemies: [SETT] }, known, testBuilds())!.opponent).toBeNull();
    expect(planOf({ ...view(), enemies: [SETT] }, known, testBuilds())!.matchup).toBeNull();
  });
  it("Darius is not sure when another enemy could be at top too", () => {
    expect(opponentOf({ ...view(), enemies: [DARIUS, SETT] }, "TOP", known, testBuilds())).toBeNull();
  });
  it("unknown champion ids are dropped", () => {
    expect(opponentOf({ ...view(), enemies: [DARIUS, 99999] }, "TOP", known, testBuilds())).toEqual({ champion: "Darius", name: "Darius", sure: true });
  });
  it("at finalization the assignment names him, not sure", () => {
    expect(opponentOf(finalization([SETT, LEE, AHRI, JINX, THRESH]), "TOP", known, testBuilds())).toEqual({ champion: "Sett", name: "Sett", sure: false });
  });
  it("Darius and Sett at finalization: Darius is named, not sure", () => {
    expect(opponentOf(finalization([SETT, DARIUS, LEE, AHRI, JINX]), "TOP", known, testBuilds())).toEqual({ champion: "Darius", name: "Darius", sure: false });
  });
  it("the assignment is tried only with five known enemies", () => {
    expect(opponentOf({ ...finalization([SETT, LEE, AHRI, JINX, THRESH]), enemies: [SETT, LEE, AHRI, JINX] }, "TOP", known, testBuilds())).toBeNull();
    expect(opponentOf({ ...finalization([SETT, LEE, AHRI, JINX, 99999]) }, "TOP", known, testBuilds())).toBeNull();
  });
  it("before finalization five known enemies are still not assigned", () => {
    expect(opponentOf({ ...finalization([SETT, LEE, AHRI, JINX, THRESH]), timer: "banPick" }, "TOP", known, testBuilds())).toBeNull();
  });
  it("on equal assignments the first in enumeration order wins", () => {
    const flat = { ...testBuilds(), share: () => 0.5 };
    expect(opponentOf(finalization([SETT, LEE, AHRI, JINX, THRESH]), "TOP", known, flat)?.champion).toBe("Sett");
    expect(opponentOf(finalization([SETT, LEE, AHRI, JINX, THRESH]), "MIDDLE", known, flat)?.champion).toBe("Ahri");
  });
  it("the display name is the client's, null when refused", () => {
    const l = lists();
    l.champions = new Map(l.champions).set(DARIUS, { key: "Darius", name: null });
    expect(opponentOf({ ...view(), enemies: [DARIUS] }, "TOP", l, testBuilds())).toEqual({ champion: "Darius", name: null, sure: true });
  });
  it("an empty table names no opponent", () => {
    const v = view(fullChampSelect());
    expect(v.enemies).toHaveLength(5);
    const plan = planOf(v, lists(), EMPTY_BUILDS)!;
    expect(plan.opponent).toBeNull();
    expect(plan.matchup).toBeNull();
    expect(plan.runes).toEqual([]);
    expect(plan.starts).toEqual([]);
    expect(plan.core).toEqual([]);
    expect(plan.strong).toBeNull();
    expect(plan.weak).toBeNull();
    expect(plan.csPerMin).toBeNull();
  });
  it("a thin table (every share under 0.10) names nobody at finalization", () => {
    const b = testBuilds();
    const thin = { ...b, share: (c: string, p: any) => Math.min(0.05, b.share(c, p)) };
    expect(opponentOf(finalization([SETT, LEE, AHRI, JINX, THRESH]), "TOP", known, thin)).toBeNull();
  });
});

describe("the opponent's thresholds at their exact values", () => {
  const known = lists();
  const shares = (table: Record<string, number>) => ({ ...testBuilds(), share: (c: string, p: string) => table[`${c}:${p}`] ?? 0 });
  it("a share of exactly 0.75 is sure while every other enemy is under 0.25, just under 0.75 is not", () => {
    const v = { ...view(), enemies: [DARIUS, SETT] };
    expect(opponentOf(v, "TOP", known, shares({ "Darius:TOP": 0.75, "Sett:TOP": 0.2499 }) as any)).toEqual({ champion: "Darius", name: "Darius", sure: true });
    expect(opponentOf(v, "TOP", known, shares({ "Darius:TOP": 0.7499, "Sett:TOP": 0.2499 }) as any)).toBeNull();
  });
  it("another enemy at exactly 0.25 makes it not sure", () => {
    const v = { ...view(), enemies: [DARIUS, SETT] };
    expect(opponentOf(v, "TOP", known, shares({ "Darius:TOP": 0.9, "Sett:TOP": 0.25 }) as any)).toBeNull();
  });
  it("at finalization exactly 0.10 names the enemy, just under does not", () => {
    const rest = { "LeeSin:JUNGLE": 0.97, "Ahri:MIDDLE": 0.95, "Jinx:BOTTOM": 0.98, "Thresh:UTILITY": 0.96 };
    const v = finalization([SETT, LEE, AHRI, JINX, THRESH]);
    expect(opponentOf(v, "TOP", known, shares({ ...rest, "Sett:TOP": 0.10 }) as any)).toEqual({ champion: "Sett", name: "Sett", sure: false });
    expect(opponentOf(v, "TOP", known, shares({ ...rest, "Sett:TOP": 0.0999 }) as any)).toBeNull();
  });
});

describe("choices of the table", () => {
  const withEntry = (patch: Record<string, unknown>) => {
    const b = testBuilds();
    return { ...b, entry: (c: string, p: any) => { const e = b.entry(c, p); return e && c === "Garen" ? { ...e, ...patch } : e; } };
  };
  it("two items of equal price name the set after the lower id, whatever their order", () => {
    const p = planOf(view(), lists(), withEntry({ starts: [{ items: [1055, 1054], games: 20 }, { items: [1054, 1055], games: 10 }] }))!;
    expect(p.starts).toEqual(["Bouclier de Doran"]);   // 1054 < 1055, both 450
  });
  it("four rune pages and four start sets give three choices each, the first three", () => {
    const page = (key: number) => ({ primary: 8000, sub: 8400, perks: [key, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], games: 20, wins: 10 });
    const p = planOf(view(), lists(), withEntry({
      runes: [page(8010), page(8437), page(8008), page(8010)],
      starts: [{ items: [1054], games: 20 }, { items: [1055], games: 15 }, { items: [3057], games: 10 }, { items: [6631], games: 5 }],
    }))!;
    expect(p.runes.map((r) => r.keystone)).toEqual(["Conquérant", "Poigne de l'immortel", "Rythme fatal"]);
    expect(p.starts).toEqual(["Bouclier de Doran", "Lame de Doran", "Brillance"]);
  });
});

describe("a champion with no entry", () => {
  it("keeps the opponent and the matchup, with no data rows", () => {
    const b = testBuilds();
    const noEntry = { ...b, entry: (c: string, p: any) => (c === "Garen" ? null : b.entry(c, p)) };
    const plan = planOf(view(), lists(), noEntry)!;
    expect(plan.opponent?.champion).toBe("Darius");
    expect(plan.matchup).toEqual({ rate: 46, games: 52 });
    expect([plan.runes, plan.starts, plan.core]).toEqual([[], [], []]);
    expect([plan.strong, plan.weak, plan.csPerMin]).toEqual([null, null, null]);
  });
});

describe("samePick", () => {
  const a = { keystone: "Conquérant", primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] };
  it("compares styles and perks", () => {
    expect(samePick(a, { ...a, perks: [...a.perks] })).toBe(true);
    expect(samePick(a, { ...a, perks: [...a.perks.slice(0, 8), 5003] })).toBe(false);
    expect(samePick(a, { ...a, sub: 8100 })).toBe(false);
    expect(samePick(a, { ...a, primary: 8100 })).toBe(false);
  });
});
