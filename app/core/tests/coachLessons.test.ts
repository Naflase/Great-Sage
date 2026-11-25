import { describe, expect, it } from "vitest";
import {
  dayOf, LESSON_CHAMPIONS_MAX, LESSON_MAX_AGE_DAYS, LESSONS_FILE_MAX_BYTES, lessonsFor, lessonsText, NO_LESSONS, parseLessons, withLessons,
  type LessonsFile,
} from "../coach/lessons.js";

// Claim under test: the lessons file holds only a champion key, a day and kinds of points, bounded to
// LESSON_CHAMPIONS_MAX champions and LESSON_MAX_AGE_DAYS days; anything else read from disk is dropped, never thrown.

const DAY = "2026-11-21";
/** `n` days after DAY, as a local day. */
const after = (n: number): string => dayOf(new Date(2026, 10, 21 + n));
const garen = (): LessonsFile => withLessons(NO_LESSONS, "Garen", ["vision", "cs"], DAY);
const fileOf = (champions: Record<string, unknown>): string => JSON.stringify({ v: 1, champions });
const ANNIE = { day: DAY, points: ["deaths"] };

describe("constants and helpers", () => {
  it("the bounds the plan names", () => {
    expect([LESSON_CHAMPIONS_MAX, LESSON_MAX_AGE_DAYS, LESSONS_FILE_MAX_BYTES]).toEqual([40, 60, 8192]);
    expect(NO_LESSONS).toEqual({ v: 1, champions: {} });
    expect(Object.isFrozen(NO_LESSONS) && Object.isFrozen(NO_LESSONS.champions)).toBe(true);
  });

  it("dayOf is the local date", () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(dayOf(new Date(2026, 10, 21, 0, 0))).toBe(DAY);
    expect(after(60)).toBe("2027-01-20");
  });
});

