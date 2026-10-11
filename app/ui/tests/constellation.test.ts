import { describe, expect, it } from "vitest";
import type { Rank } from "../../core/ranks.js";
import { SKY, type StarInput, layoutSky } from "../constellation.js";

/** n skills spread like a real progression: intrinsic first, then common, extraordinary, unique, resistances (and Raphael's ranks). */
function skills(counts: Partial<Record<Rank, number>>): StarInput[] {
  return Object.entries(counts).flatMap(([rang, n]) => Array.from({ length: n ?? 0 }, (_, i) => ({ id: `${rang}-${i}`, rang: rang as Rank })));
}
const SETS: Record<string, StarInput[]> = {
  12: skills({ intrinseque: 6, courante: 4, unique: 1, resistance: 1 }),
  26: skills({ intrinseque: 13, courante: 6, extraordinaire: 3, unique: 3, resistance: 1 }),
  40: skills({ intrinseque: 16, courante: 10, extraordinaire: 6, unique: 4, resistance: 4 }),
  111: skills({ intrinseque: 16, courante: 30, extraordinaire: 25, unique: 18, ultime: 8, origine: 2, resistance: 12 }),
  "60 courantes": skills({ courante: 60 }),
  "1 skill": skills({ intrinseque: 1 }),
  evolved: skills({ intrinseque: 11, courante: 14, extraordinaire: 9, unique: 6, ultime: 1, resistance: 5 }),
};

describe("constellation layout", () => {
  for (const [name, input] of Object.entries(SETS)) {
    it(`${name}: one star per skill, none overlapping, none on the gauge nor cut by the edge`, () => {
      const l = layoutSky(input);
      expect(l.stars.map((s) => s.id).sort()).toEqual(input.map((s) => s.id).sort());
      expect(l.r).toBeGreaterThanOrEqual(8);
      for (const s of l.stars) {
        const d = Math.hypot(s.x - SKY.c, s.y - SKY.c);
        expect(d - l.r, s.id).toBeGreaterThanOrEqual(SKY.inner);
        expect(d + l.r, s.id).toBeLessThanOrEqual(SKY.edge);
      }
      for (let i = 0; i < l.stars.length; i++) {
        for (let j = i + 1; j < l.stars.length; j++) {
          const [a, b] = [l.stars[i], l.stars[j]];
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} / ${b.id}`).toBeGreaterThanOrEqual(2 * l.r + 2);
        }
      }
    });
  }

  it("gives each rank its own orbit while it fits, inside → outside", () => {
    const l = layoutSky(SETS[26]);
    expect(l.mode).toBe("orbits");
    expect(l.r).toBeGreaterThanOrEqual(12);
    const radius = (rang: Rank) => Math.max(...l.orbits.filter((o) => o.rang === rang).map((o) => o.r));
    expect(radius("intrinseque")).toBeLessThan(radius("courante"));
    expect(radius("courante")).toBeLessThan(radius("resistance"));
    expect(radius("extraordinaire")).toBeLessThan(radius("unique"));
    expect(layoutSky(SETS.evolved).mode).toBe("orbits");
  });

  it("links neighbour stars of a rank along their orbit, never two ranks", () => {
    const l = layoutSky(SETS[12]);
    expect(l.links.length).toBeGreaterThan(0);
    for (const k of l.links) expect(k.from.rang).toBe(k.to.rang);
  });

  it("an empty sky has no star", () => {
    expect(layoutSky([]).stars).toEqual([]);
  });
});
