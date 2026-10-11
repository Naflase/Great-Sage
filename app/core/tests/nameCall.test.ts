import { describe, expect, it } from "vitest";
import { cleanReading } from "../onboarding.js";
import { NAME_CALL_GAP_MS, wakeLine } from "../nameCall.js";

const OWNED = new Set(["naissance-nom-recu"]);

describe("cleanReading", () => {
  it.each([
    ["ナフラセ", "ナフラセ"],
    ["  ナフラセ  ", "ナフラセ"],
    ["アキ　タロウ", "アキ タロウ"],
    ["ジャン・ピエール", "ジャン・ピエール"],
    ["ラーメン", "ラーメン"],
    ["ア".repeat(24), "ア".repeat(24)],
  ])("accepts %s", (raw, expected) => expect(cleanReading(raw)).toBe(expected));

  it.each([
    ["empty", ""], ["spaces", "   "], ["Latin letters", "Naflase"], ["hiragana", "なふらせ"], ["kanji", "名前"],
    ["mixed", "ナフラセa"], ["digits", "ナフラ2"], ["25 characters", "ア".repeat(25)], ["only a dot", "・"], ["only a long mark", "ー"],
    ["control characters", "ナフ\u0007ラセ"], ["bidi mark", "ナ‮フ"], ["a number", 42], ["null", null], ["an object", { a: 1 }],
  ])("refuses %s", (_label, raw) => expect(cleanReading(raw)).toBeNull());
});

describe("wakeLine", () => {
  const who = { name: "Aki", sayName: true, reading: "アキ" };

  it("owned, consent, reading: subtitle and Japanese line", () => {
    expect(wakeLine(who, OWNED)).toEqual({ fr: "Je t'écoute, Aki.", jp: "アキ、聞いています。" });
  });
  it("no reading: subtitle only", () => {
    expect(wakeLine({ ...who, reading: null }, OWNED)).toEqual({ fr: "Je t'écoute, Aki.", jp: null });
    expect(wakeLine({ name: "Aki", sayName: true }, OWNED)).toEqual({ fr: "Je t'écoute, Aki.", jp: null });
  });
  it("skill not owned: nothing", () => {
    expect(wakeLine(who, new Set())).toBeNull();
    expect(wakeLine(who, new Set(["naissance-aube"]))).toBeNull();
  });
  it("sayName false or no name: nothing", () => {
    expect(wakeLine({ ...who, sayName: false }, OWNED)).toBeNull();
    expect(wakeLine({ ...who, name: null }, OWNED)).toBeNull();
    expect(wakeLine({ ...who, name: "" }, OWNED)).toBeNull();
  });
  it("five minutes between two greetings", () => expect(NAME_CALL_GAP_MS).toBe(300_000));
});
