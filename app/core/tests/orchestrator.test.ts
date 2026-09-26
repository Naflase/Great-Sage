import { describe, expect, it } from "vitest";
import type { Confirmer } from "../../brain/confirm.js";
import type { BrainEvent } from "../../brain/events.js";
import { type BrainPort, Orchestrator, type UiPort, type VoicePort } from "../orchestrator.js";
import type { Heard, View } from "../types.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

function setup(opts: { online?: boolean; canConfirm?: boolean; listenTimeoutMs?: number } = {}) {
  const spoken: string[] = [];
  const listening: boolean[] = [];
  const voice: VoicePort = {
    online: opts.online ?? true,
    micOnline: opts.online ?? true,
    speak: async (id, text) => { spoken.push(text); return voice.online ? { path: `/tmp/${id}.wav`, duration: 1.5 } : null; },
    setListening: (on) => { listening.push(on); },
  };
  const views: View[] = [];
  const plays: Array<{ id: string; path: string | null; ms: number }> = [];
  const ui: UiPort = { canConfirm: opts.canConfirm ?? true, render: (v) => views.push(v), play: (id, path, ms) => plays.push({ id, path, ms }) };
  const task = { command: "", confirmer: null as Confirmer | null, emit: (_e: BrainEvent) => {}, stopped: false };
  const brain: BrainPort = {
    run: (command, confirmer, onEvent) => {
      Object.assign(task, { command, confirmer, emit: onEvent });
      return { stop: () => { task.stopped = true; } };
    },
  };
  const phases: string[] = [];
  const opened: string[] = [];
  const orch = new Orchestrator(voice, ui, brain, { listenTimeoutMs: opts.listenTimeoutMs ?? 50, onPhase: (p) => phases.push(p),
    shortcuts: { YouTube: "https://www.youtube.com" }, open: (target) => { opened.push(target); } });
  const hear = (h: Partial<Heard>) => orch.dispatch({ type: "heard", heard: { text: "", wake: false, command: "", stop: false, confirm: null, ...h } });
  return { orch, voice, ui, task, spoken, listening, views, plays, phases, hear, opened };
}

describe("Orchestrator", () => {
  it("runs a full Analyse task and returns to veille after the announcement", async () => {
    const t = setup();
    t.hear({ wake: true, command: "analyse ce projet" });
    expect(t.task.command).toBe("analyse ce projet");
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Glob", detail: "Glob **/*" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.2 });
    await tick();
    expect(t.spoken).toEqual(["了。解析を開始します。", "解。二つです。"]);
    expect(t.plays.map((p) => p.path)).toEqual(["/tmp/s1.wav", "/tmp/s2.wav"]);
    expect(t.views.at(-1)?.phase).toBe("annonce");
    t.orch.speechDone("s2");
    expect(t.orch.phase).toBe("veille");
    expect(t.phases).toEqual(["reflexion", "travail", "annonce", "veille"]);
    expect(t.listening).toEqual([false, false, true]); // mic off while the Sage speaks, back on after the last phrase
  });

  it("a spoken yes answers the pending confirmation", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "git" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "git" });
    expect(t.views.at(-1)?.confirm?.id).toBe("c1");
    await tick(); // the question is synthesized and played
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    expect(await answer).toBe(true);
    expect(t.orch.phase).toBe("travail");
  });

  it("refuses at once when no confirmation is possible", async () => {
    const t = setup({ online: false, canConfirm: false });
    t.hear({ wake: true, command: "corrige" });
    expect(await t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "x", reason: "y" }, new AbortController().signal)).toBe(false);
  });

  it("voice offline falls back to timed subtitles", async () => {
    const t = setup({ online: false });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "failed", reason: "Erreur : réseau" });
    await tick();
    expect(t.plays.every((p) => p.path === null && p.ms >= 2500)).toBe(true);
    expect(t.views.at(-1)?.subtitle).toEqual({ jp: "告。失敗しました。", fr: "Erreur : réseau" });
    expect(t.views.at(-1)?.voiceOnline).toBe(false);
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("veille");
  });

  it("listening times out back to veille with a repeat request", async () => {
    const t = setup({ listenTimeoutMs: 20 });
    t.orch.dispatch({ type: "hotkey" });
    expect(t.orch.phase).toBe("ecoute");
    await tick(60);
    expect(t.orch.phase).toBe("veille");
    expect(t.spoken).toEqual(["問。もう一度お願いします。"]);
  });

  it("a command before the timeout cancels it", async () => {
    const t = setup({ listenTimeoutMs: 20 });
    t.orch.dispatch({ type: "hotkey" });
    t.hear({ text: "analyse ce projet" });
    await tick(60);
    expect(t.orch.phase).toBe("reflexion");
    expect(t.spoken).toEqual([]);
  });

  it("Escape stops the running task", () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige" });
    t.orch.dispatch({ type: "escape" });
    expect(t.task.stopped).toBe(true);
  });

  it("refresh renders the current view", () => {
    const t = setup();
    t.orch.refresh();
    expect(t.views.at(-1)?.phase).toBe("veille");
  });
});


describe("review fixes", () => {
  it("the mic comes back only after the newest phrase, never after an older one", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" }); // s1: acknowledgement
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" }); // s2: question
    await tick();
    t.listening.length = 0;
    t.orch.speechDone("s1"); // the acknowledgement ends while the question is still to be played
    expect(t.listening).toEqual([]);
    t.orch.speechDone("s2");
    expect(t.listening).toEqual([true]);
  });

  it("tells the screen when the microphone is unavailable", () => {
    const t = setup({ online: false });
    t.orch.refresh();
    expect(t.views.at(-1)?.micOnline).toBe(false);
  });
});

describe("bug: the previous request shows for a few seconds", () => {
  async function finishFirstTask(t: ReturnType<typeof setup>) {
    t.hear({ wake: true, command: "analyse ce projet" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
  }

  it("a new request after the announcement starts with a clean screen", async () => {
    const t = setup();
    await finishFirstTask(t);
    t.orch.speechDone("s2");
    t.hear({ wake: true, command: "corrige les tests" });
    const v = t.views.at(-1)!;
    expect(v.phase).toBe("reflexion");
    expect(v.command).toBe("corrige les tests");
    expect(v.subtitle).toBeNull();
    expect(v.tools).toEqual([]);
    expect(v.outcome).toBeNull();
  });

  it("a new request during the announcement starts with a clean screen", async () => {
    const t = setup();
    await finishFirstTask(t);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.views.at(-1)!.subtitle).toBeNull();
  });

  it("listening after an announcement does not show the old answer", async () => {
    const t = setup();
    await finishFirstTask(t);
    t.orch.dispatch({ type: "hotkey" });
    expect(t.views.at(-1)!.phase).toBe("ecoute");
    expect(t.views.at(-1)!.subtitle).toBeNull();
  });
});


describe("quick commands", () => {
  it("opens YouTube without starting Claude", async () => {
    const t = setup();
    t.hear({ wake: true, command: "lance-moi YouTube" });
    await tick();
    expect(t.opened).toEqual(["https://www.youtube.com"]);
    expect(t.task.command).toBe("");
    expect(t.spoken).toEqual(["了。YouTubeを開きます。"]);
  });
});
