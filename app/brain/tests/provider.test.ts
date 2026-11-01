import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../events.js";
import { type RunTask, isProvider, pickRunner } from "../provider.js";
import { DEFAULTS } from "../settings.js";
import type { RunTaskOptions } from "../task.js";
import { t } from "../../core/i18n.js";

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

  it("isProvider still recognises the three providers", () => {
    expect(["claude", "codex", "local"].every(isProvider)).toBe(true);
  });
});
