import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import type { ProviderId } from "../../brain/provider.js";
import type { BrainPort } from "../orchestrator.js";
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

  it("back on Claude after a Codex task, a fresh Claude session starts", async () => {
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

  it("an improvement of the Sage's own code always runs with Claude, never Codex (read-only)", async () => {
    const t = setup({ now: () => 0, provider: () => "codex" });
    t.orch.dispatch({ type: "run", command: "Amélioration : corriger les tests", prompt: "corrige les tests", workdir: "/copies/k1" });
    expect(t.task.workdir).toBe("/copies/k1");
    expect(t.task.extra?.provider).toBe("claude");
    const said = t.spoken.length;
    await tick();
    expect(t.spoken.slice(said).join(" ")).not.toMatch(/Codex|Claude/); // nothing new is said about it
  });

  it("a runner that ends before returning (synchronous) leaves no stale task, and the next task starts", async () => {
    const t = setup({ now: () => 0, provider: () => "local" });
    const harness = (t.orch as unknown as { brain: BrainPort }).brain;
    let syncRuns = 0;
    (t.orch as unknown as { brain: BrainPort }).brain = {
      provider: () => "local",
      run: (_c, _conf, onEvent) => {
        syncRuns++;
        onEvent({ type: "mode", mode: "analyse" });
        onEvent({ type: "failed", reason: "L'IA locale arrive bientôt.", retryable: false });
        return { stop: () => {} };
      },
    };
    t.hear({ wake: true, command: "analyse" });
    await tick();
    expect(syncRuns).toBe(1);
    expect((t.orch as unknown as { task: unknown }).task).toBeNull();
    await endSpeech(t);
    (t.orch as unknown as { brain: BrainPort }).brain = harness;
    t.hear({ wake: true, command: "encore" });
    expect(t.task.runs).toBe(1); // the harness brain got the new task
    expect(t.task.command).toBe("encore");
  });
});
