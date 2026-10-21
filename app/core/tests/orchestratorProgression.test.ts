import { describe, expect, it, vi } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import { SUMMARY_SCHEMA } from "../../brain/task.js";
import type { ProgressionPort } from "../orchestrator.js";
import type { AideCode } from "../outputMode.js";
import { EMPTY_PROGRESSION, type ProgressionData } from "../progressionStore.js";
import { INITIAL, reduce } from "../state.js";
import { emptyMemory, finishTask, growthPort, say, selfPort, setup, tick, SUMMARY, type T } from "./orchestratorHarness.js";

const RECURSION = { nom: "récursion", difficulte: 3 as const };
const LEARNED = { ...SUMMARY, notions: [RECURSION] };

/** A progression port over an in-memory store (`.data`). */
function progressionPort(seed: ProgressionData = EMPTY_PROGRESSION, over: Partial<ProgressionPort> = {}): ProgressionPort & { data: ProgressionData; saves: number } {
  const p: ProgressionPort & { data: ProgressionData; saves: number } = { data: seed, saves: 0, warning: null,
    load: () => p.data, save: (d: ProgressionData) => { p.data = d; p.saves++; }, ...over };
  return p;
}

const aideSelf = (aide: AideCode) => {
  const s = { aide };
  return { s, port: selfPort({ aideCode: () => s.aide, setAideCode: vi.fn((v: AideCode) => { s.aide = v; }) }) };
};

const restAfter = async (t: T) => { t.orch.speechDone(t.plays.at(-1)!.id); await tick(); };

