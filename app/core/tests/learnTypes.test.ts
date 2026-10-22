import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANIM_MAX_MS, ANIM_STEPS_MAX, EXTRACT_MAX_LINES, EXTRACT_MIN_LINES, ROADMAP_FILES, STEP_MS } from "../learnTypes.js";

describe("learn mode limits", () => {
  it("limits hold the spec values", () => {
    expect(EXTRACT_MIN_LINES).toBe(10);
    expect(EXTRACT_MAX_LINES).toBe(25);
    expect(ANIM_STEPS_MAX * STEP_MS).toBeLessThan(ANIM_MAX_MS);
    expect(ROADMAP_FILES.length).toBe(0);
  });

  it("learnTypes imports nothing from node, electron or vscode", () => {
    const source = readFileSync(join(__dirname, "..", "learnTypes.ts"), "utf8");
    expect(source).not.toMatch(/from "node:/);
    expect(source).not.toMatch(/from "electron"/);
    expect(source).not.toMatch(/from "vscode"/);
  });
});