describe("withLessons and lessonsFor", () => {
  it("the format: champion key in lower case, the day, points in LESSON_ORDER", () => {
    expect(garen()).toEqual({ v: 1, champions: { garen: { day: DAY, points: ["cs", "vision"] } } });
    expect(NO_LESSONS).toEqual({ v: 1, champions: {} });   // not mutated
  });

  it("read back on the same champion, whatever its case, up to 60 days later", () => {
    const f = garen();
    expect(lessonsFor(f, "GAREN", "2026-11-22")).toEqual(["cs", "vision"]);
    expect(lessonsFor(f, "Garen", DAY)).toEqual(["cs", "vision"]);
    expect(lessonsFor(f, "Garen", after(60))).toEqual(["cs", "vision"]);
    expect(lessonsFor(f, "Garen", after(61))).toEqual([]);
    expect(lessonsFor(f, "Garen", after(-1))).toEqual([]);   // a day before the entry
    expect(lessonsFor(f, "Annie", DAY)).toEqual([]);
    expect(lessonsFor(f, "Garen", "21/11/2026")).toEqual([]);
  });

  it("lessonsFor gives a copy", () => {
    const f = garen();
    lessonsFor(f, "Garen", DAY).push("kp");
    expect(f.champions.garen!.points).toEqual(["cs", "vision"]);
  });

  it("no points: the champion's old points are forgotten", () => {
    const f = withLessons(garen(), "Annie", ["deaths"], DAY);
    expect(withLessons(f, "Garen", [], after(1))).toEqual({ v: 1, champions: { annie: { day: DAY, points: ["deaths"] } } });
  });

  it("a new game replaces the champion's entry", () => {
    expect(withLessons(garen(), "Garen", ["kp"], after(3)).champions).toEqual({ garen: { day: after(3), points: ["kp"] } });
  });

  it("keep (R27): the entry's kinds this game could not judge stay, judged kinds replace", () => {
    // Garen held cs and vision; this game had no CS target: cs stays, vision was judged fine and goes, kp is new
    expect(withLessons(garen(), "Garen", ["kp"], after(3), ["cs", "deaths"]).champions).toEqual({ garen: { day: after(3), points: ["cs", "kp"] } });
    // nothing to work on this game, cs unjudged: the entry keeps cs alone
    expect(withLessons(garen(), "Garen", [], after(3), ["cs"]).champions).toEqual({ garen: { day: after(3), points: ["cs"] } });
    // nothing held for that kind before: nothing kept
    expect(withLessons(garen(), "Garen", [], after(3), ["deaths", "kp"]).champions).toEqual({});
    // another champion's entry is never carried over
    expect(withLessons(garen(), "Annie", ["kp"], DAY, ["cs", "vision"]).champions.annie).toEqual({ day: DAY, points: ["kp"] });
  });

  it("keep: an entry older than 60 days carries nothing; this game's points come first within three", () => {
    expect(withLessons(garen(), "Garen", [], after(61), ["cs", "vision"]).champions).toEqual({});
    expect(withLessons(garen(), "Garen", [], after(60), ["cs", "vision"]).champions.garen!.points).toEqual(["cs", "vision"]);
    const four = withLessons(NO_LESSONS, "Garen", ["deaths"], DAY);
    expect(withLessons(four, "Garen", ["cs", "vision", "kp"], after(1), ["deaths"]).champions.garen!.points).toEqual(["cs", "vision", "kp"]);
    expect(withLessons(four, "Garen", ["cs", "kp"], after(1), ["deaths"]).champions.garen!.points).toEqual(["deaths", "cs", "kp"]);
  });

  it("entries older than 60 days or dated after the day are removed", () => {
    let f = withLessons(NO_LESSONS, "Annie", ["deaths"], DAY);
    f = withLessons(f, "Ahri", ["cs"], after(1));
    const later = withLessons(f, "Garen", ["kp"], after(61));
    expect(Object.keys(later.champions)).toEqual(["garen", "ahri"]);   // Annie 61 days old, Ahri 60
    const earlier = withLessons(f, "Garen", ["kp"], DAY);
    expect(Object.keys(earlier.champions)).toEqual(["garen", "annie"]);   // Ahri is dated after DAY
  });

  it("a 41st champion drops the oldest", () => {
    let f: LessonsFile = NO_LESSONS;
    const names = Array.from({ length: LESSON_CHAMPIONS_MAX + 1 }, (_, i) => `champ${String.fromCharCode(97 + (i % 26))}${i}`);
    names.forEach((n, i) => { f = withLessons(f, n, ["cs"], after(i)); });
    expect(Object.keys(f.champions)).toHaveLength(LESSON_CHAMPIONS_MAX);
    expect(f.champions[names[0]!]).toBeUndefined();
    expect(f.champions[names[1]!]).toBeDefined();
    expect(f.champions[names[40]!]).toEqual({ day: after(40), points: ["cs"] });
  });

  it("a 41st champion on the same day is kept: the one written wins a tie", () => {
    let f: LessonsFile = NO_LESSONS;
    const names = Array.from({ length: LESSON_CHAMPIONS_MAX + 1 }, (_, i) => `champ${String.fromCharCode(97 + (i % 26))}${i}`);
    for (const n of names) f = withLessons(f, n, ["cs"], DAY);
    expect(Object.keys(f.champions)).toHaveLength(LESSON_CHAMPIONS_MAX);
    expect(f.champions[names[40]!]).toBeDefined();
    expect(f.champions[names[0]!]).toBeUndefined();
  });

  it("points out of LESSON_ORDER or repeated are not kept; at most three", () => {
    const f = withLessons(NO_LESSONS, "Garen", ["kp", "kp", "x" as never, "vision", "deaths", "cs"], DAY);
    expect(f.champions.garen!.points).toEqual(["deaths", "cs", "vision"]);
  });

  it("a champion key or a day the file would refuse: the file unchanged", () => {
    const f = garen();
    for (const [c, d] of [["lee sin", DAY], ["__proto__", DAY], ["a".repeat(31), DAY], ["", DAY], ["Annie", "2026-13-01"], ["Annie", "21/11/2026"], ["Annie", "2026-02-30"]] as const) {
      expect(withLessons(f, c, ["cs"], d)).toBe(f);
    }
    expect(Object.getPrototypeOf(f.champions)).toBe(Object.prototype);
  });

  it("a round-trip through lessonsText and parseLessons gives the same file", () => {
    const f = withLessons(withLessons(garen(), "Annie", ["deaths", "kp"], after(2)), "MonkeyKing", ["cs"], after(3));
    expect(parseLessons(lessonsText(f))).toEqual(f);
    expect(parseLessons(lessonsText(NO_LESSONS))).toEqual(NO_LESSONS);
  });
});