describe("learning mode and the progression", () => {
  it("learning mode reaches the brain; an improvement of the Sage stays direct", async () => {
    const t = setup({ self: aideSelf("apprendre").port, progression: progressionPort() });
    await say(t, "explique ce code");
    expect(t.task.extra?.aide).toBe("apprendre");
    await finishTask(t);
    await restAfter(t);
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    expect(t.task.workdir).toBe("/copies/k1");
    expect(t.task.extra?.aide).toBe("direct");
  });

  it("direct mode tells the brain so", async () => {
    const t = setup({ self: aideSelf("direct").port });
    await say(t, "explique ce code");
    expect(t.task.extra?.aide).toBe("direct");
  });

  it("notions are recorded only in learning mode and only for the user's tasks", async () => {
    const direct = progressionPort();
    const d = setup({ self: aideSelf("direct").port, progression: direct });
    await say(d, "explique ce code");
    await finishTask(d, "analyse", LEARNED); // a direct task's tags are dropped
    expect([direct.saves, direct.data.notions]).toEqual([0, {}]);

    const learning = progressionPort();
    const l = setup({ self: aideSelf("apprendre").port, progression: learning, now: () => Date.UTC(2026, 9, 21) });
    await say(l, "explique ce code");
    await finishTask(l, "analyse", LEARNED);
    expect(learning.data.notions).toEqual({ "récursion": { vues: 1, dernier: "2026-10-21T00:00:00.000Z", difficulte: 3, somme: 3 } });
    await restAfter(l);
    l.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    l.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, notions: [{ nom: "tri", difficulte: 1 }] }, estimatedCostUsd: 0 });
    await tick();
    expect(Object.keys(learning.data.notions)).toEqual(["récursion"]); // an improvement of the Sage is not the user's learning
  });

  it("a task started in direct mode records nothing even if learning mode is turned on meanwhile", async () => {
    const { port } = aideSelf("direct");
    const store = progressionPort();
    const t = setup({ self: port, progression: store });
    await say(t, "explique ce code");
    t.task.emit({ type: "mode", mode: "analyse" });
    t.hear({ wake: true, command: "mode apprendre", mode: "learn" });
    await tick();
    await finishTask(t, "analyse", LEARNED, false);
    expect(store.data.notions).toEqual({});
  });

  it("a failed progression save is announced once and never blocks the Sage", async () => {
    const store = progressionPort(EMPTY_PROGRESSION, { save: () => { throw new Error("EACCES"); } });
    const t = setup({ self: aideSelf("apprendre").port, progression: store });
    for (let i = 0; i < 2; i++) {
      await say(t, "explique ce code");
      await finishTask(t, "analyse", LEARNED);
      while (t.views.at(-1)!.phase !== "veille") await restAfter(t);
    }
    expect(t.spoken.filter((s) => s === "告。進捗を保存できませんでした。")).toHaveLength(1);
  });

  it("notions never reach the screen nor the next prompt", async () => {
    const t = setup({ self: aideSelf("apprendre").port, progression: progressionPort(), growth: growthPort(), memory: emptyMemory() });
    await say(t, "explique ce code");
    await finishTask(t, "analyse", { ...LEARNED, notions: [{ nom: "récursion", difficulte: 2 }, { nom: "pile d'appels", difficulte: 1 }] });
    while (t.views.at(-1)!.phase !== "veille") await restAfter(t);
    await say(t, "et ensuite");
    const seen = JSON.stringify([t.views, t.notes, t.spoken, t.task.memory, t.task.preferences, t.task.command]);
    expect(seen).not.toMatch(/récursion|pile d'appels|notions/);
  });

  it("the reducer keeps a done event's notions out of the state and the view", () => {
    const s = { ...INITIAL, phase: "travail" as const, command: "x" };
    const done: BrainEvent = { type: "done", mode: "analyse", summary: LEARNED, estimatedCostUsd: 0 };
    const r = reduce(s, { type: "brain", event: done });
    expect(r.state.outcome).toMatchObject({ type: "done", summary: { fr: SUMMARY.fr } });
    expect(JSON.stringify(r.state)).not.toContain("récursion");
  });

  it("forget all memory also empties the progression", () => {
    const store = progressionPort({ version: 1, notions: { "récursion": { vues: 2, dernier: "2026-10-01T00:00:00.000Z", difficulte: 2 } } });
    const t = setup({ growth: growthPort(), memory: emptyMemory(), progression: store });
    expect(t.orch.forgetAllMemory()).toBeNull();
    expect(store.data).toEqual(EMPTY_PROGRESSION);
  });

  it("forget all over a locked progression says so and erases nothing from it", () => {
    const store = progressionPort(EMPTY_PROGRESSION, { save: () => false });
    const t = setup({ growth: growthPort(), memory: emptyMemory(), progression: store });
    const warning = t.orch.forgetAllMemory();
    expect(warning).toMatch(/verrouill/);
    expect(warning).toContain("progression.json");
    expect(warning).not.toContain("memoire.json");
  });

  it("an unreadable progression file is announced at start like the memory's", async () => {
    const t = setup({ progression: progressionPort(EMPTY_PROGRESSION, { warning: "Progression des notions mise de côté." }) });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.spoken).toEqual(["告。進捗データを初期化しました。"]);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Progression des notions mise de côté.");
    // muted: the same warning goes through the output channel, written instead of spoken
    const m = setup({ self: selfPort({ muet: () => true }),
      progression: progressionPort(EMPTY_PROGRESSION, { warning: "Progression des notions mise de côté." }) });
    m.orch.flushAnnouncements();
    await tick();
    expect(m.spoken).toEqual([]);
    expect(m.notes.flat().some((n) => n.fr.includes("Progression des notions mise de côté."))).toBe(true);
  });

  it("the notion schema is loose so a structured-output retry never fails the task; cleanNotions checks afterwards", () => {
    const json = JSON.stringify((SUMMARY_SCHEMA.properties as Record<string, unknown>).notions);
    for (const strict of ["maxItems", "enum", "additionalProperties", "required", "maxLength"]) expect(json).not.toContain(strict);
    expect(SUMMARY_SCHEMA.required).not.toContain("notions");
  });
});
