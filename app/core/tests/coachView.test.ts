import { describe, expect, it } from "vitest";
import { chipOf, lineOf } from "../coach/view.js";

describe("lineOf", () => {
  it("accepts a valid payload", () => {
    expect(lineOf({ text: "Dragon dans 30 s", ms: 4000 })).toEqual({ text: "Dragon dans 30 s", ms: 4000 });
  });
  it("cuts a 200-character text to 64", () => {
    expect(lineOf({ text: "a".repeat(200), ms: 4000 })!.text).toHaveLength(64);
  });
  it("refuses a bad duration, a non-string text, null and an array", () => {
    expect(lineOf({ text: "x", ms: 0 })).toBeNull();
    expect(lineOf({ text: "x", ms: 1e9 })).toBeNull();
    expect(lineOf({ text: "x", ms: "4000" })).toBeNull();
    expect(lineOf({ text: 42, ms: 4000 })).toBeNull();
    expect(lineOf({ text: "  ", ms: 4000 })).toBeNull();
    expect(lineOf(null)).toBeNull();
    expect(lineOf([{ text: "x", ms: 4000 }])).toBeNull();
  });
  it("strips U+202E", () => {
    expect(lineOf({ text: "ab‮cd", ms: 4000 })!.text).toBe("abcd");
  });
});

describe("chipOf", () => {
  it("accepts a valid payload", () => {
    expect(chipOf({ text: "62 %", trend: "up" })).toEqual({ text: "62 %", trend: "up" });
  });
  it("cuts the text to 8 characters", () => {
    expect(chipOf({ text: "a".repeat(200), trend: "flat" })!.text).toHaveLength(8);
  });
  it("refuses an unknown trend, empty text, null and an array", () => {
    expect(chipOf({ text: "62 %", trend: "sideways" })).toBeNull();
    expect(chipOf({ text: "", trend: "up" })).toBeNull();
    expect(chipOf(null)).toBeNull();
    expect(chipOf([])).toBeNull();
  });
  it("strips U+202E", () => {
    expect(chipOf({ text: "6‮2", trend: "down" })!.text).toBe("62");
  });
});
