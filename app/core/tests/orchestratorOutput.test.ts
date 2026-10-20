import { afterEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "../../brain/confirm.js";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "../suggestions.js";
import type { Moment } from "../moments.js";
import type { Note } from "../notes.js";
import { askConfirm, endSpeech, finishTask, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";

const muted = () => selfPort({ muet: () => true, setMuet: () => {} });
const lastNotes = (t: T): Note[] => t.notes.at(-1) ?? [];
const allNoteTexts = (t: T): string[] => t.notes.flat().map((n) => n.fr);

afterEach(() => { vi.useRealTimers(); });

describe("output channel: voice, written notes, silence during a video", () => {
  it("muted: an answer becomes a written note, nothing is spoken and the mic stays open", async () => {
    const t = setup({ self: muted() });
    await say(t, "combien de fichiers");
    await finishTask(t);
    expect(t.spoken).toEqual([]);
    expect(t.listening).not.toContain(false);
    expect(lastNotes(t).map((n) => n.fr)).toContain("Il y en a deux.");
    expect(lastNotes(t).every((n) => !n.important)).toBe(true);
    expect(t.views.at(-1)!.subtitle).toBeNull();
    expect(t.views.at(-1)!.output).toBe("ecrit");
  });

  it("game in front mutes by itself and the end of the game speaks again", async () => {
    const t = setup();
    t.orch.setCategory("jeu");
    await say(t, "combien de fichiers");
    await finishTask(t);
    expect(t.spoken).toEqual([]);
    expect(allNoteTexts(t)).toContain("Il y en a deux.");
    await endSpeech(t);
    t.orch.setCategory("code");
    await say(t, "combien de fichiers");
    await finishTask(t);
    expect(t.spoken).toContain("解。二つです。");
  });

  it("video: an unsolicited announcement waits and at most three are delivered at the exit, newest kept", async () => {
    const t = setup();
    t.orch.setCategory("video");
    for (const n of [1, 2, 3, 4, 5]) t.orch.announce({ jp: `告${n}`, fr: `annonce ${n}` }); // main.ts: a failed update, a failed backup
    await tick();
    expect(t.spoken).toEqual([]);
    expect(t.notes.flat()).toEqual([]);
    expect(t.views.at(-1)!.phase).toBe("veille");
    t.orch.setCategory("code");
    await tick();
    for (let i = 0; i < 4; i++) await endSpeech(t);
    expect(t.spoken).toEqual(["告3", "告4", "告5"]);
  });

  it("video: a requested answer is written over the video, without sound", async () => {
    const t = setup();
    t.orch.setCategory("video");
    await say(t, "combien de fichiers");
    await finishTask(t);
    expect(t.spoken).toEqual([]);
    expect(t.listening).not.toContain(false);
    expect(allNoteTexts(t)).toContain("Il y en a deux.");
  });

  it("video: a confirmation is held, the task waits, and the question shows at the exit", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.orch.setCategory("video");
    t.task.emit({ type: "mode", mode: "execution" });
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    await tick();
    expect(t.views.at(-1)!.phase).not.toBe("confirmation");
    expect(t.notes.flat().some((n) => n.confirm)).toBe(false);
    const before = t.spoken.length;
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(t.spoken.length).toBeGreaterThan(before);
    expect(answered).toBeNull();
  });

  it("video: a stray « oui » approves nothing while the question is held", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    await tick();
    t.hear({ text: "oui", confirm: "yes" });
    t.hear({ wake: true, command: "oui", confirm: "yes" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await tick();
    expect(answered).toBeNull();
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(answered).toBeNull();
  });

  it("stop while a confirmation is held: the task ends and the question never shows", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    t.task.emit({ type: "tool", tool: "Read", detail: "Lire a.ts" }); // what follows the question stays behind it
    await tick();
    t.hear({ wake: true, command: "stop", stop: true });
    await tick();
    expect(t.task.stopped).toBe(true);
    t.task.emit({ type: "stopped" });
    await tick();
    expect(answered).toBe(false);
    t.orch.setCategory("code");
    await tick();
    expect(t.views.some((v) => v.phase === "confirmation")).toBe(false);
    expect(t.notes.flat().some((n) => n.confirm)).toBe(false);
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(false);
  });

  it("video: a failure waits like a confirmation", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    const before = t.spoken.length;
    t.task.emit({ type: "failed", reason: "le disque est plein" });
    await tick();
    expect(t.spoken.length).toBe(before);
    expect(t.notes.flat()).toEqual([]);
    expect(t.views.at(-1)!.phase).toBe("travail");
    t.orch.setCategory("autre");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce" });
    expect(t.spoken.at(-1)).toBe("告。失敗しました。");
  });

  it("the pause gate is paused exactly while a video is in front", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    const gate = t.task.extra!.pause!;
    expect(gate).toBe(t.orch.pauseGate);
    const seen: boolean[] = [];
    const off = gate.onChange((p) => seen.push(p));
    expect(gate.paused()).toBe(false);
    t.orch.setCategory("video");
    expect(gate.paused()).toBe(true);
    t.orch.setCategory("video");
    t.orch.setCategory("jeu");
    expect(gate.paused()).toBe(false);
    t.orch.setCategory("code");
    t.orch.setCategory("video");
    off();
    t.orch.setCategory("autre");
    expect(gate.paused()).toBe(false);
    expect(seen).toEqual([true, false, true]);
  });

  it("a listener that throws never breaks the gate nor the other listeners", () => {
    const t = setup();
    const seen: boolean[] = [];
    t.orch.pauseGate.onChange(() => { throw new Error("boom"); });
    t.orch.pauseGate.onChange((p) => seen.push(p));
    expect(() => t.orch.setCategory("video")).not.toThrow();
    expect(seen).toEqual([true]);
  });

  it("muted confirmation: an important note with yes/no that closes when answered by voice", async () => {
    const t = setup({ self: muted() });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t, "c1", { auto: true });
    await tick();
    expect(t.spoken).toEqual([]);
    const note = lastNotes(t).find((n) => n.id === "c1");
    expect(note).toMatchObject({ important: true, confirm: { kind: "action", allowAll: true } });
    // the note cannot be dismissed: only an answer closes the question
    t.orch.closeNote("c1");
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(true);
    t.orch.speechDone(t.plays.at(-1)!.id); // the question has been shown in full
    t.hear({ text: "oui", confirm: "yes" });
    expect(await answer).toBe(true);
    await tick();
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(false);
  });

  it("an ordinary note can be closed by the user", async () => {
    const t = setup({ self: muted() });
    await say(t, "combien de fichiers");
    await finishTask(t);
    const n = lastNotes(t).find((x) => x.fr === "Il y en a deux.")!;
    t.orch.closeNote(n.id);
    expect(lastNotes(t).some((x) => x.id === n.id)).toBe(false);
  });

  it("muted: a failure is an important note", async () => {
    const t = setup({ self: muted() });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "failed", reason: "le disque est plein" });
    await tick();
    expect(lastNotes(t).find((n) => n.fr.includes("le disque est plein"))).toMatchObject({ important: true });
  });

  it("flapping between video and code delivers each held announcement once", async () => {
    const t = setup();
    t.orch.setCategory("video");
    t.orch.announce({ jp: "告A", fr: "A" });
    t.orch.announce({ jp: "告B", fr: "B" });
    for (let i = 0; i < 10; i++) t.orch.setCategory(i % 2 ? "video" : "code");
    t.orch.setCategory("code");
    await tick();
    for (let i = 0; i < 4; i++) await endSpeech(t);
    expect(t.spoken.filter((s) => s === "告A")).toHaveLength(1);
    expect(t.spoken.filter((s) => s === "告B")).toHaveLength(1);
  });

  it("moment() records the last moment and calls onMoment without speaking", async () => {
    const seen: Moment[] = [];
    const t = setup({ onMoment: (m) => seen.push(m) });
    expect(t.orch.lastMoment).toBeNull();
    const m: Moment = { kind: "retour", at: 1 };
    t.orch.moment(m);
    await tick();
    expect(t.orch.lastMoment).toEqual(m);
    expect(seen).toEqual([m]);
    expect(t.spoken).toEqual([]);
    expect(t.plays).toEqual([]);
    expect(t.notes).toEqual([]);
  });

  it("video: a user's request queued behind a task still starts; only announcements wait", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [{ id: "k1", cle: "cause:k1", famille: "projet", titre: "t", detail: "", etat: "nouvelle",
      date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } as SuggestionsData };
    const t = setup({ suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null } });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    t.orch.acceptSuggestion("k1"); // the user's own choice, made during the task: it waits for the task, not for the video
    await finishTask(t, "execution");
    await endSpeech(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toContain("x");
  });

  it("F19: a question already on screen when a video starts is hidden, its delay suspended, and shown again with a full delay", async () => {
    vi.useFakeTimers();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    await flush();
    t.task.emit({ type: "mode", mode: "execution" });
    const gated = withTimeout(t.task.confirmer!, 30_000, t.task.extra!.pause);
    const q = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit c1.ts", reason: "modification de fichier" };
    let answered: unknown = null;
    void gated(q, new AbortController().signal).then((a) => { answered = a; });
    t.task.emit({ type: "confirm", ...q });
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    await vi.advanceTimersByTimeAsync(20_000);
    t.orch.setCategory("video");
    await flush();
    expect(t.views.at(-1)!.phase).not.toBe("confirmation");
    expect(t.views.at(-1)!.confirm).toBeNull();
    await vi.advanceTimersByTimeAsync(10 * 60_000); // a long video: no refusal, no acceptance
    expect(answered).toBeNull();
    const before = t.plays.length;
    t.orch.setCategory("code");
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(t.plays.length).toBeGreaterThan(before); // asked again
    await vi.advanceTimersByTimeAsync(29_000);
    expect(answered).toBeNull(); // the delay started again from zero
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answered).toBe(false); // refused, never accepted
  });

  it("F19: a muted question already shown loses its note during the video and gets it back after", async () => {
    const t = setup({ self: muted() });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t, "c1");
    await tick();
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(true);
    t.orch.setCategory("video");
    await tick();
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(false);
    t.orch.setCategory("code");
    await tick();
    expect(lastNotes(t).find((n) => n.id === "c1")).toMatchObject({ important: true });
  });

  it("flapping with a question held never answers it and gives a full delay after the last flip", async () => {
    vi.useFakeTimers();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    await flush();
    t.task.emit({ type: "mode", mode: "execution" });
    const gated = withTimeout(t.task.confirmer!, 30_000, t.task.extra!.pause);
    const q = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit c1.ts", reason: "modification de fichier" };
    let answered: unknown = null;
    void gated(q, new AbortController().signal).then((a) => { answered = a; });
    t.task.emit({ type: "confirm", ...q });
    await flush();
    for (let i = 0; i < 10; i++) {
      t.orch.setCategory(i % 2 ? "code" : "video");
      await vi.advanceTimersByTimeAsync(20_000); // never a full delay in front of the user
    }
    t.orch.setCategory("video");
    await vi.advanceTimersByTimeAsync(60_000);
    t.orch.setCategory("code");
    await flush();
    expect(answered).toBeNull();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(answered).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toBe(false);
  });

  it("order is kept: the question, then what the task did after it", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    const answer = askConfirm(t, "c1");
    t.task.emit({ type: "confirm", id: "c2", kind: "action", tool: "Edit", detail: "Edit c2.ts", reason: "modification de fichier" });
    await tick();
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(await answer).toBe(true);
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c2" } });
  });
});
