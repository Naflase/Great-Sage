import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULTS, ROOT, applyFactors, loadBrainSettings, resolveRoot } from "../settings.js";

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
    expect(s.provider).toBe("claude");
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

  it("reads a valid provider and falls back to Claude for invalid values", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { provider: "codex" } }));
    expect(loadBrainSettings(p).provider).toBe("codex");
    for (const provider of ["gpt", 3, null]) {
      writeFileSync(p, JSON.stringify({ brain: { provider } }));
      expect(loadBrainSettings(p).provider).toBe("claude");
    }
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

describe("localSimple", () => {
  it("is on when the file or the key is absent; any value but true turns it off", () => {
    expect(DEFAULTS.localSimple).toBe(true);
    const p = join(tmp(), "settings.json");
    expect(loadBrainSettings(p).localSimple).toBe(true);
    for (const [value, expected] of [[undefined, true], [true, true], [false, false], ["false", false], ["true", false], [0, false], [1, false], [null, false]] as const) {
      writeFileSync(p, JSON.stringify({ brain: { localSimple: value } }));
      expect(loadBrainSettings(p).localSimple, JSON.stringify(value)).toBe(expected);
    }
  });
});

describe("grants", () => {
  it("are all off by default", () => {
    expect(DEFAULTS.grants).toEqual({ webSearch: false, webFetch: false, subagents: false });
    expect(loadBrainSettings(join(tmp(), "absent.json")).grants).toEqual(DEFAULTS.grants);
  });

  it("reads each strict boolean", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { grants: { webSearch: true, webFetch: false, subagents: true } } }));
    expect(loadBrainSettings(p).grants).toEqual({ webSearch: true, webFetch: false, subagents: true });
  });

  it("settings: a non-boolean grant is false", () => {
    const p = join(tmp(), "settings.json");
    for (const grants of [{ webSearch: "true", webFetch: 1, subagents: {} }, "all", true, null, [true, true, true]]) {
      writeFileSync(p, JSON.stringify({ brain: { grants } }));
      expect(loadBrainSettings(p).grants, JSON.stringify(grants)).toEqual({ webSearch: false, webFetch: false, subagents: false });
    }
  });

  it("DEFAULTS are never shared with a loaded value", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: {} }));
    loadBrainSettings(p).grants.webSearch = true;
    expect(DEFAULTS.grants.webSearch).toBe(false);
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

describe("applyFactors (skill bonuses)", () => {
  it("lengthens the steps and the delay before « continuer ? », nothing else", () => {
    const s = { ...DEFAULTS, confirmation: "risque" as const, projectDir: "/p" };
    expect(applyFactors(s, { etapes: 1.25, continuer: 2 })).toEqual({ ...s, maxTurns: 50, longTaskMs: 1_200_000 });
    expect(applyFactors(s, undefined)).toEqual(s);
  });

  it("never shortens them nor takes absurd values", () => {
    expect(applyFactors(DEFAULTS, { etapes: 0.1, continuer: 50 })).toEqual(DEFAULTS);
    expect(applyFactors(DEFAULTS, { etapes: Number.NaN, continuer: -1 })).toEqual(DEFAULTS);
  });
});
