import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BLOCK, CARD, cardBounds, coachBounds, DEFAULT_POSITION, NUDGE, nudge, REPORT, reportBounds, shouldShow, shouldShowCard, shouldShowReport } from "../coach/placement.js";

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

describe("the pre-game card", () => {
  it("cardBounds, centred near the top of the primary display", () => {
    expect(cardBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ x: 615, y: 38, width: 691, height: 140 });
    expect(cardBounds({ x: 0, y: 0, width: 1728, height: 1117 })).toEqual({ x: 553, y: 39, width: 622, height: 145 });
    expect(cardBounds({ x: -1920, y: 100, width: 1920, height: 1080 })).toEqual({ x: -1305, y: 138, width: 691, height: 140 });
  });
  it("sits above a centred 1280 x 720 client", () => {
    const b = cardBounds({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(b.y + b.height).toBeLessThanOrEqual((1080 - 720) / 2);
    const c = cardBounds({ x: 0, y: 0, width: 1728, height: 1117 });
    expect(c.y + c.height).toBeLessThanOrEqual((1117 - 720) / 2);
  });
  it("CARD holds its values", () => { expect(CARD).toEqual({ width: 0.36, height: 0.13, top: 0.035 }); });
  it("plan 21's values are unchanged", () => {
    expect(BLOCK).toEqual({ width: 0.30, height: 0.065 });
    expect(DEFAULT_POSITION).toEqual({ droite: 0.004, haut: 0.03 });
    const html = readFileSync(join(import.meta.dirname, "../../ui/coach.html"), "utf8");
    expect(html).toContain("--fps-gap: 28vw");
    expect(html).toContain("width: 15.6vw; height: 31vh");
  });
  it("shouldShowCard: only staged, not hidden, game in front", () => {
    expect(shouldShowCard({ staged: true, hidden: false, front: "jeu" })).toBe(true);
    expect(shouldShowCard({ staged: false, hidden: false, front: "jeu" })).toBe(false);
    expect(shouldShowCard({ staged: true, hidden: true, front: "jeu" })).toBe(false);
    expect(shouldShowCard({ staged: true, hidden: false, front: "code" })).toBe(false);
  });
});

describe("the post-game report", () => {
  it("reportBounds, centred near the top of the primary display, half its width", () => {
    expect(reportBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ x: 480, y: 38, width: 960, height: 140 });
    expect(reportBounds({ x: 0, y: 0, width: 1728, height: 1117 })).toEqual({ x: 432, y: 39, width: 864, height: 145 });
    expect(reportBounds({ x: -1920, y: 100, width: 1920, height: 1080 })).toEqual({ x: -1440, y: 138, width: 960, height: 140 });
  });
  it("sits above a centred 1280 x 720 client", () => {
    const b = reportBounds({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(b.y + b.height).toBe(178);
    expect(b.y + b.height).toBeLessThanOrEqual((1080 - 720) / 2);
    const c = reportBounds({ x: 0, y: 0, width: 1728, height: 1117 });
    expect(c.y + c.height).toBe(184);
    expect(c.y + c.height).toBeLessThan((1117 - 720) / 2);
  });
  it("REPORT holds its values and the card's results stay pinned", () => {
    expect(REPORT).toEqual({ width: 0.5, height: 0.13, top: 0.035 });
    expect(CARD).toEqual({ width: 0.36, height: 0.13, top: 0.035 });
    expect(cardBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ x: 615, y: 38, width: 691, height: 140 });
  });
  it("shouldShowReport: only open, not hidden, game in front", () => {
    expect(shouldShowReport({ open: true, hidden: false, front: "jeu" })).toBe(true);
    expect(shouldShowReport({ open: false, hidden: false, front: "jeu" })).toBe(false);
    expect(shouldShowReport({ open: true, hidden: true, front: "jeu" })).toBe(false);
    expect(shouldShowReport({ open: true, hidden: false, front: "code" })).toBe(false);
  });
});
