import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULTS, ROOT, loadBrainSettings } from "../settings.js";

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
