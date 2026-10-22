import { describe, expect, it } from "vitest";
import { dayHabits, dayKey, eveningDue, greetingStillValid, nextQuestion, nightDue, onMoment, repriseDue, type RitualStamps } from "../rituals.js";

const minute = 60_000;
const hour = 3600_000;
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).getTime();
const stamps = (extra: Partial<RitualStamps> = {}): RitualStamps => ({ bonjour: null, rebonjour: null, soir: null, nuit: null, question: null, reprise: {}, ...extra });
const unknown = { usualEnd: null, worksEvening: false };
const evening = { usualEnd: 1020, worksEvening: true };

describe("ritual days and greetings", () => {
  it("the day turns at 5:00, not at midnight", () => {
    expect(dayKey(at(22, 4, 59))).toBe("2026-10-21");
    expect(dayKey(at(22, 5))).toBe("2026-10-22");
    expect(dayKey(at(22, 5, 1))).toBe("2026-10-22");
    expect(dayKey(new Date(2026, 0, 1, 4).getTime())).toBe("2025-12-31");
  });

  it("greets once per day on opening or return, including across 5:00", () => {
    expect(onMoment({ kind: "ouverture", at: at(22, 8), absentMs: null }, stamps())).toBe("bonjour");
    expect(onMoment({ kind: "retour", at: at(22, 5, 1), absentMs: minute }, stamps({ bonjour: "2026-10-21" }))).toBe("bonjour");
    expect(onMoment({ kind: "ouverture", at: at(22, 8), absentMs: null }, stamps({ bonjour: "2026-10-22" }))).toBeNull();
  });

  it.each([
    [20 * minute, 3 * hour, "rebonjour"],
    [10 * minute, 3 * hour, null],
    [20 * minute, hour, null],
    [null, 3 * hour, "rebonjour"],
    [15 * minute, 2 * hour, "rebonjour"],
    [15 * minute - 1, 2 * hour, null],
    [20 * minute, 2 * hour - 1, null],
  ] as const)("return after %s ms with last return %s ms ago gives %s", (absentMs, gap, expected) => {
    const now = at(22, 10);
    expect(onMoment({ kind: "retour", at: now, absentMs }, stamps({ bonjour: "2026-10-22", rebonjour: now - gap }))).toBe(expected);
  });

  it("allows a first rebonjour without a previous return stamp", () => {
    expect(onMoment({ kind: "retour", at: at(22, 10), absentMs: null }, stamps({ bonjour: "2026-10-22" }))).toBe("rebonjour");
  });

  it("a deferred greeting expires at noon or on another day", () => {
    expect(greetingStillValid("2026-10-22", at(22, 11, 59))).toBe(true);
    expect(greetingStillValid("2026-10-22", at(22, 12))).toBe(false);
    expect(greetingStillValid("2026-10-21", at(22, 8))).toBe(false);
  });

  it("a held greeting is not given at 2 am", () => {
    expect(greetingStillValid("2026-10-21", at(22, 2))).toBe(false);
    expect(greetingStillValid("2026-10-22", at(22, 5))).toBe(true);
  });
});

describe("day habits", () => {
  it("needs five distinct active days to detect evening work", () => {
    const activity = [18, 19, 20, 21].flatMap((d) => [at(d, 18), at(d, 23)]);
    expect(dayHabits(activity, at(22, 12))).toEqual(unknown);
    expect(dayHabits([...activity, at(17, 23)], at(22, 12))).toEqual({ usualEnd: 1080, worksEvening: true });
  });

  it("needs five distinct active days to know the usual end", () => {
    expect(dayHabits([18, 19, 20, 21].flatMap((d) => [at(d, 10), at(d, 16)]), at(22, 12))).toEqual(unknown);
    expect(dayHabits([], at(22, 12))).toEqual(unknown);
  });

  it("uses the median last activity and detects evening work", () => {
    const activity = [16, 17, 18, 19, 20, 21].map((d) => at(d, 23, 30));
    expect(dayHabits(activity.reverse(), at(22, 12))).toEqual({ usualEnd: 1110, worksEvening: true });
    expect(dayHabits([16, 17, 18, 19, 20, 21].map((d) => at(d, 16)), at(22, 12))).toEqual({ usualEnd: 660, worksEvening: false });
  });

  it("counts post-midnight activity in the previous day and ignores old and future activity", () => {
    const activity = [16, 17, 18, 19, 20].flatMap((d) => [at(d, 19), at(d + 1, 1)]);
    expect(dayHabits([...activity, at(1, 23), at(23, 23)], at(22, 12))).toEqual({ usualEnd: 1200, worksEvening: true });
  });

  it("uses a median rather than the latest outlier and includes an evening share of one half", () => {
    const activity = [at(16, 16), at(17, 16), at(18, 16), at(19, 20), at(20, 20), at(21, 22)];
    expect(dayHabits(activity, at(22, 12))).toEqual({ usualEnd: 780, worksEvening: true });
  });
});

