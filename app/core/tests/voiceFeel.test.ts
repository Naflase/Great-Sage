import { describe, expect, it } from "vitest";
import { INTONATION_CHOICES, SPEED_CHOICES, feelLabel, nextFeel, validIntonation, validSpeed } from "../voiceFeel.js";

describe("voice feel", () => {
  it("cycles through the presets and wraps", () => {
    expect([0.85, 0.95, 1.1].map((v) => nextFeel(SPEED_CHOICES, v))).toEqual([0.95, 1.1, 0.85]);
    expect([0.6, 0.8, 1.0].map((v) => nextFeel(INTONATION_CHOICES, v))).toEqual([0.8, 1.0, 0.6]);
  });
  it("labels a preset by name and a custom value by its number", () => {
    expect(feelLabel(SPEED_CHOICES, 0.85)).toBe("Lente");
    expect(feelLabel(INTONATION_CHOICES, 1.0)).toBe("Expressive");
    expect(feelLabel(SPEED_CHOICES, 1.2)).toBe("1.2");
  });
  it("validates the ranges, bounds included", () => {
    expect([0.5, 1.5, 1].map(validSpeed)).toEqual([true, true, true]);
    expect([0.49, 1.51, "1", NaN, null].map(validSpeed)).toEqual([false, false, false, false, false]);
    expect([0, 2].map(validIntonation)).toEqual([true, true]);
    expect([-0.1, 2.1, undefined].map(validIntonation)).toEqual([false, false, false]);
  });
});
