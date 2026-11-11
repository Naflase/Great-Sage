import { expect, it } from "vitest";
import { coachBounds, DEFAULT_POSITION, NUDGE, nudge, shouldShow } from "../coach/placement.js";

it("coachBounds with the default position", () => {
  expect(coachBounds({ x: 0, y: 0, width: 1920, height: 1080 }, DEFAULT_POSITION)).toEqual({ x: 1336, y: 32, width: 576, height: 70 });
  expect(coachBounds({ x: 0, y: 0, width: 2560, height: 1440 }, DEFAULT_POSITION)).toEqual({ x: 1782, y: 43, width: 768, height: 94 });
  expect(coachBounds({ x: 0, y: 0, width: 1728, height: 1117 }, DEFAULT_POSITION)).toEqual({ x: 1203, y: 34, width: 518, height: 73 });
  expect(coachBounds({ x: -1920, y: 0, width: 1920, height: 1080 }, DEFAULT_POSITION).x).toBe(-584);
});

it("nudge moves by 0.004 and clamps at 0 and 0.5", () => {
  const p = { droite: 0.1, haut: 0.1 };
  expect(NUDGE).toBe(0.004);
  expect(nudge(p, "up")).toEqual({ droite: 0.1, haut: 0.096 });
  expect(nudge(p, "down")).toEqual({ droite: 0.1, haut: 0.104 });
  expect(nudge(p, "right")).toEqual({ droite: 0.096, haut: 0.1 });
  expect(nudge(p, "left")).toEqual({ droite: 0.104, haut: 0.1 });
  expect(nudge({ droite: 0, haut: 0 }, "up").haut).toBe(0);
  expect(nudge({ droite: 0, haut: 0 }, "right").droite).toBe(0);
  expect(nudge({ droite: 0.5, haut: 0.5 }, "down").haut).toBe(0.5);
  expect(nudge({ droite: 0.5, haut: 0.5 }, "left").droite).toBe(0.5);
});

it("shouldShow is true only for live, not hidden, front jeu", () => {
  expect(shouldShow({ live: true, hidden: false, front: "jeu" })).toBe(true);
  expect(shouldShow({ live: false, hidden: false, front: "jeu" })).toBe(false);
  expect(shouldShow({ live: true, hidden: true, front: "jeu" })).toBe(false);
  expect(shouldShow({ live: true, hidden: false, front: "code" })).toBe(false);
});
