import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isModeWord, modeOf } from "../modeWords.js";

const PHRASES = JSON.parse(readFileSync(new URL("../../../voice/tests/mode_phrases.json", import.meta.url), "utf8")) as { text: string; mode: string | null }[];

describe("mode words", () => {
  it.each(PHRASES)("modeOf(%s) matches the Python reading", (c) => {
    expect(modeOf(c.text)).toBe(c.mode);
  });
  it.each(["mute", "unmute", "learn", "direct"])("accepts known mode %s", (mode) => {
    expect(isModeWord(mode)).toBe(true);
  });
  it.each([undefined, null, 42, {}, ["learn"], "rm -rf", "LEARN", ""])("rejects unknown mode %j", (mode) => {
    expect(isModeWord(mode)).toBe(false);
  });
});
