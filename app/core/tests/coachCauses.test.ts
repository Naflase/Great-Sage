import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { CAUSE_ORDER, FIGHT_MIN_KILLS, causeText, causesOf } from "../coach/causes.js";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import { snapshot } from "./coachFixture.js";

let id = 0;
type Body = LiveEvent extends infer E ? (E extends unknown ? Omit<E, "id"> : never) : never;
const ev = (e: Body): LiveEvent => ({ ...e, id: id++ }) as LiveEvent;
const snap = (events: LiveEvent[], over: Partial<GameSnapshot> = {}): GameSnapshot => snapshot({ time: 2000, events, ...over });
const dragon = (at: number, team: "ORDER" | "CHAOS", d: "Fire" | "Elder" = "Fire") =>
  ev({ at, kind: "DragonKill", dragon: d, team, stolen: false });
const kill = (at: number, victim: number, killer: number | null = null) => ev({ at, kind: "ChampionKill", killer, victim, assists: 0 });

beforeEach(() => { setLanguage("fr"); id = 0; });

describe("causesOf", () => {
  it("a Baron of ours in the window", () => {
    const s = snap([ev({ at: 1530, kind: "BaronKill", team: "ORDER", stolen: false })]);
    expect(causesOf(s, 1500, 1540)).toEqual([{ kind: "baron", ours: true }]);
  });
  it("an event at exactly from is outside, at exactly to is inside", () => {
    const s = snap([ev({ at: 1500, kind: "BaronKill", team: "ORDER", stolen: false })]);
    expect(causesOf(s, 1500, 1540)).toEqual([]);
    expect(causesOf(s, 1499, 1500)).toEqual([{ kind: "baron", ours: true }]);
  });
  it("the fourth ORDER elemental is soul, not dragon", () => {
    const s = snap([dragon(300, "ORDER"), dragon(600, "ORDER"), dragon(900, "ORDER"), dragon(1200, "ORDER")]);
    expect(causesOf(s, 1100, 1300)).toEqual([{ kind: "soul", ours: true }]);
    expect(causesOf(s, 800, 1000)).toEqual([{ kind: "dragon", ours: true }]);
  });
  it("the others' dragons do not count towards the soul of a team", () => {
    const s = snap([dragon(300, "ORDER"), dragon(600, "CHAOS"), dragon(900, "ORDER"), dragon(1200, "CHAOS")]);
    expect(causesOf(s, 0, 2000)).toEqual([{ kind: "dragon", ours: true }, { kind: "dragon", ours: false }]);
  });
  it("three kills on CHAOS and one back is a fight ours, at exactly FIGHT_MIN_KILLS", () => {
    expect(FIGHT_MIN_KILLS).toBe(2);
    const three = snap([kill(10, 5), kill(11, 6), kill(12, 7), kill(13, 1)]);
    expect(causesOf(three, 0, 100)).toEqual([{ kind: "fight", ours: true }]);   // 3 - 1 = 2
  });
  it("two kills on CHAOS and one back is no fight (2 - 1 = 1)", () => {
    expect(causesOf(snap([kill(10, 5), kill(11, 6), kill(12, 1)]), 0, 100)).toEqual([]);
  });
  it("four kills and one back is a fight ours", () => {
    const four = snap([kill(10, 5), kill(11, 6), kill(12, 7), kill(13, 8), kill(14, 1)]);
    expect(causesOf(four, 0, 100)).toEqual([{ kind: "fight", ours: true }]);
  });
  it("more allied victims than enemy ones is a fight theirs", () => {
    expect(causesOf(snap([kill(10, 0), kill(11, 1), kill(12, 2)]), 0, 100)).toEqual([{ kind: "fight", ours: false }]);
  });
  it("an ally killed by a turret (killer null) and one killed by a player both count as allied victims", () => {
    const s = snap([kill(10, 0, null), kill(11, 1, 5)]);
    expect(causesOf(s, 0, 100)).toEqual([{ kind: "fight", ours: false }]);
    expect(causesOf(snap([kill(10, 0, null)]), 0, 100)).toEqual([]);   // one alone is no fight
  });
  it("TurretKilled Turret_T2_… is turret ours, Turret_T1_… theirs", () => {
    const s = snap([ev({ at: 10, kind: "TurretKilled", side: "CHAOS", by: 0 }), ev({ at: 11, kind: "TurretKilled", side: "ORDER", by: 6 })]);
    expect(causesOf(s, 0, 100)).toEqual([{ kind: "turret", ours: true }, { kind: "turret", ours: false }]);
  });
  it("an Ace by CHAOS is ace theirs; an inhibitor of ORDER lost is inhib theirs", () => {
    const s = snap([ev({ at: 10, kind: "Ace", team: "CHAOS" }), ev({ at: 11, kind: "InhibKilled", side: "ORDER", lane: "C" })]);
    expect(causesOf(s, 0, 100)).toEqual([{ kind: "inhib", ours: false }, { kind: "ace", ours: false }]);
  });
  it("the Elder comes before the Baron, and the order is CAUSE_ORDER", () => {
    const s = snap([
      ev({ at: 10, kind: "BaronKill", team: "ORDER", stolen: false }), dragon(11, "ORDER", "Elder"),
      ev({ at: 12, kind: "HordeKill", team: "ORDER", stolen: false }), ev({ at: 13, kind: "HeraldKill", team: "CHAOS", stolen: false }),
      ev({ at: 14, kind: "AtakhanKill", team: "ORDER", stolen: false }),
    ]);
    expect(causesOf(s, 0, 100).map((c) => c.kind)).toEqual(["elder", "baron", "atakhan", "herald", "grubs"]);
    expect(CAUSE_ORDER[0]).toBe("elder");
  });
  it("one per kind and side, an event of unknown team counts for nobody", () => {
    const s = snap([
      ev({ at: 10, kind: "BaronKill", team: "ORDER", stolen: false }), ev({ at: 11, kind: "BaronKill", team: "ORDER", stolen: false }),
      ev({ at: 12, kind: "BaronKill", team: null, stolen: false }), ev({ at: 13, kind: "Ace", team: "CHAOS" }),
    ]);
    expect(causesOf(s, 0, 100)).toEqual([{ kind: "baron", ours: true }, { kind: "ace", ours: false }]);
  });
  it("seen from CHAOS every ours flips", () => {
    const base = snapshot();
    const s = snap([ev({ at: 10, kind: "BaronKill", team: "ORDER", stolen: false }), ev({ at: 11, kind: "TurretKilled", side: "CHAOS", by: 0 })], { me: 5, players: base.players });
    expect(causesOf(s, 0, 100)).toEqual([{ kind: "baron", ours: false }, { kind: "turret", ours: false }]);
  });
  it("causeText reads the t() key of its kind and side, in both languages", () => {
    expect(causeText({ kind: "baron", ours: true })).toBe("Baron pris");
    expect(causeText({ kind: "turret", ours: false })).toBe("Tourelle perdue");
    setLanguage("en");
    expect(causeText({ kind: "baron", ours: true })).toBe("Baron taken");
  });
});
