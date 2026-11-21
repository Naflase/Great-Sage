import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { checkMessage, CHECK_AT_S, CHECK_WINDOW_S, itemMessage } from "../coach/msgPlan.js";
import { createEngine } from "../coach/engine.js";
import type { CoachContext, MatchPlan, PlannedItem } from "../coach/messages.js";
import type { GameSnapshot } from "../coach/liveData.js";
import { snapshot } from "./coachFixture.js";

const TRINITY: PlannedItem = { id: 3078, name: "Trinité", price: 3333, components: [3057, 3067] };
const OTHER: PlannedItem = { id: 6333, name: "Danse de mort", price: 3300, components: [] };
const plan = (items: PlannedItem[], csPerMin: number | null = null, champion?: string): MatchPlan =>
  champion === undefined ? { items, csPerMin } : { items, csPerMin, champion };
const mine = (gold: number, owned: Array<[number, number]> = [], time = 700, cs = 62): GameSnapshot => {
  const s = snapshot({ time, gold, events: [] });
  s.players = s.players.map((p, i) => i === s.me
    ? { ...p, cs, items: owned.map(([id, price]) => ({ id, price, count: 1 })), itemValue: owned.reduce((a, [, pr]) => a + pr, 0) }
    : p);
  return s;
};
const ctx = (snap: GameSnapshot, p: MatchPlan | null): CoachContext => ({ snapshot: snap, fresh: [], plan: p });
const step5 = (snap: GameSnapshot, p: MatchPlan | null, state = itemMessage.init()) => itemMessage.step(state, ctx(snap, p));

beforeEach(() => setLanguage("fr"));

describe("message 5: next planned item", () => {
  it("no plan: message 5 never pends", () => {
    expect(step5(mine(99_999), null).pending).toEqual([]);
    expect(step5(mine(99_999), plan([])).pending).toEqual([]);
  });
  it("Trinité payable when gold covers what is left", () => {
    const own: Array<[number, number]> = [[3057, 700]];
    expect(step5(mine(2632, own), plan([TRINITY])).pending).toEqual([]);
    const r = step5(mine(2633, own), plan([TRINITY]));
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].key).toBe("item:3078");
    expect(r.pending[0].line(ctx(mine(2633, own), plan([TRINITY]))).fr).toBe("Trinité payable");
  });
  it("an owned planned item is skipped for the next one", () => {
    const r = step5(mine(3300, [[3078, 3333]]), plan([TRINITY, OTHER]));
    expect(r.pending.map((p) => p.key)).toEqual(["item:6333"]);
  });
  it("each item is told once", () => {
    const s = mine(4000), p = plan([TRINITY]);
    const a = step5(s, p);
    expect(a.pending).toHaveLength(1);
    expect(step5(s, p, a.state).pending).toEqual([]);
  });
  it("no longer valid once gold is spent", () => {
    const p = plan([TRINITY]);
    const [pend] = step5(mine(4000), p).pending;
    expect(pend.valid(ctx(mine(4000), p))).toBe(true);
    expect(pend.valid(ctx(mine(100), p))).toBe(false);
    expect(pend.valid(ctx(mine(4000, [[3078, 3333]]), p))).toBe(false);
  });
  it("a hostile item name shows cleaned or not at all, never raw", () => {
    const hostile = plan([{ ...TRINITY, name: "<b>x</b>‮" }]);
    const [pend] = step5(mine(4000), hostile).pending;
    if (pend) {
      const fr = pend.line(ctx(mine(4000), hostile)).fr;
      expect(fr).not.toContain("‮");
    }
    const none = step5(mine(4000), plan([{ ...TRINITY, name: "‮\u0000" }]));
    expect(none.pending).toEqual([]);
  });
});

describe("a plan for another champion is no plan", () => {
  // The active player of the fixture plays Garen.
  it("message 5 never pends with the plan of Darius, and does with Garen in any case", () => {
    expect(step5(mine(99_999), plan([TRINITY], 7, "Darius")).pending).toEqual([]);
    expect(step5(mine(99_999), plan([TRINITY], 7, "Garen")).pending).toHaveLength(1);
    expect(step5(mine(99_999), plan([TRINITY], 7, "garen")).pending).toHaveLength(1);
  });
  it("message 8 reads no target from the plan of Darius, and the target with garen (case)", () => {
    const s = mine(0, [], 600, 62);
    const check = (p: MatchPlan) => checkMessage.step(checkMessage.init(), ctx(s, p)).pending[0].line(ctx(s, p)).fr;
    expect(check(plan([TRINITY], 7, "Darius"))).toBe("Sbires 6,2/min");
    expect(check(plan([TRINITY], 7, "garen"))).toBe("Sbires 6,2/min · plan : 7");
  });
  it("a plan that changes champion between the pending and the saying is not read", () => {
    const s = mine(0, [], 600, 62);
    const [pend] = checkMessage.step(checkMessage.init(), ctx(s, plan([], 7, "Garen"))).pending;
    expect(pend.line(ctx(s, plan([], 7, "Darius"))).fr).toBe("Sbires 6,2/min");
  });
});

describe("message 8: farm checks", () => {
  const step8 = (snap: GameSnapshot, p: MatchPlan | null, state = checkMessage.init()) => checkMessage.step(state, ctx(snap, p));
  it("the 10-minute check reads Sbires 6,2/min · plan : 7 (fr) and CS 6.2/min · plan: 7 (en)", () => {
    const s = mine(0, [], 600, 62), p = plan([], 7);
    const [pend] = step8(s, p).pending;
    expect(pend.key).toBe("check:600");
    expect(pend.until).toBe(600 + CHECK_WINDOW_S);
    expect(pend.line(ctx(s, p)).fr).toBe("Sbires 6,2/min · plan : 7");
    setLanguage("en");
    expect(pend.line(ctx(s, p)).fr).toBe("CS 6.2/min · plan: 7");
  });
  it("without a plan it reads Sbires 6,2/min", () => {
    const s = mine(0, [], 600, 62);
    expect(step8(s, null).pending[0].line(ctx(s, null)).fr).toBe("Sbires 6,2/min");
  });
  it("outside the window nothing pends", () => {
    expect(step8(mine(0, [], 599), null).pending).toEqual([]);
    expect(step8(mine(0, [], 600 + CHECK_WINDOW_S), null).pending).toEqual([]);
    expect(CHECK_AT_S).toEqual([600, 1200]);
  });
  it("joining at 10:40 gives no 10-minute check", () => {
    const e = createEngine({ defs: [checkMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: mine(0, [], 640, 70), resumed: true }, 0);
    for (let s = 641; s < 700; s++) expect(e.handle({ type: "tick", snapshot: mine(0, [], s, 70), fresh: [] }, s * 1000)).toBeNull();
  });
  it("the 20-minute check comes once", () => {
    const e = createEngine({ defs: [checkMessage], enabled: () => true, plan: () => null });
    e.handle({ type: "start", snapshot: mine(0, [], 1190, 150), resumed: false }, 0);
    const out: string[] = [];
    for (let s = 1191; s < 1240; s++) {
      const l = e.handle({ type: "tick", snapshot: mine(0, [], s, 150), fresh: [] }, s * 10_000);
      if (l) out.push(l.fr);
    }
    expect(out).toEqual(["Sbires 7,5/min"]);
  });
  it("the line never contains the raw cs count 62", () => {
    const s = mine(0, [], 600, 62);
    expect(step8(s, plan([], 7)).pending[0].line(ctx(s, plan([], 7))).fr).not.toContain("62");
  });
});