describe("night and evening rituals", () => {
  it("an early finisher gets no night reminder in the afternoon", () => {
    const h = { usualEnd: 660, worksEvening: false };
    for (const now of [at(22, 17), at(22, 21, 59), at(23, 5)]) {
      expect(nightDue(h, now, stamps(), now)).toBe(false);
    }
    for (const now of [at(22, 22), at(23, 4, 59)]) {
      expect(nightDue(h, now, stamps(), now)).toBe(true);
    }
  });

  it("no evening review in the afternoon for an early finisher", () => {
    const h = { usualEnd: 660, worksEvening: true };
    for (const now of [at(22, 15, 45), at(22, 17, 59)]) {
      expect(eveningDue(h, now, stamps(), true, now)).toBe(false);
    }
    const now = at(22, 18);
    expect(eveningDue(h, now, stamps(), true, now)).toBe(true);
  });

  it("evening and night never fire together", () => {
    for (const now of [at(22, 22, 1), at(23, 0), at(23, 4, 59)]) {
      expect(nightDue(evening, now, stamps(), now)).toBe(true);
      expect(eveningDue(evening, now, stamps(), true, now)).toBe(false);
    }
  });

  it("allows a post-midnight evening review only for a post-midnight usual end", () => {
    const now = at(23, 0, 45);
    expect(eveningDue({ usualEnd: 1200, worksEvening: true }, now, stamps(), true, now)).toBe(true);
    expect(eveningDue(evening, now, stamps({ nuit: now - minute }), true, now)).toBe(false);
  });

  it("without habits reminds only after midnight while recently active", () => {
    const now = at(22, 0, 30);
    expect(nightDue(unknown, now - 2 * minute, stamps(), now)).toBe(true);
    expect(nightDue(unknown, at(21, 22, 58), stamps(), at(21, 23))).toBe(false);
    expect(nightDue(unknown, now - 15 * minute, stamps(), now)).toBe(false);
    expect(nightDue(unknown, null, stamps(), now)).toBe(false);
    expect(nightDue(unknown, at(22, 5), stamps(), at(22, 5))).toBe(false);
  });

  it("follows the habitual end and spaces reminders by ninety minutes", () => {
    const h = { usualEnd: 1110, worksEvening: true };
    const now = at(22, 0);
    expect(nightDue(h, now, stamps(), now)).toBe(true);
    expect(nightDue(h, at(21, 23), stamps(), at(21, 23))).toBe(false);
    expect(nightDue(h, now, stamps({ nuit: now - 60 * minute }), now)).toBe(false);
    expect(nightDue(h, now, stamps({ nuit: now - 95 * minute }), now)).toBe(true);
    expect(nightDue(h, now - 10 * minute, stamps({ nuit: now - 90 * minute }), now)).toBe(true);
  });

  it("offers the evening ritual fifteen minutes before usual end, once per day", () => {
    const now = at(22, 21, 46);
    expect(eveningDue(evening, now, stamps(), true, now)).toBe(true);
    expect(eveningDue(evening, at(22, 21, 40), stamps(), true, at(22, 21, 40))).toBe(false);
    expect(eveningDue(evening, now, stamps({ soir: "2026-10-22" }), true, now)).toBe(false);
    expect(eveningDue(evening, now, stamps({ soir: "2026-10-21" }), true, now)).toBe(true);
    expect(eveningDue(evening, now, stamps(), false, now)).toBe(false);
    expect(eveningDue({ ...evening, worksEvening: false }, now, stamps(), true, now)).toBe(false);
    expect(eveningDue({ ...evening, usualEnd: null }, now, stamps(), true, now)).toBe(false);
    expect(eveningDue(evening, null, stamps(), true, now)).toBe(false);
    expect(eveningDue(evening, now - 15 * minute, stamps(), true, now)).toBe(false);
  });
});

describe("project returns and habit questions", () => {
  it("offers a return once per project per ritual day", () => {
    const s = stamps({ reprise: { alpha: "2026-10-22" } });
    expect(repriseDue("alpha", s, at(22, 10))).toBe(false);
    expect(repriseDue("beta", s, at(22, 10))).toBe(true);
    expect(repriseDue("alpha", s, at(23, 5))).toBe(true);
  });

  it("asks weather then news then evening only for evening workers", () => {
    const now = at(22, 8);
    expect(nextQuestion([], unknown, stamps(), now)).toBe("meteo");
    expect(nextQuestion(["meteo"], unknown, stamps(), now)).toBe("actus");
    expect(nextQuestion(["meteo", "actus"], unknown, stamps(), now)).toBeNull();
    expect(nextQuestion(["meteo", "actus"], evening, stamps(), now)).toBe("soir");
    expect(nextQuestion(["meteo", "actus", "soir"], evening, stamps(), now)).toBeNull();
    expect(nextQuestion([], evening, stamps({ question: "2026-10-22" }), now)).toBeNull();
    expect(nextQuestion([], evening, stamps({ question: "2026-10-21" }), now)).toBe("meteo");
  });
});
