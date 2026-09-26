import { describe, expect, it } from "vitest";
import { RADII, TILT, fadeOf, itemPosition, layout, mulberry32 } from "../scene/geometry.js";
import { PALETTES } from "../scene/themes.js";

describe("scene geometry", () => {
  it("centres the scene at 40 % of the width, scaled on the height", () => {
    const L = layout(2000, 1000);
    expect(L).toEqual({ w: 2000, h: 1000, cx: 800, cy: 500, s: 1 });
    expect(layout(1000, 1000).s).toBeCloseTo(0.62);
  });

  it("places items on the orbit of their ring, tilted for the Great Sage", () => {
    const L = layout(2000, 1000);
    expect(itemPosition({ ring: 1, angle: 0 }, L, "raphael")).toEqual({ x: 800 + RADII.raphael[0], y: 500 });
    const p = itemPosition({ ring: 3, angle: Math.PI / 2 }, L, "sage");
    expect(p.x).toBeCloseTo(800);
    expect(p.y).toBeCloseTo(500 + RADII.sage[2] * TILT.sage[2]);
    expect(RADII.sage[3]).toBeGreaterThan(RADII.sage[2]);
    expect(RADII.raphael[3]).toBeGreaterThan(RADII.raphael[2]);
  });

  it("fades only the oldest items of a crowded scene", () => {
    expect(fadeOf(0, 10)).toBe(1);
    expect(fadeOf(59, 60)).toBe(1);
    expect(fadeOf(0, 60)).toBeLessThan(0.3);
    expect(fadeOf(0, 60)).toBeGreaterThanOrEqual(0.15);
  });

  it("draws the same random layout every time", () => {
    const a = mulberry32(7), b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("keeps the approved colours", () => {
    expect(PALETTES.sage.rings).toEqual(["#6ff5e8", "#6aa8ff"]);
    expect(PALETTES.sage.frame).toBe("#6dffa0");
    expect(PALETTES.sage.edit).toBe("#ffb45f");
    expect(PALETTES.raphael.frame).toBe("#ffc94a");
    expect(PALETTES.raphael.edit).toBe("#ff8a3d");
    expect(PALETTES.raphael.denied).toBe("#ff5a6e");
  });
});
