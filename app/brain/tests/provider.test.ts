import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../events.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunTask, chosenProvider, isProvider, loadBrainSettingsSafely, pickRunner } from "../provider.js";
import { DEFAULTS, loadBrainSettings } from "../settings.js";
import type { RunTaskOptions } from "../task.js";
import { setLanguage, t } from "../../core/i18n.js";

const handle = { done: Promise.resolve({ type: "stopped" as const }), stop: () => {} };
const claude: RunTask = () => handle;
const codex: RunTask = () => handle;

function options(events: BrainEvent[]): RunTaskOptions {
  return { command: "analyse ce projet", settings: { ...DEFAULTS, projectDir: "/p" }, confirmer: async () => true,
    onEvent: (e) => events.push(e) };
}

describe("pickRunner", () => {
  it("claude gives the Claude runner", () => {
    expect(pickRunner("claude", { claude, codex })).toBe(claude);
  });

  it("codex gives the Codex runner", () => {
    expect(pickRunner("codex", { claude, codex })).toBe(codex);
  });

  it("an unknown provider falls back on Claude", () => {
    expect(pickRunner("ollama" as never, { claude, codex })).toBe(claude);
  });

  it("local announces its mode, then fails once, not retryable, with the « soon » phrase", async () => {
    const events: BrainEvent[] = [];
    const run = pickRunner("local", { claude, codex });
    expect(run).not.toBe(claude);
    expect(run).not.toBe(codex);
    const h = run(options(events));
    expect(events).toEqual([]); // asynchronous, like a real runner: nothing before run() returns
    const outcome = await h.done;
    const failed = { type: "failed", reason: t("brain.provider.localSoon"), retryable: false };
    expect(outcome).toEqual(failed);
    expect(events).toEqual([{ type: "mode", mode: "analyse" }, failed]);
    expect(events.filter((e) => e.type === "done" || e.type === "failed" || e.type === "stopped")).toHaveLength(1);
    h.stop(); // after the end: nothing more
    expect(events).toHaveLength(2);
  });

  it("the « soon » phrase says the local AI is coming and to pick Claude or Codex", () => {
    expect(t("brain.provider.localSoon")).toMatch(/locale/);
    expect(t("brain.provider.localSoon")).toMatch(/Claude/);
    expect(t("brain.provider.localSoon")).toMatch(/Codex/);
  });

  it("the provider phrases point to the menu, not to settings (fr and en)", () => {
    for (const key of ["brain.provider.localSoon", "brain.provider.codexMissing"] as const) {
      expect(t(key)).toContain("dans le menu");
      expect(t(key)).not.toContain("réglages");
      setLanguage("en");
      try {
        expect(t(key)).toContain("in the menu");
        expect(t(key)).not.toContain("settings");
      } finally { setLanguage("fr"); }
    }
  });

  it("isProvider still recognises the three providers", () => {
    expect(["claude", "codex", "local"].every(isProvider)).toBe(true);
  });
});

describe("reading the chosen provider", () => {
  const settingsFile = (content: string | null) => {
    const f = join(mkdtempSync(join(tmpdir(), "sage-provider-")), "settings.json");
    if (content !== null) writeFileSync(f, content);
    return () => loadBrainSettings(f);
  };

  it("a file that cannot be read falls back on Claude and on the defaults, but for the local AI: off", () => {
    const folder = mkdtempSync(join(tmpdir(), "sage-provider-")); // exists, and reading it as a file throws
    for (const load of [settingsFile("{ pas du json"), settingsFile(""), settingsFile('{"brain":{"localSimple":true}'), () => loadBrainSettings(folder)]) {
      expect(chosenProvider(load)).toBe("claude");
      expect(loadBrainSettingsSafely(load)).toEqual({ ...DEFAULTS, localSimple: false });
    }
  });

  it("a missing file gives Claude and the defaults", () => {
    expect(chosenProvider(settingsFile(null))).toBe("claude");
    expect(loadBrainSettingsSafely(settingsFile(null))).toEqual(DEFAULTS);
  });

  it("brain.provider \"codex\" gives Codex", () => {
    const load = settingsFile(JSON.stringify({ brain: { provider: "codex" } }));
    expect(chosenProvider(load)).toBe("codex");
    expect(loadBrainSettingsSafely(load).provider).toBe("codex");
  });

  it("an unknown provider gives Claude", () => {
    expect(chosenProvider(settingsFile(JSON.stringify({ brain: { provider: "ollama" } })))).toBe("claude");
  });
});
