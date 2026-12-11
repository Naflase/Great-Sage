import { describe, expect, it } from "vitest";
import { autoMuted, channelFor, HELD_MAX, isAideCode, keepNewest, outputOf } from "../outputMode.js";

describe("output mode", () => {
  it("video wins over mute, mute over normal", () => {
    for (const manual of [false, true]) {
      expect(outputOf({ manual, category: "video" })).toBe("silence");
      expect(outputOf({ manual, category: "jeu" })).toBe("ecrit");
      expect(outputOf({ manual, category: "code" })).toBe(manual ? "ecrit" : "voix");
      expect(outputOf({ manual, category: "autre" })).toBe(manual ? "ecrit" : "voix");
    }
  });

  it("only a solicited line goes out during video, in writing", () => {
    expect(channelFor("silence", true)).toBe("ecrit");
    expect(channelFor("silence", false)).toBe("attente");
    for (const solicited of [false, true]) {
      expect(channelFor("ecrit", solicited)).toBe("ecrit");
      expect(channelFor("voix", solicited)).toBe("voix");
    }
  });

  it("auto mute is the game only", () => {
    for (const manual of [false, true]) {
      for (const category of ["video", "jeu", "code", "autre"] as const) {
        expect(autoMuted({ manual, category })).toBe(category === "jeu");
      }
    }
  });

  it("keepNewest drops the oldest", () => {
    const queue = Object.freeze([1, 2, 3, 4, 5]);
    expect(HELD_MAX).toBe(3);
    expect(keepNewest(queue)).toEqual([3, 4, 5]);
    expect(keepNewest([1])).toEqual([1]);
    expect(keepNewest(queue, 2)).toEqual([4, 5]);
    expect(keepNewest(queue, 0)).toEqual([]);
    expect(keepNewest(queue, Number.NaN)).toEqual([3, 4, 5]);
    expect(keepNewest(queue, 2.5)).toEqual([3, 4, 5]);
    expect(keepNewest([])).toEqual([]);
    expect(queue).toEqual([1, 2, 3, 4, 5]);
    expect(keepNewest(queue, 10)).not.toBe(queue);
  });

  it("accepts only exact aide code values", () => {
    expect(isAideCode("direct")).toBe(true);
    expect(isAideCode("apprendre")).toBe(true);
    for (const value of [undefined, null, 0, {}, [], "", "Direct", " apprendre", "code"]) {
      expect(isAideCode(value)).toBe(false);
    }
  });
});
