import { describe, expect, it } from "vitest";
import { firstPercent, loadingSnapshot } from "../coach/firstPercent.js";
import { parseChampSelect, parseChampions, type ChampSelectView } from "../coach/lcuData.js";
import { fullChampSelect, rawStatics } from "./coachLcuFixture.js";
import { goldModel, placeholderModel } from "./coachWinFixture.js";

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
});