describe("parseLessons refuses each bad entry alone", () => {
  const cases: Array<[string, string, unknown]> = [
    ["an upper-case key", "Garen", { day: DAY, points: ["cs"] }],
    ["a key with a space", "lee sin", { day: DAY, points: ["cs"] }],
    ["a key of 31 characters", "a".repeat(31), { day: DAY, points: ["cs"] }],
    ["an empty key", "", { day: DAY, points: ["cs"] }],
    ["a month 13", "garen", { day: "2026-13-01", points: ["cs"] }],
    ["a day in another format", "garen", { day: "21/11/2026", points: ["cs"] }],
    ["a day that is not a date", "garen", { day: "2026-02-30", points: ["cs"] }],
    ["a day that is a number", "garen", { day: 20261121, points: ["cs"] }],
    ["an unknown point", "garen", { day: DAY, points: ["x"] }],
    ["a duplicate point", "garen", { day: DAY, points: ["cs", "cs"] }],
    ["four points", "garen", { day: DAY, points: ["deaths", "cs", "vision", "kp"] }],
    ["no points", "garen", { day: DAY, points: [] }],
    ["points that are not a list", "garen", { day: DAY, points: "cs" }],
    ["an extra key", "garen", { day: DAY, points: ["cs"], riotId: "Joueur9#TEST" }],
    ["an entry that is a list", "garen", [DAY, ["cs"]]],
    ["an entry that is null", "garen", null],
  ];
  it.each(cases)("%s", (_, key, entry) => {
    const text = fileOf({ annie: ANNIE, [key]: entry });
    expect(parseLessons(text)).toEqual({ v: 1, champions: { annie: ANNIE } });
  });

  it("a key __proto__ built with JSON.parse", () => {
    const text = `{"v":1,"champions":{"__proto__":{"day":"${DAY}","points":["cs"]},"annie":${JSON.stringify(ANNIE)}}}`;
    const f = parseLessons(text);
    expect(f).toEqual({ v: 1, champions: { annie: ANNIE } });
    expect(Object.getPrototypeOf(f.champions)).toBe(Object.prototype);
    expect(Object.keys(f.champions)).toEqual(["annie"]);
    expect(lessonsFor(f, "__proto__", DAY)).toEqual([]);
  });

  it("points are kept in LESSON_ORDER", () => {
    expect(parseLessons(fileOf({ garen: { day: DAY, points: ["vision", "deaths"] } })).champions.garen!.points).toEqual(["deaths", "vision"]);
  });

  it.each([
    ["v: 2", JSON.stringify({ v: 2, champions: { annie: ANNIE } })],
    ["no v", JSON.stringify({ champions: { annie: ANNIE } })],
    ["not JSON", "{oops"],
    ["null text", null],
    ["empty text", ""],
    ["JSON null", "null"],
    ["a list", "[]"],
    ["a number", "1"],
    ["champions a list", JSON.stringify({ v: 1, champions: [ANNIE] })],
    ["champions null", JSON.stringify({ v: 1, champions: null })],
    ["champions missing", JSON.stringify({ v: 1 })],
  ])("a whole file with %s is NO_LESSONS", (_, text) => {
    expect(() => parseLessons(text)).not.toThrow();
    expect(parseLessons(text)).toEqual(NO_LESSONS);
  });

  it("champions inherited from the prototype are not read", () => {
    const text = `{"v":1,"__proto__":{"champions":{"annie":${JSON.stringify(ANNIE)}}}}`;
    expect(parseLessons(text)).toEqual(NO_LESSONS);
  });

  it("more than 40 valid entries: the newest by day kept, ties in key order", () => {
    const champions: Record<string, unknown> = {};
    for (let i = 0; i < 45; i++) champions[`champ${String.fromCharCode(97 + (i % 26))}${i}`] = { day: after(i < 5 ? -10 - i : 0), points: ["cs"] };
    champions.zed = { day: after(1), points: ["kp"] };
    const f = parseLessons(fileOf(champions));
    const keys = Object.keys(f.champions);
    expect(keys).toHaveLength(LESSON_CHAMPIONS_MAX);
    expect(keys).toContain("zed");
    for (let i = 0; i < 5; i++) expect(keys).not.toContain(`champ${String.fromCharCode(97 + i)}${i}`);   // the oldest
    expect(keys).not.toContain(`champ${String.fromCharCode(97 + (44 % 26))}44`);   // the last tie, in key order
    expect(keys).toContain(`champ${String.fromCharCode(97 + (43 % 26))}43`);
  });
});

describe("lessonsText", () => {
  /** 40 champions with the longest key and the longest points. */
  const full = (): LessonsFile => {
    let f: LessonsFile = NO_LESSONS;
    for (let i = 0; i < LESSON_CHAMPIONS_MAX; i++) {
      const key = String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)) + "x".repeat(28);
      f = withLessons(f, key, ["deaths", "cs", "vision"], after(i));
    }
    return f;
  };

  it("a full file stays below LESSONS_FILE_MAX_BYTES, at most 90 bytes per entry", () => {
    const f = full();
    expect(Object.keys(f.champions)).toHaveLength(LESSON_CHAMPIONS_MAX);
    const text = lessonsText(f);
    expect(Buffer.byteLength(text)).toBeLessThan(LESSONS_FILE_MAX_BYTES);
    for (const [k, e] of Object.entries(f.champions)) expect(Buffer.byteLength(`${JSON.stringify(k)}:${JSON.stringify(e)},`)).toBeLessThanOrEqual(90);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(22 + 90 * LESSON_CHAMPIONS_MAX);
  });

  it("the file holds no identity and no number", () => {
    const text = lessonsText(full());
    expect(text).toMatch(/^[{}[\]":,a-z0-9-]*$/);
    expect(text.replace(/"\d{4}-\d{2}-\d{2}"/g, "").replace('"v":1', "")).not.toMatch(/\d/);
  });
});
