import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { objectiveState, SOUL_POINT, TIMERS } from "../coach/objectives.js";
import { objectivesMessage, REMINDER_MIN_S, REMINDER_S } from "../coach/msgObjectives.js";
import { createEngine } from "../coach/engine.js";
import type { GameSnapshot, LiveEvent, Team } from "../coach/liveData.js";
import { snapshot } from "./coachFixture.js";

let id = 0;
const drag = (at: number, team: Team | null, over: Partial<{ dragon: "Fire" | "Elder"; stolen: boolean }> = {}): LiveEvent =>
  ({ id: id++, at, kind: "DragonKill", dragon: over.dragon ?? "Fire", team, stolen: over.stolen ?? false });
const baron = (at: number, team: Team | null = "ORDER"): LiveEvent => ({ id: id++, at, kind: "BaronKill", team, stolen: false });
const inhib = (kind: "InhibKilled" | "InhibRespawned", at: number, side: Team, lane: "L" | "C" | "R" = "C"): LiveEvent =>
  ({ id: id++, at, kind, side, lane });
const snap = (time: number, events: LiveEvent[] = []): GameSnapshot => snapshot({ time, events });
const three = () => [drag(400, "ORDER"), drag(760, "ORDER"), drag(1100, "ORDER")];

/** Primes at `from`, ticks each second up to `to`; lines said (fr), each tick separated far enough by the engine's own pacing. */
function said(events: LiveEvent[], from: number, to: number): string[] {
  const e = createEngine({ defs: [objectivesMessage], enabled: () => true, plan: () => null });
  e.handle({ type: "start", snapshot: snap(from, events), resumed: false }, 0);
  const out: string[] = [];
  for (let s = from + 1; s <= to; s++) {
    const l = e.handle({ type: "tick", snapshot: snap(s, events), fresh: [] }, (s - from) * 10_000);
    if (l) out.push(l.fr);
  }
  return out;
}

beforeEach(() => { setLanguage("fr"); id = 0; });

describe("objectiveState", () => {
  it("counts dragons per team and names the soul", () => {
    let s = objectiveState(snap(1200, three()));
    expect(s.dragons.ORDER).toBe(SOUL_POINT);
    expect(s.soul).toBeNull();
    expect(s.dragonAt).toBe(1100 + TIMERS.dragonRespawn);
    expect(s.dragonAt).toBe(1400);
    s = objectiveState(snap(1500, [...three(), drag(1400, "ORDER")]));
    expect(s.soul).toBe("ORDER");
    expect(s.dragonAt).toBeNull();
    expect(s.elderAt).toBe(1400 + 360);
  });
  it("a stolen dragon counts for the team that killed it", () => {
    const s = objectiveState(snap(900, [drag(400, "CHAOS", { stolen: true })]));
    expect(s.dragons).toEqual({ ORDER: 0, CHAOS: 1 });
  });
  it("a dragon whose killer is unknown counts for nobody and still moves dragonAt", () => {
    const s = objectiveState(snap(900, [drag(400, null)]));
    expect(s.dragons).toEqual({ ORDER: 0, CHAOS: 0 });
    expect(s.dragonAt).toBe(700);
  });
  it("baronAt is 1200 until a kill, then kill + 360", () => {
    expect(objectiveState(snap(900)).baronAt).toBe(1200);
    const s = objectiveState(snap(1500, [baron(1300, "CHAOS")]));
    expect(s.baronAt).toBe(1660);
    expect(s.barons.CHAOS).toBe(1);
  });
  it("an inhibitor is down until InhibRespawned or respawnAt", () => {
    const down = inhib("InhibKilled", 1000, "CHAOS");
    expect(objectiveState(snap(1100, [down])).inhibs).toEqual([{ side: "CHAOS", lane: "C", respawnAt: 1300 }]);
    expect(objectiveState(snap(1200, [down, inhib("InhibRespawned", 1150, "CHAOS")])).inhibs).toEqual([]);
    expect(objectiveState(snap(1300, [down])).inhibs).toEqual([]);
  });
  it("counts the turrets lost", () => {
    const s = objectiveState(snap(900, [{ id: 0, at: 500, kind: "TurretKilled", side: "ORDER", by: null }]));
    expect(s.turretsLost).toEqual({ ORDER: 1, CHAOS: 0 });
  });
});

describe("objectives message", () => {
  it("the first dragon and a second dragon remind nothing", () => {
    expect(said([drag(400, "ORDER")], 660, 720)).toEqual([]);
    expect(said([drag(400, "ORDER"), drag(760, "ORDER")], 1020, 1080)).toEqual([]);
  });
  it("at soul point the line reads Dragon 1:00 · âme en jeu, and 0:50 when it goes out 10 s later", () => {
    expect(said(three(), 1300, 1340)).toEqual(["Dragon 1:00 · âme en jeu"]);
    const e = createEngine({ defs: [objectivesMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: snap(1300, three()), resumed: false }, 0);
    expect(e.handle({ type: "tick", snapshot: snap(1350, three()), fresh: [] }, 1000)?.fr).toBe("Dragon 0:50 · âme en jeu");
  });
  it("after the soul only the Elder is reminded, no dragon", () => {
    expect(said([...three(), drag(1400, "ORDER")], 1500, 1800)).toEqual(["Dragon ancestral 1:00"]);
  });
  it("Baron at 19:00 reads Baron 1:00", () => {
    expect(said([], 1100, 1150)).toEqual(["Baron 1:00"]);
  });
  it("the Elder and both inhibitor sides have their line", () => {
    const withSoul = [...three(), drag(1400, "ORDER")];
    expect(said(withSoul, 1690, 1740)).toEqual(["Dragon ancestral 1:00"]);
    const mine = [inhib("InhibKilled", 100, "ORDER")];
    expect(said(mine, 330, 360)).toEqual(["Inhibiteur allié 1:00"]);
    const theirs = [inhib("InhibKilled", 100, "CHAOS", "L")];
    expect(said(theirs, 330, 360)).toEqual(["Inhibiteur adverse 1:00"]);
  });
  it("a reminder with 44 s left is no longer valid", () => {
    const e = createEngine({ defs: [objectivesMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: snap(1000, []), resumed: false }, 0);
    // first seen 61 s ahead, queued at 60 s, then the poll gap leaves it unsaid until 44 s remain
    const r = objectivesMessage.step(objectivesMessage.init(), { snapshot: snap(1140, []), fresh: [], plan: null });
    expect(r.pending).toHaveLength(1);
    const p = r.pending[0];
    expect(p.valid({ snapshot: snap(1155, []), fresh: [], plan: null })).toBe(true);
    expect(p.valid({ snapshot: snap(1156, []), fresh: [], plan: null })).toBe(false);
    expect(p.until).toBe(1200 - REMINDER_MIN_S);
  });
  it("each spawn is reminded once", () => {
    expect(said([], 1130, 1160)).toEqual(["Baron 1:00"]);
    expect(REMINDER_S).toBe(60);
  });
  it("a reconnect inside the window says nothing: the past is primed", () => {
    expect(said([], 1150, 1160)).toEqual([]);
  });
  it("no line holds a player name, a score or the game clock", () => {
    const all = [...said(three(), 1300, 1340), ...said([], 1100, 1150), ...said([inhib("InhibKilled", 100, "ORDER")], 330, 360)];
    expect(all.length).toBe(3);
    for (const l of all) expect(l).not.toMatch(/Joueur|Garen|Darius|#TEST|\d{2}:\d{2}|1[0-9]{3}/);
  });
});
