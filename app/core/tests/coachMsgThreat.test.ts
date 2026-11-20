import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { CHAMPIONS, CHAMPIONS_PATCH } from "../coach/champions.js";
import { THREAT_MIN_GOLD, THREAT_SHARE, threatMessage, threatOf } from "../coach/msgThreat.js";
import type { CoachContext } from "../coach/messages.js";
import type { GameSnapshot } from "../coach/liveData.js";
import { player, snapshot } from "./coachFixture.js";

const AP = "Annie", AD = "Darius";
/** Enemy players from [champion key, item value] pairs. */
const foes = (rows: Array<[string, number]>) => rows.map(([champion, itemValue]) => player({ champion, team: "CHAOS", itemValue }));
/** Five enemies: apShare of 10000 gold on AP champions (Annie), the rest on Darius, 5 champions known. */
const mix = (ap: number) => foes([[AP, ap], [AP, 0], [AD, 10_000 - ap], [AD, 0], [AD, 0]]);
const snapOf = (enemies: ReturnType<typeof foes>, me: Partial<ReturnType<typeof player>> = {}, time = 900): GameSnapshot => {
  const s = snapshot({ time, events: [] });
  const mine = s.players.slice(0, 5).map((p, i) => (i === s.me ? { ...p, ...me } : p));
  return { ...s, players: [...mine, ...enemies] };
};
const ctx = (s: GameSnapshot): CoachContext => ({ snapshot: s, fresh: [], plan: null });
const step = (s: GameSnapshot, state = threatMessage.init()) => threatMessage.step(state, ctx(s));

beforeEach(() => setLanguage("fr"));

describe("threatOf", () => {
  it("is null under 6000 gold or with two unknown champions", () => {
    expect(THREAT_MIN_GOLD).toBe(6000);
    expect(threatOf(foes([[AP, 1000], [AP, 1000], [AD, 1000], [AD, 1000], [AD, 1999]]))).toBeNull();
    expect(threatOf(foes([[AP, 3000], ["Nobody", 3000], ["Nobody", 3000], [AD, 3000], [AD, 3000]]))).toBeNull();
  });
  it("magic at a 0.65 share, mixed at 0.64, physical at 0.35", () => {
    expect(THREAT_SHARE).toBe(0.65);
    expect(threatOf(mix(6500))).toBe("magic");
    expect(threatOf(mix(6400))).toBe("mixed");
    expect(threatOf(mix(3500))).toBe("physical");
    expect(threatOf(mix(3600))).toBe("mixed");
  });
});

describe("threat message (7)", () => {
  it("the first clear threat is told with two choices for the player's family", () => {
    const s = snapOf(mix(8000));
    const r = step(s);
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].line(ctx(s)).fr).toBe("Surtout magique en face → Force de la nature ou Mercure");
    expect(r.pending[0].key).toBe("threat:magic:1");
    expect(r.pending[0].until).toBe(960);
    const p = snapOf(mix(2000), { champion: "Jinx" });
    expect(step(p).pending[0].line(ctx(p)).fr).toBe("Surtout physique en face → Ange gardien ou Coques en acier");
  });
  it("mixed tells nothing", () => {
    expect(step(snapOf(mix(5000))).pending).toEqual([]);
  });
  it("magic → mixed → magic tells nothing new; magic → physical tells once", () => {
    let r = step(snapOf(mix(8000)));
    expect(r.pending).toHaveLength(1);
    r = step(snapOf(mix(5000)), r.state);
    expect(r.pending).toEqual([]);
    r = step(snapOf(mix(8000)), r.state);
    expect(r.pending).toEqual([]);
    r = step(snapOf(mix(2000)), r.state);
    expect(r.pending.map((p) => p.key)).toEqual(["threat:physical:2"]);
    expect(step(snapOf(mix(2000)), r.state).pending).toEqual([]);
  });
  it("valid only while threatOf still gives it", () => {
    const [p] = step(snapOf(mix(8000))).pending;
    expect(p.valid(ctx(snapOf(mix(8000))))).toBe(true);
    expect(p.valid(ctx(snapOf(mix(5000))))).toBe(false);
  });
  it("an unknown own champion gets the front choices", () => {
    const s = snapOf(mix(8000), { champion: "Nobody" });
    expect(step(s).pending[0].line(ctx(s)).fr).toContain("Force de la nature ou Mercure");
  });
});

describe("champions table", () => {
  it("is complete and well formed", () => {
    expect(CHAMPIONS_PATCH).toMatch(/^\d+\.\d+/);
    const keys = Object.keys(CHAMPIONS);
    expect(keys.length).toBeGreaterThanOrEqual(160);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9]+$/);
    expect(CHAMPIONS.Annie).toEqual({ damage: "ap", family: "mage" });
    expect(CHAMPIONS.Darius).toEqual({ damage: "ad", family: "front" });
    expect(CHAMPIONS.Jinx).toEqual({ damage: "ad", family: "carry" });
    expect(CHAMPIONS.MonkeyKing).toBeDefined();
  });
  it("carries the maintainer's corrections where Data Dragon's rule is wrong", () => {
    for (const k of ["Gwen", "Vex", "Seraphine", "TwistedFate", "Rell", "Alistar", "Leona", "Corki"]) expect(CHAMPIONS[k].damage, k).toBe("ap");
    for (const k of ["Belveth", "Qiyana", "Akshan", "Jax"]) expect(CHAMPIONS[k].damage, k).toBe("ad");
    for (const k of ["Pyke", "Senna"]) expect(CHAMPIONS[k].family, k).not.toBe("mage");
    expect(CHAMPIONS.Pyke).toEqual({ damage: "ad", family: "carry" });
    expect(CHAMPIONS.Senna).toEqual({ damage: "ad", family: "carry" });
    for (const k of ["Thresh", "Taric"]) expect(CHAMPIONS[k].family, k).toBe("front");
    for (const k of ["Akali", "Leblanc", "Kayle", "Teemo", "Diana", "Gwen"]) expect(CHAMPIONS[k].family, k).toBe("mage");
    for (const k of ["Yasuo", "Yone", "MasterYi", "Nilah"]) expect(CHAMPIONS[k].family, k).toBe("carry");
  });
});
