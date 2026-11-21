import { describe, expect, it } from "vitest";
import { firstPercent, loadingSnapshot } from "../coach/firstPercent.js";
import { parseChampSelect, parseChampions, type ChampSelectView } from "../coach/lcuData.js";
import { fullChampSelect, rawStatics } from "./coachLcuFixture.js";
import { FEATURES, loadWinModel, type Feature } from "../coach/winModel.js";
import { PLACEHOLDER_FILE, goldModel, placeholderModel } from "./coachWinFixture.js";

// Claim under test: the first percentage is the win model read on the two teams at 0:00, and nothing else.

const J = JSON.stringify;
const view = (over: Partial<ChampSelectView> = {}): ChampSelectView => ({ ...parseChampSelect(J(fullChampSelect()))!, ...over });
const champions = () => parseChampions(J(rawStatics().champions));

describe("the first percentage", () => {
  it("reads the side at 0:00: 51 for ORDER, 49 for CHAOS with the placeholder weights", () => {
    expect(firstPercent(placeholderModel(), view({ side: "ORDER" }), champions())).toBe(51);
    expect(firstPercent(placeholderModel(), view({ side: "CHAOS" }), champions())).toBe(49);
  });

  it("is 50 when only the gold counts, since nobody owns anything yet", () => {
    expect(firstPercent(goldModel(), view(), champions())).toBe(50);
  });

  it("needs ten known champions and a side", () => {
    const v = view();
    expect(firstPercent(placeholderModel(), { ...v, enemies: v.enemies.slice(1) }, champions())).toBeNull();
    expect(firstPercent(placeholderModel(), { ...v, allies: v.allies.slice(1) }, champions())).toBeNull();
    expect(firstPercent(placeholderModel(), { ...v, enemies: [...v.enemies.slice(1), 99999] }, champions())).toBeNull();
    expect(firstPercent(placeholderModel(), { ...v, champion: null }, champions())).toBeNull();
    expect(firstPercent(placeholderModel(), { ...v, side: null }, champions())).toBeNull();
    expect(loadingSnapshot({ ...v, enemies: v.enemies.slice(1) }, champions())).toBeNull();
  });

  it("builds a game at 0:00 with five players per team, no event and nothing owned", () => {
    const v = view({ side: "CHAOS" });
    const s = loadingSnapshot(v, champions())!;
    expect(s.time).toBe(0);
    expect(s.me).toBe(0);
    expect(s.opponent).toBeNull();
    expect(s.gold).toBe(0);
    expect(s.events).toEqual([]);
    expect(s.players).toHaveLength(10);
    expect(s.players.slice(0, 5).every((p) => p.team === "CHAOS")).toBe(true);
    expect(s.players.slice(5).every((p) => p.team === "ORDER")).toBe(true);
    expect(s.players.map((p) => p.champion)).toEqual(["Garen", "LeeSin", "Ahri", "Jinx", "Thresh", "Darius", "MonkeyKing", "Annie", "Ashe", "Sett"]);
    expect(s.players[1].championName).toBe("Lee Sin");
    for (const p of s.players) {
      expect(p).toEqual({ champion: p.champion, championName: p.championName, riotId: null, team: p.team, position: null, level: 1, bot: false,
        dead: false, respawnIn: 0, kills: 0, deaths: 0, assists: 0, cs: 0, wardScore: 0, items: [], itemValue: 0 });
    }
  });

  it("gives the same value twice", () => {
    const v = view();
    const a = firstPercent(placeholderModel(), v, champions());
    expect(a).not.toBeNull();
    expect(firstPercent(placeholderModel(), v, champions())).toBe(a);
  });

  describe("with a model that weighs the champions", () => {
    // side 0.5, front 0.3, carry 0.2, mixed 0.8, flat in time: z = 0.5 side + 0.3 Δfront + 0.2 Δcarry + 0.8 Δmixed.
    const flat = { side: 0.5, front: 0.3, carry: 0.2, mixed: 0.8 } as Partial<Record<Feature, number>>;
    const model = () => loadWinModel({ ...PLACEHOLDER_FILE, knots: [0, 3600],
      weights: Object.fromEntries(FEATURES.map((f) => [f, [flat[f] ?? 0, flat[f] ?? 0]])) as Record<Feature, number[]> })!;
    const pct = (z: number) => Math.round(100 / (1 + Math.exp(-z)));

    it("tells two enemy line-ups apart", () => {
      // Mine: Garen, Lee Sin, Thresh front; Jinx carry; Ahri, Thresh ap, three ad -> mixed 2.
      // Enemies of the full view: front 3, carry 1, mixed 1 -> z = 0.5 + 0.8 = 1.3.
      expect(firstPercent(model(), view({ side: "ORDER" }), champions())).toBe(pct(1.3));   // 79
      // Darius, Wukong, Sett, Thresh, Lee Sin: front 5, carry 0, mixed 1 -> Δfront -2, Δcarry 1, Δmixed 1 -> z = 0.5 - 0.6 + 0.2 + 0.8 = 0.9.
      expect(firstPercent(model(), view({ enemies: [122, 62, 875, 412, 64] }), champions())).toBe(pct(0.9));   // 71
    });

    it("keeps the champion terms on the player's view and flips only the side term", () => {
      expect(firstPercent(model(), view({ side: "ORDER" }), champions())).toBe(pct(1.3));   // 79
      expect(firstPercent(model(), view({ side: "CHAOS" }), champions())).toBe(pct(0.3));   // 57: z = -0.5 + 0.8
    });

    it("hands the model the champion aliases, not the display names", () => {
      const byName = new Map(champions());
      byName.set(62, { key: "Wukong", name: "Wukong" });   // the alias is MonkeyKing; « Wukong » is not in the table
      // The enemy front line drops to 2: Δfront 1, z = 0.5 + 0.3 + 0.8 = 1.6.
      expect(firstPercent(model(), view(), byName)).toBe(pct(1.6));   // 83, not 79
      expect(firstPercent(model(), view(), champions())).toBe(pct(1.3));
      expect(loadingSnapshot(view(), champions())!.players[6].champion).toBe("MonkeyKing");
    });

    it("counts a champion absent from the model's table as zero in the features, and still answers", () => {
      // loadingSnapshot keeps whatever key the client list gives; winFeatures reads an unknown one as no family and no damage.
      const unknown = new Map([...champions()].map(([id, c]) => [id, { ...c, key: `Unknown${id}` }]));
      expect(firstPercent(model(), view({ side: "ORDER" }), unknown)).toBe(pct(0.5));   // only the side term: 62
    });
  });
});
