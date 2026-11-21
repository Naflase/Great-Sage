import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import type { GameSnapshot, LiveEvent } from "../coach/liveData.js";
import type { CoachEvent } from "../coach/session.js";
import { CHIP_HISTORY_S, CHIP_START, TREND_POINTS, TREND_WINDOW_S, stepChip, type ChipState } from "../coach/chip.js";
import { percentOf } from "../coach/winModel.js";
import { snapshot } from "./coachFixture.js";
import { at, goldModel, placeholderModel } from "./coachWinFixture.js";

const baron = (atS: number): LiveEvent => ({ id: 100, at: atS, kind: "BaronKill", team: "ORDER", stolen: false });
/** The fixture at `time`; `extra` events are added to its own, never replacing them. */
const withTime = (time: number, extra: LiveEvent[] = []) => snapshot({ time, events: [...snapshot().events, ...extra] });
const start = (s: GameSnapshot): CoachEvent => ({ type: "start", snapshot: s, resumed: s.time >= 90 });
const tick = (s: GameSnapshot): CoachEvent => ({ type: "tick", snapshot: s, fresh: [] });

beforeEach(() => setLanguage("fr"));

describe("chip (plan 22, 5)", () => {
  it("constants", () => {
    expect([TREND_WINDOW_S, TREND_POINTS, CHIP_HISTORY_S]).toEqual([60, 2, 120]);
    expect(CHIP_START).toEqual({ samples: [], shown: null });
  });

  it("start on the fixture at 1130 shows 58 % flat at once, also when resumed", () => {
    const s = withTime(1130);
    expect(percentOf(placeholderModel(), s)).toBe(58);
    const r = stepChip(CHIP_START, start(s), placeholderModel());
    expect(r.chip).toEqual({ text: "58 %", trend: "flat" });
    expect(r.state.samples).toEqual([{ at: 1130, pct: 58 }]);
    expect(r.state.shown).toEqual({ text: "58 %", trend: "flat" });
    setLanguage("en");
    expect(stepChip(CHIP_START, start(s), placeholderModel()).chip).toEqual({ text: "58%", trend: "flat" });
  });

  it("the same value again changes nothing", () => {
    const m = placeholderModel();
    const a = stepChip(CHIP_START, start(withTime(1130)), m);
    const r = stepChip(a.state, tick(withTime(1131)), m);
    expect("chip" in r).toBe(false);
    expect(r.state.samples).toHaveLength(2);
  });

  it("a Baron at 1530: 58 then 75 is up, 60 once the buff is gone is down, 60 s later at the same value is flat", () => {
    const m = placeholderModel();
    let r = stepChip(CHIP_START, start(withTime(1480)), m);
    expect(r.chip).toEqual({ text: "58 %", trend: "flat" });
    const b = withTime(1540, [baron(1530)]);
    expect(percentOf(m, b)).toBe(75);
    r = stepChip(r.state, tick(b), m);
    expect(r.chip).toEqual({ text: "75 %", trend: "up" });
    const d = withTime(1711, [baron(1530)]);
    expect(percentOf(m, d)).toBe(60);
    r = stepChip(r.state, tick(d), m);
    expect(r.chip).toEqual({ text: "60 %", trend: "down" });
    r = stepChip(r.state, tick(withTime(1771, [baron(1530)])), m);
    expect(r.chip).toEqual({ text: "60 %", trend: "flat" });
  });

  it("the first sample is the reference while the game was joined less than 60 s ago", () => {
    const m = goldModel();
    let r = stepChip(CHIP_START, start(at(50, 1000)), m);
    r = stepChip(r.state, tick(at(53, 1030)), m);
    expect(r.chip).toEqual({ text: "53 %", trend: "up" });
    r = stepChip(r.state, tick(at(48, 1050)), m);
    expect(r.chip).toEqual({ text: "48 %", trend: "down" });
  });

  it("a one-point jitter keeps the trend flat", () => {
    const m = goldModel();
    let r = stepChip(CHIP_START, start(at(58, 1000)), m);
    for (const [p, t] of [[59, 1010], [57, 1020], [59, 1030], [58, 1070]] as const) {
      r = stepChip(r.state, tick(at(p, t)), m);
      expect(r.state.shown?.trend).toBe("flat");
    }
    expect(r.state.shown).toEqual({ text: "58 %", trend: "flat" });
  });

  it("exactly +2 points over the reference is up, +1 is flat, and exactly -2 is down", () => {
    const m = goldModel();
    const from = stepChip(CHIP_START, start(at(58, 1000)), m);
    expect(stepChip(from.state, tick(at(60, 1070)), m).chip).toEqual({ text: "60 %", trend: "up" });
    expect(stepChip(from.state, tick(at(59, 1070)), m).chip).toEqual({ text: "59 %", trend: "flat" });
    expect(stepChip(from.state, tick(at(56, 1070)), m).chip).toEqual({ text: "56 %", trend: "down" });
    expect(stepChip(from.state, tick(at(57, 1070)), m).chip).toEqual({ text: "57 %", trend: "flat" });
  });

  it("end gives null and CHIP_START", () => {
    const m = placeholderModel();
    const a = stepChip(CHIP_START, start(withTime(1130)), m);
    const r = stepChip(a.state, { type: "end", result: "Win", last: withTime(1200) }, m);
    expect(r).toEqual({ state: CHIP_START, chip: null });
  });

  it("history never holds more than 120 s plus the reference", () => {
    const m = goldModel();
    let r = stepChip(CHIP_START, start(at(58, 1000)), m);
    for (let t = 1010; t <= 1400; t += 10) {
      r = stepChip(r.state, tick(at(58, t)), m);
      const old = r.state.samples.filter((x) => x.at < t - CHIP_HISTORY_S);
      expect(old.length).toBeLessThanOrEqual(1);
      expect(r.state.samples.length).toBeLessThanOrEqual(14);
    }
    // at 1400 the samples within 120 s are 1280, 1290 … 1400 (13); the reference (1340) is one of them
    expect(r.state.samples.map((x) => x.at)).toEqual(Array.from({ length: 13 }, (_, i) => 1280 + i * 10));
    // a long gap: the only older sample kept is the reference
    r = stepChip(r.state, tick(at(70, 1700)), m);
    expect(r.state.samples.map((x) => x.at)).toEqual([1400, 1700]);
    expect(r.chip).toEqual({ text: "70 %", trend: "up" });
  });

  it("a tick with no start before it starts flat", () => {
    const r: { state: ChipState; chip?: unknown } = stepChip(CHIP_START, tick(at(60, 500)), goldModel());
    expect(r.chip).toEqual({ text: "60 %", trend: "flat" });
  });
});
