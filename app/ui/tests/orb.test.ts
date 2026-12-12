import { describe, expect, it } from "vitest";
import { placeOf, spotOf } from "../orb.js";

describe("place of the orb", () => {
  it("is the bottom right corner by default", () => {
    expect(spotOf(null, 1440, 900)).toEqual({ left: 1292, top: 752 });
  });
  it.each([[1440, 900], [800, 600], [3840, 2160], [130, 100]])("stays fully visible in %i × %i, wherever it was put", (w, h) => {
    for (const p of [null, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.5, y: 0.2 }]) {
      const s = spotOf(p, w, h);
      expect(s.left).toBeGreaterThanOrEqual(16);
      expect(s.top).toBeGreaterThanOrEqual(16);
      if (w > 152) expect(s.left + 120).toBeLessThanOrEqual(w - 16);
      if (h > 152) expect(s.top + 120).toBeLessThanOrEqual(h - 16);
    }
  });
  it("comes back where it was, and a drop outside the window is brought to its edge", () => {
    const s = spotOf(placeOf({ left: 300, top: 200 }, 1440, 900), 1440, 900);
    expect(Math.round(s.left)).toBe(300);
    expect(Math.round(s.top)).toBe(200);
    expect(placeOf({ left: -500, top: 9000 }, 1440, 900)).toEqual({ x: 0, y: 1 });
  });
});
