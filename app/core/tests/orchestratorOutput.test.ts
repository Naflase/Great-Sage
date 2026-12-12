import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXT_WAIT_MS } from "../orchestrator.js";
import { withTimeout } from "../../brain/confirm.js";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "../suggestions.js";
import type { Moment } from "../moments.js";
import type { Note } from "../notes.js";
import { confirmLine } from "../lines.js";
import { heraldMs } from "../ranks.js";
import { askConfirm, endSpeech, finishTask, growthPort, improvePort, journalPort, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";

const FAILED_SUMMARY = { status: "failure" as const, jp: "告。", fr: "Un test échoue encore.", chips: [] as string[] };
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
    for (const n of [1, 2, 3, 4, 5]) t.orch.announce({ jp: `告${n}`, fr: `annonce ${n}` }, null, { ordinary: true });
    await tick();
    expect(t.spoken).toEqual([]);
    expect(t.notes.flat()).toEqual([]);
    expect(t.views.at(-1)!.phase).toBe("veille");
    t.orch.setCategory("code");
    await tick();
    for (let i = 0; i < 4; i++) await endSpeech(t);
    expect(t.spoken).toEqual(["告3 告4 告5"]); // grouped in one announcement, the two oldest dropped
    expect(t.views.some((v) => v.subtitle?.fr.includes("annonce 3") && v.subtitle.fr.includes("annonce 5"))).toBe(true);
  });

  it("video: errors are never dropped by the cap and come first", async () => {
    const t = setup();
    t.orch.setCategory("video");
    t.orch.announce({ jp: "告。更新失敗", fr: "la mise à jour a échoué" }); // main.ts (F3): an error, held, never dropped
    for (const n of [1, 2, 3, 4]) t.orch.announce({ jp: `告${n}`, fr: `annonce ${n}` }, null, { ordinary: true });
    t.orch.announce({ jp: "告。保存失敗", fr: "la sauvegarde a échoué" });
    t.orch.setCategory("code");
    await tick();
    for (let i = 0; i < 5; i++) await endSpeech(t);
    expect(t.spoken).toEqual(["告。更新失敗", "告。保存失敗", "告2 告3 告4"]);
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
    const question = confirmLine({ id: "c1", kind: "action", detail: "Edit c1.ts", reason: "modification de fichier" }).jp;
    expect(t.spoken).not.toContain(question);
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(t.spoken.at(-1)).toBe(question);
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
    // phrases cut by a flip are told again; each is played to the end exactly once
    expect(t.plays.filter((p) => p.path !== null)).toHaveLength(2);
    expect(t.spoken.slice(-2)).toEqual(["告A", "告B"]);
  });

  it("moment() records the last moment and calls onMoment without speaking", async () => {
    const seen: Moment[] = [];
    const t = setup({ onMoment: (m) => seen.push(m) });
    expect(t.orch.lastMoment).toBeNull();
    const m: Moment = { kind: "retour", at: 1, absentMs: null };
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

  it("I1: a question held before the task mode is known survives a menu asked during the video", async () => {
    const t = setup();
    await say(t, "corrige les tests"); // reflexion, no mode yet: the menu would be allowed
    t.orch.setCategory("video");
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    await tick();
    t.hear({ wake: true, command: "menu" });
    t.orch.dispatch({ type: "menuOpen" });
    await tick();
    expect(t.views.at(-1)!.phase).not.toBe("menu");
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(answered).toBeNull();
  });

  it("I1: a question held while a menu is open waits for the menu to close, then shows", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.orch.dispatch({ type: "menuOpen" }); // allowed before the mode is known
    expect(t.views.at(-1)!.phase).toBe("menu");
    t.orch.setCategory("video");
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    await tick();
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)!.phase).toBe("menu");
    t.orch.dispatch({ type: "menuClose" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(answered).toBe(true);
  });

  it("I2: a narration ending during a video waits for its end", async () => {
    let finish: (v: { jp: string; fr: string } | null) => void = () => {};
    const journal = journalPort({ entries: [{ date: new Date(2026, 8, 27, 9).toISOString(), type: "tache", texte: "a", issue: "reussie" }] });
    const t = setup({ growth: growthPort(), journal, now: () => new Date(2026, 8, 27, 10).getTime(),
      narrate: () => new Promise((r) => { finish = r; }) });
    t.hear({ wake: true, command: "raconte ta journée" });
    await tick();
    t.orch.setCategory("video");
    finish({ jp: "解。今日は解析をしました。", fr: "Aujourd'hui, j'ai analysé." });
    await tick();
    expect(t.spoken).not.toContain("解。今日は解析をしました。");
    expect(allNoteTexts(t)).not.toContain("Aujourd'hui, j'ai analysé.");
    t.orch.setCategory("code");
    await tick();
    expect(t.spoken.at(-1)).toBe("解。今日は解析をしました。");
  });

  it("I2: a site found during a video asks its question only after it", async () => {
    let found: (v: string | null) => void = () => {};
    const t = setup({ growth: growthPort({}, { lookupSite: () => new Promise((r) => { found = r; }) }) });
    t.hear({ wake: true, command: "ajoute le site Netflix à mes raccourcis" });
    await tick();
    t.orch.setCategory("video");
    found("https://www.netflix.com");
    await tick();
    expect(t.views.at(-1)!.phase).not.toBe("confirmation");
    expect(t.notes.flat()).toEqual([]);
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "site:Netflix" } });
  });

  it("I2: an improvement failing during a video is told after it, never dropped", async () => {
    let fail: (e: Error) => void = () => {};
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [{ id: "k1", cle: "code:k1", famille: "code", titre: "t", detail: "", etat: "nouvelle",
      date: "d", maj: "d", action: { type: "code", source: "backlog", ligne: "x" } }] } as SuggestionsData };
    const t = setup({ suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null }, self: selfPort(),
      improve: improvePort({ prepare: () => new Promise((_r, j) => { fail = j; }) }) });
    t.orch.acceptSuggestion("k1");
    await tick();
    await endSpeech(t);
    t.orch.setCategory("video");
    for (const n of [1, 2, 3]) t.orch.announce({ jp: `告${n}`, fr: `annonce ${n}` }, null, { ordinary: true });
    fail(new Error("disque plein"));
    await tick();
    const before = t.spoken.length;
    expect(t.notes.flat().some((n) => n.fr.includes("disque plein"))).toBe(false);
    t.orch.setCategory("code");
    await tick();
    expect(t.spoken.length).toBe(before + 1);
    expect(t.views.at(-1)!.subtitle?.fr).toContain("disque plein");
  });

  it("M5: a suggestion on screen is hidden during a video, its delay suspended, then asked again with a full delay", async () => {
    vi.useFakeTimers();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [{ id: "k1", cle: "cause:k1", famille: "projet", titre: "t", detail: "", etat: "nouvelle",
      date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } as SuggestionsData };
    const t = setup({ suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null }, suggestTimeoutMs: 30_000,
      now: () => new Date(2026, 8, 27, 10).getTime() });
    t.hear({ wake: true, command: "quelle heure est-il" });
    await flush();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
    await vi.advanceTimersByTimeAsync(20_000);
    t.orch.setCategory("video");
    await flush();
    expect(t.views.at(-1)!.confirm).toBeNull();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    t.orch.setCategory("code");
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.views.at(-1)!.confirm).toBeNull(); // put off after a full delay, never accepted
    expect(sugg.data.items[0].etat).not.toBe("acceptee");
  });

  it("M5: a question from the ring menu is hidden during a video and asked again after it", async () => {
    const t = setup();
    t.orch.dispatch({ type: "menuOpen" });
    t.hear({ text: "recharger" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "menu:recharger" } });
    t.orch.setCategory("video");
    expect(t.views.at(-1)!.confirm).toBeNull();
    t.hear({ text: "oui", confirm: "yes" });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "menu:recharger" } });
  });

  it("M3: a phrase being spoken is cut when a video comes in front", async () => {
    const t = setup();
    const cut = vi.fn();
    (t.ui as { cut?: () => void }).cut = cut;
    t.orch.announce({ jp: "告。", fr: "une annonce" });
    await tick();
    expect(t.views.at(-1)!.phase).toBe("annonce");
    t.orch.setCategory("video");
    expect(cut).toHaveBeenCalledTimes(1);
    expect(t.views.at(-1)!.phase).toBe("veille");
    expect(t.listening.at(-1)).toBe(true);
    t.orch.setCategory("code"); // the announcement cut short is told again
    await tick();
    expect(t.spoken).toEqual(["告。", "告。"]);
    expect(t.views.at(-1)!.phase).toBe("annonce");
  });

  it("M3: a phrase still being synthesized when a video starts is never played", async () => {
    const t = setup();
    t.orch.announce({ jp: "告。", fr: "une annonce" });
    t.orch.setCategory("video"); // speak() has not answered yet
    await tick();
    expect(t.plays.filter((p) => p.path !== null)).toEqual([]);
  });

  it("M1: another line during a written question never takes the question's note", async () => {
    const t = setup({ self: muted() });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t, "c1");
    await tick();
    await (t.orch as unknown as { say(id: string, l: { jp: string; fr: string }): Promise<void> }).say("x9", { jp: "了。", fr: "autre ligne" });
    const q = lastNotes(t).filter((n) => n.id === "c1");
    expect(q).toHaveLength(1);
    expect(q[0].confirm).toBeDefined();
    const other = lastNotes(t).find((n) => n.fr === "autre ligne")!;
    expect(other).toMatchObject({ id: "x9", important: false });
    expect(other.confirm).toBeUndefined();
    t.orch.closeNote("x9");
    expect(lastNotes(t).some((n) => n.id === "c1")).toBe(true);
  });

  it("M4: with a frozen clock the note timer does not keep re-arming, and dispose clears it", async () => {
    vi.useFakeTimers();
    const t = setup({ self: muted(), now: () => 1_000 });
    t.hear({ wake: true, command: "combien de fichiers" });
    await vi.advanceTimersByTimeAsync(0);
    t.task.emit({ type: "done", mode: "analyse", summary: { status: "success", jp: "解。", fr: "Il y en a deux.", chips: [] }, estimatedCostUsd: 0 });
    await vi.advanceTimersByTimeAsync(31_000);
    const spy = vi.spyOn(globalThis, "setTimeout");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(spy).not.toHaveBeenCalled();
    t.orch.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("round 2: a held question blocked behind a menu after the video keeps its delay suspended until it is shown", async () => {
    vi.useFakeTimers();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const t = setup({ menuTimeoutMs: 10 * 60_000 });
    t.hear({ wake: true, command: "corrige les tests" });
    await flush();
    t.orch.dispatch({ type: "menuOpen" }); // before the mode is known: allowed
    t.orch.setCategory("video");
    const gated = withTimeout(t.task.confirmer!, 30_000, t.task.extra!.pause);
    const q = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit c1.ts", reason: "modification de fichier" };
    let answered: unknown = null;
    void gated(q, new AbortController().signal).then((a) => { answered = a; });
    t.task.emit({ type: "confirm", ...q });
    await flush();
    t.orch.setCategory("code");
    await vi.advanceTimersByTimeAsync(5 * 60_000); // the menu stays open: the question is not shown yet
    expect(t.views.at(-1)!.phase).toBe("menu");
    expect(answered).toBeNull();
    t.orch.dispatch({ type: "menuClose" });
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(answered).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answered).toBe(false);
  });

  it("round 2: a parked suggestion comes back even when the state changed during the video", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [{ id: "k1", cle: "cause:k1", famille: "projet", titre: "t", detail: "", etat: "nouvelle",
      date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } as SuggestionsData };
    const t = setup({ suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null },
      now: () => new Date(2026, 8, 27, 10).getTime() });
    await say(t, "quelle heure est-il");
    await endSpeech(t);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
    t.orch.setCategory("video");
    t.orch.dispatch({ type: "brain", event: { type: "session", sessionId: "late", apiKeySource: "none" } }); // a late event: a new state object
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
  });

  it("round 2: a skill announcement cut by a video leaves the screen at once and is told again after", async () => {
    const t = setup({ heraldScale: 1 });
    t.orch.announce({ jp: "告。技能獲得", fr: "compétence" }, { kind: "skill", nom: "Analyse", rang: "courante" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", celebration: { kind: "skill" } });
    t.orch.setCategory("video");
    await tick();
    expect(t.views.at(-1)!.phase).toBe("veille");
    expect(t.views.at(-1)!.celebration).toBeNull();
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", celebration: { kind: "skill", nom: "Analyse" } });
  });

  it("round 2: a note timer firing a little early is armed again for the rest", async () => {
    vi.useFakeTimers();
    let clock = 1_000;
    const t = setup({ self: muted(), now: () => clock });
    t.hear({ wake: true, command: "combien de fichiers" });
    await vi.advanceTimersByTimeAsync(0);
    t.task.emit({ type: "done", mode: "analyse", summary: { status: "success", jp: "解。", fr: "Il y en a deux.", chips: [] }, estimatedCostUsd: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(lastNotes(t).some((n) => n.fr === "Il y en a deux.")).toBe(true);
    clock += 29_999; // the timer fires 1 ms before the note's end
    await vi.advanceTimersByTimeAsync(30_000);
    clock += 1;
    await vi.advanceTimersByTimeAsync(1);
    expect(lastNotes(t).some((n) => n.fr === "Il y en a deux.")).toBe(false);
  });

  it("final: a request during a video with a parked suggestion is answered in writing, and the offer is dropped", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [{ id: "k1", cle: "cause:k1", famille: "projet", titre: "t", detail: "", etat: "nouvelle",
      date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } as SuggestionsData };
    const t = setup({ suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null },
      now: () => new Date(2026, 8, 27, 10).getTime() });
    await say(t, "quelle heure est-il");
    await endSpeech(t);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "sugg:k1" } });
    t.orch.setCategory("video");
    expect(t.views.at(-1)!.phase).toBe("veille"); // at rest, not « working »
    const spoken = t.spoken.length;
    await say(t, "quelle heure est-il");
    expect(t.views.at(-1)!.phase).toBe("annonce");
    expect(t.spoken).toHaveLength(spoken);
    expect(lastNotes(t).length).toBeGreaterThan(0);
    await endSpeech(t);
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)!.confirm?.id).not.toBe("sugg:k1");
    expect(sugg.data.items[0].etat).not.toBe("acceptee");
  });

  it("final: stop during a video drops a parked question", async () => {
    const t = setup();
    t.orch.dispatch({ type: "menuOpen" });
    t.hear({ text: "recharger" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "menu:recharger" } });
    t.orch.setCategory("video");
    t.hear({ wake: true, command: "stop", stop: true });
    await tick();
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)!.phase).toBe("veille");
    expect(t.views.at(-1)!.confirm).toBeNull();
  });

  it("final: a task question stays held when the user asks something else during the video", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    let answered: unknown = null;
    void askConfirm(t, "c1").then((a) => { answered = a; });
    await tick();
    await say(t, "quelle heure est-il"); // one task at a time: nothing changes
    t.hear({ wake: true, command: "menu" });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(answered).toBeNull();
  });

  it("final: a task question behind a menu question is held, never dropped, and no second task starts", async () => {
    vi.useFakeTimers();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const t = setup({ menuTimeoutMs: 10 * 60_000 });
    t.hear({ wake: true, command: "corrige les tests" });
    await flush();
    t.orch.dispatch({ type: "menuOpen" }); // allowed before the mode is known
    t.hear({ text: "recharger" });
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "menu:recharger" } });
    const gated = withTimeout(t.task.confirmer!, 30_000, t.task.extra!.pause);
    const q = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit c1.ts", reason: "modification de fichier" };
    let answered: unknown = null;
    void gated(q, new AbortController().signal).then((a) => { answered = a; });
    t.task.emit({ type: "confirm", ...q }); // queued behind the menu question
    await flush();
    t.orch.setCategory("video");
    await flush();
    expect(t.views.at(-1)!.phase).toBe("travail"); // a task is really running
    t.hear({ wake: true, command: "quelle est la météo" });
    await flush();
    expect(t.task.runs).toBe(1);
    expect(t.task.stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(answered).toBeNull();
    t.orch.setCategory("code");
    await flush();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
    expect(t.task.runs).toBe(1);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(answered).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answered).toBe(false);
  });

  it("final: with no task, an offer alone is parked at rest during a video", async () => {
    const t = setup();
    t.orch.dispatch({ type: "menuOpen" });
    t.hear({ text: "recharger" });
    await tick();
    t.orch.setCategory("video");
    expect(t.views.at(-1)).toMatchObject({ phase: "veille", confirm: null });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "menu:recharger" } });
  });

  it("a question held for an older request is refused when a new one starts, never shown under it", async () => {
    const t = setup();
    await say(t, "nettoie le disque");
    t.orch.dispatch({ type: "menuOpen" }); // still thinking: the menu takes the screen, the task goes on behind it
    t.orch.setCategory("video");
    const old = { ...t.task };
    let oldAnswer: unknown = null;
    void askConfirm(t, "c1", { detail: "rm -rf vieux" }).then((a) => { oldAnswer = a; });
    await say(t, "liste les fichiers");
    expect(t.task.command).toBe("liste les fichiers");
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.filter((v) => v.confirm?.detail === "rm -rf vieux").map((v) => v.command)).toEqual([]);
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await tick();
    expect(oldAnswer).toBe(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "travail", command: "liste les fichiers" });

    // both runners number their questions from c1: the older one must not take the place of the new one's
    let answer: unknown = null;
    let late: unknown = null;
    void askConfirm(t, "c1", { detail: "Edit a.ts" }).then((a) => { answer = a; });
    void old.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "rm -rf vieux", reason: "" }, new AbortController().signal).then((a) => { late = a; });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await tick();
    expect({ answer, late }).toEqual({ answer: true, late: false });
  });

  it("without a video too, an older task's late question never takes the answer given to the new one's", async () => {
    const t = setup();
    await say(t, "nettoie le disque");
    t.orch.dispatch({ type: "menuOpen" });
    const old = { ...t.task };
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    let answer: unknown = null;
    let late: unknown = null;
    void askConfirm(t, "c1", { detail: "Edit a.ts" }).then((a) => { answer = a; });
    void old.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "rm -rf vieux", reason: "" }, new AbortController().signal).then((a) => { late = a; });
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { detail: "Edit a.ts" } });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await tick();
    expect({ answer, late }).toEqual({ answer: true, late: false });
  });

  it("a question whose attempt failed is refused, not shown under the retry", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    t.task.emit({ type: "failed", reason: "un test échoue", retryable: true });
    let late: unknown = null;
    void askConfirm(t, "c1").then((a) => { late = a; });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.some((v) => v.phase === "confirmation")).toBe(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "travail", retry: { attempt: 2 } });
    expect(late).toBe(false);
  });

  it.each([
    ["a failure", false, { type: "failed", reason: "le disque est plein", retryable: true }],
    ["a result behind a question", true, { type: "done", mode: "execution", summary: FAILED_SUMMARY, estimatedCostUsd: 0 }],
    ["a stop behind a question", true, { type: "stopped" }],
  ] as const)("stop during a video after %s was held: the task ends once, without a retry", async (_name, asked, end) => {
    const journal = journalPort();
    const t = setup({ growth: growthPort(), journal });
    await say(t, "corrige les tests");
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    if (asked) void askConfirm(t, "c1", { kind: "continue" });
    if (asked) t.task.emit({ type: "tool", tool: "Edit", detail: "Edit a.ts" });
    t.task.emit(end); // the runner is over: its stop() brings nothing more
    t.hear({ wake: true, command: "stop", stop: true });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", outcome: { type: "stopped" } });
    expect(allNoteTexts(t).at(-1)).toContain(asked ? "1 action" : "Aucune action"); // what it did behind the question counts
    t.orch.setCategory("code");
    await tick();
    expect(t.views.some((v) => v.phase === "confirmation" || v.retry)).toBe(false);
    expect(journal.data.entries.filter((x) => x.type === "tache")).toHaveLength(1);
    await say(t, "liste les fichiers");
    expect(t.task).toMatchObject({ runs: 2, command: "liste les fichiers" });
  });

  it("stop during a video, then a last question and an end: nothing waits for the end of the video", async () => {
    const journal = journalPort();
    const t = setup({ growth: growthPort(), journal });
    await say(t, "corrige les tests");
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.orch.setCategory("video");
    t.hear({ wake: true, command: "stop", stop: true });
    let late: unknown = null;
    void askConfirm(t, "c1").then((a) => { late = a; }); // asked while it stops: refused at once
    t.task.emit({ type: "failed", reason: "coupé", retryable: true });
    t.task.emit({ type: "stopped" });
    await tick();
    expect(late).toBe(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", outcome: { type: "stopped" } });
    t.orch.setCategory("code");
    await tick();
    expect(t.views.some((v) => v.phase === "confirmation" || v.retry)).toBe(false);
    expect(journal.data.entries.filter((x) => x.type === "tache")).toHaveLength(1);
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

describe("the text and its voice start together", () => {
  const LINE = { jp: "告。三件です。", fr: "Trois fichiers." };
  /** A voice answered by hand; `order` is what the screen receives, in order. */
  function slow(opts: Parameters<typeof setup>[0] = {}) {
    const t = setup(opts);
    const order: string[] = [];
    const answers: Array<(r: { path: string; duration: number } | null) => void> = [];
    t.voice.speak = (id, text) => { t.spoken.push(text); return new Promise((r) => { answers.push(r); }); };
    const push = t.views.push.bind(t.views);
    t.views.push = (...v) => { order.push(...v.map((x) => `${x.phase}:${x.subtitle?.fr ?? "-"}`)); return push(...v); };
    const playPush = t.plays.push.bind(t.plays);
    t.plays.push = (...p) => { order.push(...p.map((x) => `play:${x.path ? "son" : "texte"}`)); return playPush(...p); };
    const answer = async (r: { path: string; duration: number } | null = { path: "/tmp/a.wav", duration: 1 }) => { answers.shift()!(r); await vi.advanceTimersByTimeAsync(0); };
    return { ...t, order, answer };
  }
  beforeEach(() => { vi.useFakeTimers(); });

  it("an announcement appears as a whole when its sound is ready", async () => {
    const t = slow();
    t.orch.announce(LINE);
    await vi.advanceTimersByTimeAsync(TEXT_WAIT_MS - 1);
    expect(t.order.filter((x) => x.startsWith("annonce"))).toEqual([]); // no title, no card, no text before the voice
    await t.answer();
    expect(t.order.slice(-2)).toEqual(["annonce:Notice : Trois fichiers.", "play:son"]);
  });

  it("a slow voice: the text is shown alone at the limit, and the sound changes nothing on screen", async () => {
    const t = slow();
    t.orch.announce(LINE);
    await vi.advanceTimersByTimeAsync(TEXT_WAIT_MS);
    expect(t.order.at(-1)).toBe("annonce:Notice : Trois fichiers.");
    const shown = t.views.at(-1);
    await vi.advanceTimersByTimeAsync(3000);
    await t.answer();
    expect(t.order.at(-1)).toBe("play:son");
    expect(t.views.at(-1)).toEqual(shown);
    expect(t.order.filter((x) => x === "annonce:-")).toEqual([]);
  });

  it("a question is on screen at once, only its subtitle waits", async () => {
    const t = slow();
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", subtitle: null });
    expect(t.views.at(-1)!.confirm).not.toBeNull();
    await vi.advanceTimersByTimeAsync(TEXT_WAIT_MS);
    expect(t.views.at(-1)!.subtitle?.fr).toContain("Edit c1.ts");
  });

  it("an answered question or menu leaves the screen at once, the reply comes with its voice", async () => {
    const t = slow();
    t.orch.dispatch({ type: "menuOpen" });
    expect(t.views.at(-1)!.phase).toBe("menu");
    t.orch.dispatch({ type: "menuPick", key: "majour" });
    expect(t.views.at(-1)!.phase).toBe("confirmation");
    t.orch.dispatch({ type: "click", id: "menu:majour", ok: true });
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", subtitle: null });
    await t.answer(); // the two questions before, replaced
    await t.answer();
    expect(t.views.at(-1)!.subtitle).toBeNull();
    await t.answer();
    expect(t.order.at(-1)).toBe("play:son");
    expect(t.views.at(-1)!.subtitle).not.toBeNull();
  });

  it("no voice service, or a voice that fails at once: the text does not wait", async () => {
    const off = slow({ online: false });
    off.orch.announce(LINE);
    expect(off.order.at(-1)).toBe("annonce:Notice : Trois fichiers.");
    const t = slow();
    t.orch.announce(LINE);
    await t.answer(null);
    expect(t.order.slice(-2)).toEqual(["annonce:Notice : Trois fichiers.", "play:texte"]);
  });

  it("muted while the voice is being made: the text is shown at once and the late sound is dropped", async () => {
    const t = slow();
    t.orch.announce(LINE);
    t.orch.setMode("mute");
    expect(t.order).toContain("annonce:Notice : Trois fichiers.");
    expect(t.plays.map((p) => p.path)).toEqual([null]);
    await t.answer();
    expect(t.plays.map((p) => p.path)).not.toContain("/tmp/a.wav");
  });

  it("a video in front while the voice is being made: the text never appears, and no timer brings it back", async () => {
    const t = slow();
    t.orch.announce(LINE);
    t.orch.setCategory("video");
    await vi.advanceTimersByTimeAsync(TEXT_WAIT_MS * 2);
    expect(t.order.filter((x) => x.includes("Trois"))).toEqual([]);
    expect(t.views.at(-1)!.phase).toBe("veille");
  });

  it("a newer phrase has its own wait, and the older one never shows", async () => {
    const t = slow();
    t.orch.announce(LINE);
    await vi.advanceTimersByTimeAsync(TEXT_WAIT_MS - 100);
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t);
    await vi.advanceTimersByTimeAsync(200); // the older limit passes
    expect(t.views.at(-1)!.subtitle).toBeNull();
    expect(t.order.filter((x) => x.includes("Trois"))).toEqual([]);
  });

  it("a skill card stays its full time from the moment it appears", async () => {
    let clock = 0;
    const t = slow({ heraldScale: 1, now: () => clock });
    const advance = async (ms: number) => { clock += ms; await vi.advanceTimersByTimeAsync(ms); };
    t.orch.announce(LINE, { kind: "skill", nom: "解析者", rang: "courante", motif: "acquisition" });
    await advance(1000);
    expect(t.order.filter((x) => x.startsWith("annonce"))).toEqual([]);
    await t.answer();
    const full = heraldMs("courante", 1);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await advance(full - 1);
    expect(t.orch.phase).toBe("annonce");
    await advance(1);
    expect(t.orch.phase).toBe("veille");
  });
});
