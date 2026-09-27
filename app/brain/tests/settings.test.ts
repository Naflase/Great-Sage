import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULTS, ROOT, loadBrainSettings, resolveRoot } from "../settings.js";

const tmp = () => mkdtempSync(join(tmpdir(), "brain-"));

describe("loadBrainSettings", () => {
  it("uses safe defaults when the file is missing", () => {
    const s = loadBrainSettings(join(tmp(), "absent.json"));
    expect(s).toEqual(DEFAULTS);
    expect(s.confirmation).toBe("toujours");
    expect(s.projectDir).toBe(ROOT);
    expect(s.confirmTimeoutMs).toBe(30_000);
    expect(s.longTaskMs).toBe(600_000);
    expect(s.model).toBeUndefined();
  });

  it("reads overrides and resolves projectDir from the repo root", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: {}, brain: {
      projectDir: "prototypes", confirmation: "risque", model: "claude-opus-5", maxTurns: 12 } }));
    const s = loadBrainSettings(p);
    expect(s.projectDir).toBe(resolve(ROOT, "prototypes"));
    expect(s.confirmation).toBe("risque");
    expect(s.model).toBe("claude-opus-5");
    expect(s.maxTurns).toBe(12);
  });

  it("ignores invalid values instead of weakening safety", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { confirmation: "jamais", maxTurns: -3, confirmTimeoutMs: "vite" } }));
    const s = loadBrainSettings(p);
    expect(s.confirmation).toBe("toujours");
    expect(s.maxTurns).toBe(DEFAULTS.maxTurns);
    expect(s.confirmTimeoutMs).toBe(DEFAULTS.confirmTimeoutMs);
  });
});

describe("resolveRoot", () => {
  const none = () => null;
  it("uses SAGE_ROOT first", () => {
    expect(resolveRoot("/x/app/dist/brain", { SAGE_ROOT: "/p/sage" }, none)).toBe("/p/sage");
  });
  it("a packaged app reads the project folder written next to its package.json", () => {
    const files: Record<string, string> = { "/A/Grand Sage.app/Contents/Resources/app/sage-root.json": '{"root":"/Users/me/sage"}' };
    expect(resolveRoot("/A/Grand Sage.app/Contents/Resources/app/dist/brain", {}, (f) => files[f] ?? null)).toBe("/Users/me/sage");
  });
  it("falls back to the repository layout", () => {
    expect(resolveRoot("/r/app/dist/brain", {}, none)).toBe("/r");
    expect(resolveRoot("/r/app/brain", {}, none)).toBe("/r");
  });
  it("ignores an unreadable or malformed root file", () => {
    expect(resolveRoot("/r/app/dist/brain", {}, () => "{oops")).toBe("/r");
    expect(resolveRoot("/r/app/dist/brain", {}, () => '{"root": 3}')).toBe("/r");
  });

  it("reads the automatic mode chosen in the menu", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { confirmation: "auto" } }));
    expect(loadBrainSettings(p).confirmation).toBe("auto");
  });
});
