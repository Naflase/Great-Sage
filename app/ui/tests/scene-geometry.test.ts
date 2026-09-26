import { describe, expect, it } from "vitest";
import { PANEL_SPACE, RADII, TILT, fadeOf, itemPosition, layout, mulberry32 } from "../scene/geometry.js";
import { PALETTES } from "../scene/themes.js";

describe("scene geometry", () => {
  it("centres the scene in the space left of the panel, scaled to fit it", () => {
    const L = layout(2000, 1000);
    expect(L).toEqual({ w: 2000, h: 1000, cx: (2000 - PANEL_SPACE) / 2, cy: 500, s: 1 });
    for (const [w, h] of [[1512, 944], [1728, 1080], [1280, 800], [2560, 1440]]) {
      const M = layout(w, h);
      for (const theme of ["sage", "raphael"] as const) {
        expect(M.cx + (RADII[theme][3] + 20) * M.s).toBeLessThanOrEqual(w - PANEL_SPACE); // web orbit clear of the panel
      }
      expect(M.cx + 470 * M.s).toBeLessThanOrEqual(w - PANEL_SPACE); // Raphael's outer calligraphy band
      expect(500 * M.s).toBeLessThanOrEqual(h / 2);
    }
  });

  it("places items on the orbit of their ring, tilted for the Great Sage", () => {
    const L = layout(2000, 1000);
    expect(itemPosition({ ring: 1, angle: 0 }, L, "raphael")).toEqual({ x: L.cx + RADII.raphael[0], y: 500 });
    const p = itemPosition({ ring: 3, angle: Math.PI / 2 }, L, "sage");
    expect(p.x).toBeCloseTo(L.cx);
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
