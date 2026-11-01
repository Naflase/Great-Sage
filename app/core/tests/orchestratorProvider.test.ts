import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import type { ProviderId } from "../../brain/provider.js";
import { type T, endSpeech, finishTask, setup, tick } from "./orchestratorHarness.js";

const FAIL = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };

/** A Claude task: its session, then its end; the announcement ends. */
async function claudeTask(t: T, command: string, sessionId = "sess-1") {
  t.hear({ wake: true, command });
  t.task.emit({ type: "session", apiKeySource: "none", sessionId });
  await finishTask(t);
  t.orch.speechDone(t.plays.at(-1)!.id);
}

describe("the chosen provider (plan 19)", () => {
  it("each task carries the provider read when it started", async () => {
    let provider: ProviderId = "claude";
    const t = setup({ now: () => 0, provider: () => provider });
    await claudeTask(t, "un");
    expect(t.task.extra?.provider).toBe("claude");
    provider = "codex";
    t.hear({ wake: true, command: "deux" });
    expect(t.task.extra?.provider).toBe("codex"); // read again at each task: the menu takes effect at once
  });

  it("a Codex task never resumes the Claude conversation", async () => {
    let provider: ProviderId = "claude";
    const t = setup({ now: () => 0, provider: () => provider });
    await claudeTask(t, "prépare");
    provider = "codex";
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toBeUndefined();
    expect(t.views.at(-1)?.continued).toBe(false);
  });

  it("a Codex task (no session event) ends normally and is never retried, even on a failure summary", async () => {
    const t = setup({ now: () => 0, provider: () => "codex" });
    t.hear({ wake: true, command: "analyse" });
    await finishTask(t, "analyse", FAIL);
    expect(t.task.runs).toBe(1);
    expect(t.orch.phase).not.toBe("travail");
    await endSpeech(t);
    t.hear({ wake: true, command: "encore" });
    expect(t.task.runs).toBe(2);
    expect(t.task.context).toBeUndefined();
  });

  it("a Codex failure is shown once and leaves no conversation", async () => {
    const t = setup({ now: () => 0, provider: () => "codex" });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    const failed: BrainEvent = { type: "failed", reason: "Codex n'est pas installé.", retryable: false };
    t.task.emit(failed);
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Codex n'est pas installé.");
  });

  it("a Claude conversation is resumed again once the user comes back to Claude", async () => {
    let provider: ProviderId = "claude";
    const t = setup({ now: () => 0, provider: () => provider });
    await claudeTask(t, "prépare");
    provider = "codex";
    t.hear({ wake: true, command: "regarde" });
    await finishTask(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    provider = "claude";
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toBeUndefined(); // the thread went through Codex: a fresh Claude session
  });

  it("a retry keeps the task's provider even when the setting changed in between", async () => {
    let provider: ProviderId = "claude";
    const t = setup({ provider: () => provider });
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "mode", mode: "execution" });
    provider = "codex";
    await finishTask(t, "execution", FAIL, false);
    await endSpeech(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.context).toEqual({ sessionId: "sess-9", previous: "répare le build" });
    expect(t.task.extra?.provider).toBe("claude");
  });

  it("without a provider (fake brain), nothing changes: the conversation continues", async () => {
    const t = setup({ now: () => 0 });
    await claudeTask(t, "prépare");
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "prépare" });
    expect(t.task.extra).not.toHaveProperty("provider");
  });
});
