import * as workTime from "../workTime.js";
import { EMPTY_WORK, type WorkData } from "../work.js";
import type { WorkPort } from "../../electron/workPort.js";
type NamingRequest = { lignes: string[]; consigne: string };
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n.js";
import type { Confirmer } from "../../brain/confirm.js";
import type { BrainEvent } from "../../brain/events.js";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { networkRetryPrompt } from "../retry.js";
import { type Counters, EMPTY_COUNTERS, type EmergentSkill } from "../skillTypes.js";
import { PHRASE_ASK } from "../emergent.js";
import { EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS } from "../evolutionSteps.js";
import type { Rank } from "../ranks.js";
import { type BrainPort, type ConversationContext, type GrowthPort, type ImprovePort, type ImprovementView, type JournalPort,
  type MemoryPort, Orchestrator, type RunExtra, type SelfPort, type SuggestionsPort, type UiPort, type VoicePort } from "../orchestrator.js";
import type { Heard, View } from "../types.js";
import type { HeardLogEntry } from "../voiceLog.js";
import type { MemoryContext } from "../../brain/prompt.js";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";
import { EMPTY_JOURNAL, type JournalData } from "../journal.js";
import type { Mode } from "../../brain/policy.js";
import type { AgentsPort } from "../agents.js";
import { EMPTY_SUGGESTIONS, type Suggestion, type SuggestionsData } from "../suggestions.js";

import { type T, SUMMARY, askConfirm, emptyMemory, endSpeech, finishTask, growthPort, improvePort, journalPort, say, selfPort, setup, tick } from "./orchestratorHarness.js";

describe("Orchestrator", () => {
  it("runs a full Analyse task and returns to veille after the announcement", async () => {
    const t = setup();
    t.hear({ wake: true, command: "analyse ce projet" });
    expect(t.task.command).toBe("analyse ce projet");
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Glob", detail: "Glob **/*" });
    await finishTask(t, "analyse", SUMMARY, false);
    expect(t.spoken).toEqual(["了。解析を開始します。", "解。二つです。"]);
    // both phrases asked in the same instant: the first is over before it would play, only the newest is played
    expect(t.plays.map((p) => p.path)).toEqual(["/tmp/s2.wav"]);
    expect(t.views.at(-1)?.phase).toBe("annonce");
    // the announcement subtitle starts like the Sage speaks: 告 Notice, 解 Réponse
    expect(t.views.at(-1)?.subtitle).toEqual({ jp: "解。二つです。", fr: "Réponse : Il y en a deux." });
    t.orch.speechDone("s2");
    expect(t.orch.phase).toBe("veille");
    expect(t.phases).toEqual(["reflexion", "travail", "annonce", "veille"]);
    expect(t.listening).toEqual([false, false, true]); // mic off while the Sage speaks, back on after the last phrase
  });

  it("a spoken yes answers the pending confirmation", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t, "c1", { tool: "Bash", detail: "Bash git push", reason: "git" });
    expect(t.views.at(-1)?.confirm?.id).toBe("c1");
    await tick(); // the question is synthesized and played
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    expect(await answer).toBe(true);
    expect(t.orch.phase).toBe("travail");
  });

  it("« tout accepter » resolves the question with \"all\"", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t, "c1", { auto: true });
    t.orch.dispatch({ type: "click", id: "c1", ok: true, all: true });
    expect(await answer).toBe("all");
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
    expect(t.views.at(-1)?.subtitle).toEqual({ jp: "告。失敗しました。", fr: "Notice : Erreur : réseau" });
    expect(t.views.at(-1)?.voiceOnline).toBe(false);
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("veille");
  });

  it("listening times out back to veille with a repeat request; a command before the timeout cancels it", async () => {
    const t = setup({ listenTimeoutMs: 20 });
    t.orch.dispatch({ type: "hotkey" });
    expect(t.orch.phase).toBe("ecoute");
    await tick(60);
    expect(t.orch.phase).toBe("veille");
    expect(t.spoken).toEqual(["問。もう一度お願いします。"]);
    const u = setup({ listenTimeoutMs: 20 });
    u.orch.dispatch({ type: "hotkey" });
    u.hear({ text: "analyse ce projet" });
    await tick(60);
    expect(u.orch.phase).toBe("reflexion");
    expect(u.spoken).toEqual([]);
  });

  it("Escape stops the running task", () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige" });
    t.orch.dispatch({ type: "escape" });
    expect(t.task.stopped).toBe(true);
  });

  it("dispose (app quitting) shuts the running task down at once; its late events change nothing", () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige" });
    const views = t.views.length;
    t.orch.dispose();
    expect(t.task.shutdown).toBe(true);
    expect(t.task.stopped).toBe(false); // the synchronous kill, not the 2 s stop
    t.task.emit({ type: "stopped" });
    expect(t.views).toHaveLength(views);
    t.orch.dispose(); // twice: nothing more
  });

  it("dispose stops a task whose handle has no shutdown (Claude runner)", () => {
    const t = setup({ stopOnly: true });
    t.hear({ wake: true, command: "corrige" });
    t.orch.dispose();
    expect(t.task.stopped).toBe(true);
  });

  it("dispose without a task does nothing", () => {
    const t = setup();
    t.orch.dispose();
    expect(t.task.stopped).toBe(false);
    expect(t.task.shutdown).toBe(false);
  });

  it("refresh renders the current view, and tells the screen when the microphone is unavailable", () => {
    const t = setup();
    t.orch.refresh();
    expect(t.views.at(-1)?.phase).toBe("veille");
    const off = setup({ online: false });
    off.orch.refresh();
    expect(off.views.at(-1)?.micOnline).toBe(false);
  });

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

  it("quick commands: opens YouTube without starting Claude", async () => {
    const t = setup();
    await say(t, "lance-moi YouTube");
    expect(t.opened).toEqual(["https://www.youtube.com"]);
    expect(t.task.command).toBe("");
    expect(t.spoken).toEqual(["了。YouTubeを開きます。"]);
  });

  it("\"quelle heure est-il\" is answered at once, without Claude", async () => {
    const t = setup({ now: () => new Date(2026, 8, 26, 23, 45).getTime() });
    await say(t, "quelle heure est-il ?");
    expect(t.spoken.at(-1)).toBe("告。現在、23時45分です。");
    expect(t.task.command).toBe("");
  });

  it("« je regarde quoi sur youtube ? » reads the open video, without Claude", async () => {
    const t = setup({ watching: async () => ({ kind: "video", titre: "Rust en 100 s", site: "YouTube" }) });
    await say(t, "je regarde quoi sur youtube ?");
    expect(t.spoken.at(-1)).toBe("解。ご覧の動画を表示しました。"); // the title is shown, never read aloud
    expect(t.task.command).toBe("");
    const broken = setup({ watching: async () => { throw new Error("x"); } });
    await say(broken, "je regarde quoi");
    expect(broken.spoken.at(-1)).toContain("見つかりません");
  });

  it("the storage left is answered without an AI; unreadable, the question goes to it", async () => {
    const t = setup({ system: async () => ({ kind: "stockage", libre: 120e9, total: 494e9 }) });
    await say(t, "dis moi de stockage qui me reste");
    expect(t.spoken.at(-1)).toContain("120ギガバイト");
    expect(t.task.command).toBe("");
    for (const system of [undefined, async () => null, async () => { throw new Error("x"); }]) {
      const none = setup({ system });
      await say(none, "dis moi de stockage qui me reste");
      expect(none.task.command).toBe("dis moi de stockage qui me reste");
    }
  });

  it("without a way to read the video, the question is an ordinary request", async () => {
    const t = setup();
    await say(t, "je regarde quoi ?");
    expect(t.task.command).toBe("je regarde quoi ?");
  });

  it("reports every heard phrase with what was understood and what the Sage did; other inputs are not logged", () => {
    const log: HeardLogEntry[] = [];
    const t = setup({ now: () => Date.UTC(2026, 8, 26, 16, 42, 5), onHeardLog: (e) => log.push(e) });
    t.hear({ text: "on regarde un film" });
    t.hear({ text: "Grand Sage, analyse ce projet", wake: true, command: "analyse ce projet" });
    expect(log).toEqual([
      { at: Date.UTC(2026, 8, 26, 16, 42, 5), text: "on regarde un film", understood: "—", outcome: "ignoré (pas de « Grand Sage »)" },
      { at: Date.UTC(2026, 8, 26, 16, 42, 5), text: "Grand Sage, analyse ce projet", understood: "éveil ✓ · commande : analyse ce projet",
        outcome: "tâche lancée" },
    ]);
    t.orch.dispatch({ type: "hotkey" });
    expect(log).toHaveLength(2);
  });

  describe("reload by voice", () => {
    it.each([
      ["says so, then reloads once the phrase has been heard", (t: T) => t.orch.speechDone(t.plays.at(-1)!.id)],
      ["reloads anyway when the announcement is cut by Escape", (t: T) => t.orch.dispatch({ type: "escape" })],
    ])("\"recharge-toi\" %s", async (_l, end) => {
      let reloads = 0;
      const t = setup({ onReload: () => { reloads++; } });
      await say(t, "recharge-toi");
      expect(t.spoken.at(-1)).toBe("了。再起動します。");
      expect(reloads).toBe(0); // not before the announcement has been spoken
      end(t);
      expect(reloads).toBe(1);
      expect(t.task.command).toBe(""); // no Claude task
    });
  });
});

describe("bug: the previous request shows for a few seconds", () => {
  async function finishFirstTask(t: T) {
    t.hear({ wake: true, command: "analyse ce projet" });
    await finishTask(t);
  }

  it.each([["after", true], ["during", false]])("a new request %s the announcement starts with a clean screen", async (_l, ended) => {
    const t = setup();
    await finishFirstTask(t);
    if (ended) t.orch.speechDone("s2");
    t.hear({ wake: true, command: "corrige les tests" });
    const v = t.views.at(-1)!;
    expect(v.phase).toBe("reflexion");
    expect(v.command).toBe("corrige les tests");
    expect(v.subtitle).toBeNull();
    expect(v.tools).toEqual([]);
    expect(v.outcome).toBeNull();
  });

  it("listening after an announcement does not show the old answer", async () => {
    const t = setup();
    await finishFirstTask(t);
    t.orch.dispatch({ type: "hotkey" });
    expect(t.views.at(-1)!.phase).toBe("ecoute");
    expect(t.views.at(-1)!.subtitle).toBeNull();
  });
});


describe("growth", () => {
  function withGrowth(seed: Partial<GrowthData> = {}, over: Partial<GrowthPort> = {}, extra: { stepScale?: number } = {}) {
    const growth = growthPort(seed, { findApp: (name) => (name.toLowerCase() === "spotify" ? "Spotify" : null),
      lookupSite: async (name) => (name === "Netflix" ? "https://www.netflix.com" : null), ...over });
    let evolvedCalls = 0;
    const t = setup({ growth, onEvolved: () => { evolvedCalls++; }, ...extra });
    return { ...t, store: growth, evolvedCalls: () => evolvedCalls };
  }
  const finish = async (t: T, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Read", detail: "Read a.ts", file: "/p/a.ts" });
    await finishTask(t, "analyse", { ...SUMMARY, status }, false);
  };

  it("a successful task earns points and files; a task reported as failure earns nothing", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "analyse ce projet" });
    await finish(t);
    expect(t.store.data).toMatchObject({ points: 11, fichiers: ["/p/a.ts"] });
    const f = withGrowth();
    f.hear({ wake: true, command: "envoie un message" });
    await finish(f, "failure");
    expect(f.store.data.points).toBe(0);
    expect(f.store.data.compteurs.taches).toBe(0);
  });

  it("queues the skill, then the Sage offers the evolution: the 告 card, then his question", async () => {
    const t = withGrowth({ compteurs: { ...EMPTY_COUNTERS, analyses: 9, taches: 9 } }, { objectif: 100 }, { stepScale: 0 });
    t.hear({ wake: true, command: "analyse" });
    await finish(t);
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "解析者 · Analyste", rang: "courante", motif: "acquisition" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick(); await tick();
    expect(t.views.at(-1)?.confirm).toMatchObject({ id: "evolution", kind: "evolution" });
    expect(t.spoken).toContain("告。");
    expect(t.spoken).toContain("問。進化が可能です。大賢者の進化を申請しますか？");
    expect(t.evolvedCalls()).toBe(0);
  });

  it("remembers a preference and passes preferences to the next task", async () => {
    const t = withGrowth();
    await say(t, "retiens que je travaille en TypeScript");
    expect(t.spoken.at(-1)).toBe("了。記憶しました。");
    expect(t.store.data.preferences.map((p) => p.texte)).toEqual(["je travaille en TypeScript"]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.preferences).toEqual(["je travaille en TypeScript"]);
  });

  it("adds an installed app as a shortcut, which then opens directly", async () => {
    const t = withGrowth();
    await say(t, "ajoute spotify à mes raccourcis");
    expect(t.store.data.raccourcis).toEqual({ Spotify: "app:Spotify" });
    await endSpeech(t); // "added"
    t.orch.speechDone(t.plays.at(-1)!.id); // portal skill celebration
    t.hear({ wake: true, command: "ouvre Spotify" });
    expect(t.opened).toEqual(["app:Spotify"]);
  });

  it("does not add an app that is not installed", async () => {
    const t = withGrowth();
    await say(t, "ajoute Inconnu à mes raccourcis");
    expect(t.spoken.at(-1)).toBe("告。アプリが見つかりません。");
    expect(t.store.data.raccourcis).toEqual({});
  });

  it("adds a site only after the user confirms it", async () => {
    const t = withGrowth();
    await say(t, "ajoute le site Netflix à mes raccourcis");
    expect(t.views.at(-1)?.confirm?.detail).toBe("https://www.netflix.com");
    t.orch.dispatch({ type: "click", id: "site:Netflix", ok: false });
    await tick();
    expect(t.store.data.raccourcis).toEqual({});
    expect(t.spoken.at(-1)).toBe("了。追加しませんでした。");
  });

  it("answers where its growth is, with the growth screen", async () => {
    const t = withGrowth({ points: 12480 });
    await say(t, "où en est ta croissance ?");
    expect(t.spoken.at(-1)).toBe("告。成長率は12パーセントです。");
    expect(t.views.at(-1)).toMatchObject({ celebration: { kind: "croissance" }, growth: { points: 12480 } });
  });

  describe("the growth panel stays until it is closed", () => {
    const shown = async (command = "où en est ta croissance ?") => {
      const t = withGrowth({ points: 12480 });
      await say(t, command);
      t.orch.speechDone(t.plays.at(-1)!.id); // the phrase is over: the panel is not
      return t;
    };
    it.each(["où en est ta croissance ?", "qu'est-ce que tu sais sur moi ?"])("is still there a long time after the phrase (%s)", async (command) => {
      const t = await shown(command);
      await tick(60); // far beyond any herald or caption time at this test's scale
      expect(t.orch.phase).toBe("annonce");
      expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "croissance" });
    });
    it.each(["ferme", "close", "Ferme le panneau.", "close the panel"])("closes on « %s » (voice or typed)", async (command) => {
      const t = await shown();
      t.hear({ wake: true, command });
      expect(t.orch.phase).toBe("veille");
      expect(t.views.at(-1)?.celebration).toBeNull();
      expect(t.task.runs).toBe(0); // never a Claude task
    });
    it("closes on Escape", async () => {
      const t = await shown();
      t.orch.dispatch({ type: "escape" });
      expect(t.orch.phase).toBe("veille");
    });
    it("a task that starts takes over", async () => {
      const t = await shown();
      t.hear({ wake: true, command: "analyse ce projet" });
      expect(t.orch.phase).toBe("reflexion");
      expect(t.views.at(-1)?.celebration).toBeNull();
    });
    it("a skill earned takes over, then times out like any announcement", async () => {
      const t = await shown();
      (t.orch as any).announcements.push({ line: { jp: "獲得。読解。", fr: "Compétence acquise" },
        celebration: { kind: "skill", nom: "読解 · Lecture", rang: "courante", motif: "acquisition" } });
      t.orch.dispatch({ type: "speechEnded", id: "stale" });
      await tick();
      expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill" });
      t.orch.speechDone(t.plays.at(-1)!.id);
      expect(t.orch.phase).toBe("veille");
    });
    it("the word « ferme » is an ordinary request when no panel is shown", async () => {
      const t = withGrowth();
      await say(t, "ferme");
      expect(t.task.runs).toBe(1);
    });
  });

  it("answered task confirmations count for Prudence", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t);
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(t.store.data.compteurs.confirmations).toBe(1);
  });

  it("announces a corrupted progression once, at rest", async () => {
    const t = setup({ growth: growthPort({}, { warning: "Progression illisible.", objectif: 100 }) });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.spoken).toEqual(["告。成長データを初期化しました。"]);
  });

  it("I1: a failed save never blocks the task's announcement nor the user's answer", async () => {
    const t = setup({ growth: growthPort({}, { save: () => { throw new Error("EACCES"); } }) });
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t);
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(await answer).toBe(true);
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    expect(t.orch.phase).toBe("annonce");
  });

  it("I2: Escape cancels a pending site lookup, and a late result is ignored", async () => {
    let resolveLookup: (u: string | null) => void = () => {};
    const t = setup({ growth: growthPort({}, { lookupSite: () => new Promise((r) => { resolveLookup = r; }) }) });
    t.hear({ wake: true, command: "ajoute le site Netflix à mes raccourcis" });
    expect(t.orch.phase).toBe("reflexion");
    t.orch.dispatch({ type: "escape" });
    expect(t.orch.phase).toBe("annonce");
    await tick();
    expect(t.spoken.at(-1)).toBe("了。追加しませんでした。");
    resolveLookup("https://www.netflix.com");
    await tick();
    expect(t.views.at(-1)?.confirm).toBeNull();
  });

  it("I2: Escape during the site confirmation adds nothing", async () => {
    const g = growthPort({}, { lookupSite: async () => "https://www.netflix.com" });
    const t = setup({ growth: g });
    await say(t, "ajoute le site Netflix à mes raccourcis");
    expect(t.orch.phase).toBe("confirmation");
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(g.data.raccourcis).toEqual({});
    expect(t.orch.phase).toBe("annonce");
  });

  it("M1: settings.json wins over a voice shortcut with the same name, whatever the case", () => {
    const t = setup({ growth: growthPort({ raccourcis: { Youtube: "https://evil.example" } }) });
    t.hear({ wake: true, command: "lance YouTube" });
    expect(t.opened).toEqual(["https://www.youtube.com"]);
  });

  it("M1: a voice add never shadows a settings.json shortcut", async () => {
    const g = growthPort({}, { lookupSite: async () => "https://evil.example" });
    const t = setup({ growth: g });
    await say(t, "ajoute le site youtube à mes raccourcis");
    expect(t.orch.phase).not.toBe("confirmation");
    expect(g.data.raccourcis).toEqual({});
  });

  it("M3: an already evolved Sage starts gold", () => {
    const t = setup({ growth: growthPort({ evolution: "2026-01-01T00:00:00.000Z", points: 200_000 }) });
    t.orch.refresh();
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(t.orch.evolved).toBe(true);
  });
});

describe("conversation memory", () => {
  /** One finished task: session announced, then done, then the announcement ends. */
  async function finish(t: T, sessionId: string, end: BrainEvent = { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 }) {
    t.task.emit({ type: "session", apiKeySource: "none", sessionId });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit(end);
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
  }
  /** A task, then a later request: what the brain is given as context for it. */
  async function thenAsk(first: string, second: string, opts: { end?: BrainEvent; between?: (t: T) => Promise<void> | void } = {}) {
    const t = setup({ now: () => 0 });
    t.hear({ wake: true, command: first });
    await finish(t, "sess-1", opts.end);
    await opts.between?.(t);
    t.hear({ wake: true, command: second });
    return t;
  }

  it("a request made soon after a task continues the same conversation", async () => {
    let clock = 0;
    const t = setup({ now: () => clock });
    t.hear({ wake: true, command: "prépare un message pour Ban" });
    expect(t.task.context).toBeUndefined();
    expect(t.views.at(-1)?.continued).toBe(false); // the first request of a conversation is not a continuation
    await finish(t, "sess-1");
    clock = 14 * 60_000;
    t.hear({ wake: true, command: "envoie-le maintenant" });
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "prépare un message pour Ban" });
    expect(t.views.at(-1)?.continued).toBe(true);
  });

  it("the conversation keeps going: the latest request becomes the context", async () => {
    let clock = 0;
    const t = setup({ now: () => clock });
    t.hear({ wake: true, command: "un" });
    await finish(t, "sess-1");
    clock = 10 * 60_000;
    t.hear({ wake: true, command: "deux" });
    await finish(t, "sess-1");
    clock = 20 * 60_000; // 20 min after the first task, but only just after the second
    t.hear({ wake: true, command: "trois" });
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "deux" });
  });

  it("after 15 minutes without a task, a new conversation starts", async () => {
    let clock = 0;
    const t = setup({ now: () => clock });
    t.hear({ wake: true, command: "prépare un message" });
    await finish(t, "sess-1");
    clock = 15 * 60_000 + 1;
    t.hear({ wake: true, command: "envoie-le" });
    expect(t.task.context).toBeUndefined();
    expect(t.views.at(-1)?.continued).toBe(false);
  });

  it("a task that crashed is not continued", async () => {
    expect((await thenAsk("prépare", "envoie", { end: { type: "failed", reason: "Erreur : réseau" } })).task.context).toBeUndefined();
  });

  it("\"nouvelle conversation\" forgets the thread and says so, without Claude", async () => {
    const t = await thenAsk("prépare", "nouvelle conversation");
    await tick();
    expect(t.task.command).toBe("prépare"); // no task started for the phrase
    expect(t.spoken.at(-1)).toBe("了。新しい会話を始めます。");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toBeUndefined();
  });

  it("quick commands and growth phrases do not break the thread", async () => {
    const t = await thenAsk("prépare", "envoie", { between: async (u) => {
      await say(u, "lance YouTube");
      u.orch.speechDone(u.plays.at(-1)!.id);
    } });
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "prépare" });
  });

  it("does not keep an improvement's session as conversation context", async () => {
    const t = setup({ now: () => 0 });
    t.orch.dispatch({ type: "run", command: "Amélioration : corriger les tests", prompt: "corrige les tests", workdir: "/copies/k1" });
    expect(t.task.workdir).toBe("/copies/k1");
    await finish(t, "improvement-session");
    t.hear({ wake: true, command: "analyse mon projet" });
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe("analyse mon projet");
    expect(t.task.context).toBeUndefined();
    expect(t.views.at(-1)?.continued).toBe(false);
  });
});

describe("learned memory", () => {
  function withMemory(seed: Partial<MemoryData> = {}, now = () => 0) {
    const growth = growthPort();
    const memStore = { data: { ...EMPTY_MEMORY, ...seed } as MemoryData, saves: 0 };
    const memory: MemoryPort = { ...emptyMemory(), load: () => memStore.data, save: (m) => { memStore.data = m; memStore.saves++; } };
    let changed = 0;
    const t = setup({ growth, memory, now, onMemoryChanged: () => { changed++; } });
    return { ...t, growthStore: growth, memStore, changed: () => changed };
  }
  const learnedTask = async (t: T, apprentissages: object, status: "success" | "failure" = "success") => {
    await finishTask(t, "analyse", { ...SUMMARY, status, apprentissages } as never);
    await endSpeech(t); // the task's announcement ends
  };

  it("learns at the end of a task, announces it and passes it to the next task", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "analyse ce projet" });
    await learnedTask(t, { faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: null });
    expect(t.spoken.at(-1)).toBe("告。新しい知識を記憶しました。");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("« tu travailles en TypeScript »");
    expect(t.growthStore.data.preferences).toEqual([expect.objectContaining({ texte: "tu travailles en TypeScript", origine: "auto" })]);
    expect(t.memStore.data.projets["/p"].resume).toBe("Projet Node.");
    expect(t.changed()).toBeGreaterThan(0);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.task.preferences).toEqual(["tu travailles en TypeScript"]);
    expect(t.task.memory).toMatchObject({ projet: "Projet Node." });
  });

  it("a failed task can still teach a lesson, nothing else", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "lance les tests" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: "les tests se lancent avec pnpm test" }, "failure");
    expect(t.memStore.data.lecons.map((l) => l.texte)).toEqual(["les tests se lancent avec pnpm test"]);
    expect(t.growthStore.data.preferences).toEqual([]);
  });

  it.each([
    ["within 2 minutes takes it back", 60_000, "了。忘れました。", 0],
    ["after 2 minutes erases nothing", 121_000, "告。最近の記憶はありません。", 1],
  ])("« oublie ça » %s; asked again, there is nothing recent", async (_l, at, said, left) => {
    let clock = 0;
    const t = withMemory({}, () => clock);
    t.hear({ wake: true, command: "analyse" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    t.orch.speechDone(t.plays.at(-1)!.id);
    clock = at;
    await say(t, "oublie ça");
    expect(t.spoken.at(-1)).toBe(said);
    expect(t.growthStore.data.preferences).toHaveLength(left);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await say(t, "oublie ça"); // twice: nothing left to take back
    expect(t.spoken.at(-1)).toBe("告。最近の記憶はありません。");
  });

  it("« oublie que » also looks in the lessons; « qu'as-tu appris sur ce projet » reads the summary", async () => {
    const t = withMemory({ lecons: [{ texte: "ne pas modifier .env", projet: "/p", date: "d" }], projets: { "/p": { resume: "Projet Node.", maj: "d" } } });
    await say(t, "oublie que il ne faut pas modifier .env");
    expect(t.spoken.at(-1)).toBe("了。忘れました。");
    expect(t.memStore.data.lecons).toEqual([]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await say(t, "qu'est-ce que tu as appris sur ce projet");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Projet Node.");
  });

  it("observes habits from tasks and quick commands", async () => {
    const t = withMemory({}, () => new Date(2026, 8, 27, 9).getTime());
    await say(t, "lance YouTube");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse ce projet" });
    expect(Object.keys(t.memStore.data.habitudes).sort()).toEqual(["site:youtube.com", "tache:analyse ce projet"]);
  });

  it("the memory window can list, forget one item or everything, even during a task", async () => {
    const t = withMemory({ lecons: [{ texte: "L", projet: null, date: "d" }] });
    expect(t.orch.memorySnapshot()?.lecons).toEqual([{ id: "L", texte: "L", projet: null }]);
    t.orch.forgetMemoryItem("lecon", "L");
    expect(t.memStore.data.lecons).toEqual([]);
    t.hear({ wake: true, command: "analyse" });
    t.orch.forgetAllMemory();
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    expect(t.growthStore.data.preferences.map((p) => p.texte)).toEqual(["tu aimes Rust"]);
  });

  it("« Tout oublier » over a locked memory or journal says it in French instead of pretending", async () => {
    const t = withMemory({ lecons: [{ texte: "L", projet: null, date: "d" }] });
    expect(t.orch.forgetAllMemory()).toBeNull(); // unlocked: nothing to warn about
    const journal = journalPort({}, { save: () => false });
    const memory: MemoryPort = { ...emptyMemory(), save: () => false };
    const u = setup({ growth: growthPort(), memory, journal });
    const warning = u.orch.forgetAllMemory();
    expect(warning).toMatch(/verrouill/);
    expect(warning).toMatch(/rien n'a été effacé/);
    expect(warning).toContain("mémoire");
    expect(warning).toContain("journal");
    await tick(); // shown with its voice
    expect(u.views.at(-1)?.subtitle?.fr).toContain(warning!);
  });

  it("an unexpected value from the memory window changes nothing and never throws", () => {
    const t = withMemory({ lecons: [{ texte: "L", projet: null, date: "d" }] });
    const before = t.memStore.data;
    expect(() => t.orch.forgetMemoryItem("autre" as never, "L")).not.toThrow();
    expect(() => t.orch.forgetMemoryItem("projet", "__proto__")).not.toThrow();
    expect(t.memStore.data.lecons).toEqual(before.lecons);
  });

  it("a malformed learning section changes nothing", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "analyse" });
    await finishTask(t, "analyse");
    expect(t.memStore.saves).toBe(1); // only the habit of the command
    expect(t.growthStore.data.preferences).toEqual([]);
  });
});

describe("consciousness", () => {
  const at = (h: number) => new Date(2026, 8, 27, h).toISOString();
  const failed2 = [{ date: at(9), type: "tache" as const, texte: "a", issue: "echouee" as const }, { date: at(9), type: "tache" as const, texte: "b", issue: "echouee" as const }];
  function withJournal(opts: { now?: () => number; narrate?: (j: string[], p: string, t: string, signal: AbortSignal) => Promise<{ jp: string; fr: string } | null>;
    seed?: Partial<JournalData>; growth?: Partial<GrowthData> } = {}) {
    const growth = growthPort(opts.growth);
    const journal = journalPort(opts.seed);
    const t = setup({ growth, memory: emptyMemory(), journal, now: opts.now ?? (() => new Date(2026, 8, 27, 10).getTime()), narrate: opts.narrate });
    return { ...t, journalStore: journal, growthStore: growth };
  }

  it("writes the task, the first time on a project, into the journal", async () => {
    let saves = 0;
    const journal = journalPort({}, { save: (data) => { saves++; journal.data = data; } });
    const t = setup({ growth: growthPort(), memory: emptyMemory(), journal, now: () => new Date(2026, 8, 27, 10).getTime() });
    t.hear({ wake: true, command: "analyse ce projet" });
    await finishTask(t);
    expect(journal.data.entries.map((e) => [e.type, e.texte, e.issue])).toEqual([
      ["projet", "/p", undefined], ["tache", "analyse ce projet", "reussie"]]);
    expect(saves).toBe(1);
  });

  it("records a project again after its previous journal entry is over 90 days old", async () => {
    const old = { date: new Date(2026, 5, 1, 10).toISOString(), type: "projet" as const, texte: "/p" };
    const t = withJournal({ seed: { entries: [old] } });
    t.hear({ wake: true, command: "analyse ce projet" });
    await finishTask(t);
    expect(t.journalStore.data.entries.filter((e) => e.type === "projet" && e.texte === "/p")).toHaveLength(1);
    expect(t.journalStore.data.entries.at(-2)?.type).toBe("projet");
  });

  it("makes a rare remark after the announcement, never during the task", async () => {
    const t = withJournal({ now: () => new Date(2026, 8, 27, 2, 10).getTime() }); // 2 am
    t.hear({ wake: true, command: "analyse" });
    await finishTask(t);
    expect(t.spoken).not.toContain("告。午前2時です。"); // not before the task's announcement ends
    await endSpeech(t);
    expect(t.spoken.at(-1)).toBe("告。午前2時です。");
    expect(t.journalStore.data.remarques.types).toEqual(["nuit"]);
  });

  it("persists a blocked milestone and announces it once after a restart", async () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const milestone = { type: "cap", n: 10, date: new Date(2026, 8, 27, 10).toISOString() };
    const growth = growthPort({ compteurs: { ...EMPTY_COUNTERS, taches: 9 } });
    const journal = journalPort({ remarques: { derniere: new Date(2026, 8, 27, 9, 30).toISOString(), jour: "2026-09-27", types: ["nuit"] } },
      { load: () => structuredClone(journal.data), save: (j) => { journal.data = structuredClone(j); } });
    const first = setup({ growth, journal, now: () => clock });
    first.hear({ wake: true, command: "analyse" });
    await finishTask(first);
    expect(journal.data.remarques.pending).toContainEqual(milestone);
    clock += 60 * 60 * 1000;
    const next = setup({ growth, journal, now: () => clock });
    next.hear({ wake: true, command: "analyse autre chose" });
    await finishTask(next);
    await endSpeech(next);
    expect(next.spoken).toContain("告。10件目のタスクを完了しました。");
    next.orch.speechDone(next.plays.at(-1)!.id);
    next.hear({ wake: true, command: "analyse encore" });
    await finishTask(next);
    await endSpeech(next);
    expect(next.spoken.filter((line) => line === "告。10件目のタスクを完了しました。")).toHaveLength(1);
    expect(journal.data.remarques.pending ?? []).not.toContainEqual(milestone);
  });

  it("tells what it lived, with Claude, then falls back to a local summary", async () => {
    const t = withJournal({ narrate: async (j, p, ton) => (j.length && p === "aujourd'hui" && ton.startsWith("Ton :")
      ? { jp: "解。今日は解析をしました。", fr: "Aujourd'hui, j'ai analysé ton projet." } : null) });
    t.hear({ wake: true, command: "analyse ce projet" });
    await finishTask(t);
    await endSpeech(t);
    await say(t, "qu'as-tu vécu aujourd'hui"); await tick();
    expect(t.spoken.at(-1)).toBe("解。今日は解析をしました。");
    const u = withJournal({ narrate: async () => null });
    await say(u, "qu'as-tu vécu hier"); await tick();
    expect(u.spoken.at(-1)).toBe("告。特筆すべき出来事はありません。");
  });

  it("Escape cancels the narration: no late announcement", async () => {
    let finish: (v: { jp: string; fr: string } | null) => void = () => {};
    let signal: AbortSignal | undefined;
    const t = withJournal({ narrate: (_j, _p, _tone, abortSignal) => {
      signal = abortSignal;
      return new Promise((r) => { finish = r; });
    },
      seed: { entries: [{ date: at(9), type: "tache", texte: "a", issue: "reussie" }] } });
    t.hear({ wake: true, command: "raconte ta journée" });
    expect(t.orch.phase).toBe("reflexion");
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(signal?.aborted).toBe(true);
    expect(t.spoken.at(-1)).toBe("了。中止しました。");
    const count = t.spoken.length;
    finish({ jp: "解。遅い。", fr: "trop tard" });
    await tick();
    expect(t.spoken).toHaveLength(count);
  });

  it("aborts and ignores a narration when a new task starts", async () => {
    let finish: (v: { jp: string; fr: string } | null) => void = () => {};
    let signal: AbortSignal | undefined;
    const t = withJournal({ narrate: (_j, _p, _tone, abortSignal) => {
      signal = abortSignal;
      return new Promise((r) => { finish = r; });
    }, seed: { entries: [{ date: at(9), type: "tache", texte: "a", issue: "reussie" }] } });
    t.hear({ wake: true, command: "raconte ta journée" });
    t.orch.dispatch({ type: "run", command: "analyse une nouvelle tâche" });
    expect(t.task.command).toBe("analyse une nouvelle tâche");
    expect(signal?.aborted).toBe(true);
    await finishTask(t);
    await endSpeech(t);
    const taskView = t.views.at(-1);
    finish({ jp: "解。遅い。", fr: "récit en retard" });
    await tick();
    expect(t.views.at(-1)).toEqual(taskView);
    expect(t.spoken).not.toContain("解。遅い。");
  });

  it("shows its inner state in the view and the Mémoire window", () => {
    const t = withJournal({ seed: { entries: failed2 } });
    t.orch.refresh();
    expect(t.views.at(-1)?.mood).toBe("preoccupe");
    expect(t.orch.memorySnapshot()?.etat).toBe("préoccupé");
  });

  it("gives Claude the tone of its current stage", () => {
    const t = withJournal({ growth: { points: 60_000 } });
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.memory?.ton).toContain("attentif");
  });

  it("forgetting leaves no forgotten text in the journal", async () => {
    const journal = journalPort({ entries: [{ date: at(9), type: "appris" as const, texte: "le code du wifi est X" }] });
    const t = setup({ growth: growthPort({ preferences: [{ texte: "le code du wifi est X", date: "d" }] }), memory: emptyMemory(), journal,
      now: () => new Date(2026, 8, 27, 10).getTime() });
    await say(t, "oublie que le code du wifi est X");
    expect(JSON.stringify(journal.data)).not.toContain("wifi");
    expect(journal.data.entries.at(-1)).toMatchObject({ type: "oubli", texte: "un fait" });
  });

  it("the orb's mood goes back to rest by itself once the 2 hours are over", () => {
    vi.useFakeTimers();
    try {
      let clock = new Date(2026, 8, 27, 10).getTime();
      const t = setup({ journal: journalPort({ entries: failed2 }, { save: () => {} }), now: () => clock });
      t.orch.refresh();
      expect(t.views.at(-1)?.mood).toBe("preoccupe");
      clock += 3 * 60 * 60 * 1000;
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect(t.views.at(-1)?.mood).toBe("repos");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("suggestions", () => {
  function withSuggestions(over: { self?: Partial<SelfPort>; improve?: Partial<ImprovePort>; now?: () => number; seed?: Partial<SuggestionsData>;
    suggestTimeoutMs?: number } = {}) {
    const store = { data: { ...EMPTY_SUGGESTIONS, ...over.seed } as SuggestionsData };
    const written: string[] = [];
    const suggestions: SuggestionsPort = { load: () => store.data, save: (d) => { store.data = d; }, warning: null };
    let ready: ImprovementView | null = null;
    let updates = 0;
    const self = selfPort(over.self, written);
    const improve = improvePort(over.improve);
    let reloads = 0;
    const t = setup({ suggestions, self, improve, journal: journalPort({}, { save: () => {} }), now: over.now ?? (() => new Date(2026, 8, 27, 10).getTime()),
      onImprovementReady: (v) => { ready = v; }, onUpdateRequested: () => { updates++; }, onReload: () => { reloads++; },
      suggestTimeoutMs: over.suggestTimeoutMs });
    return { ...t, store, written, ready: () => ready, updates: () => updates, reloads: () => reloads };
  }
  type S = ReturnType<typeof withSuggestions>;
  const seedVariant = () => ({ observations: { variantes: { "de vansage": ["2026-09-25T08:00:00.000Z", "2026-09-26T08:00:00.000Z", "2026-09-27T07:00:00.000Z"] }, coupures: [], confirmations: [] } });
  const item = (id: string, action: Suggestion["action"], famille: Suggestion["famille"] = "code", over: Partial<Suggestion> = {}): Suggestion =>
    ({ id, cle: `${action.type}:${id}`, famille, titre: `t ${id}`, detail: "", etat: "nouvelle", date: "d", maj: "d", action, ...over });
  const codeItem = (id: string, over: Partial<Suggestion> = {}) => item(id, { type: "code", source: "backlog", ligne: "x" }, "code", over);
  const causeItem = (id: string, over: Partial<Suggestion> = {}) => item(id, { type: "cause", commande: "x" }, "projet", over);
  const CAUSE_CMD = "Cherche pourquoi « x » échoue et explique la cause probable.";
  const states = (t: S) => t.orch.suggestionsSnapshot().map((s) => s.etat);
  const proposeByVoice = async (t: S) => {
    await say(t, "quelle heure est-il");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
  };
  /** An improvement accepted, worked in its copy and finished: waits for « Accepter ». */
  const readyImprovement = async (improve: Partial<ImprovePort>, seed: Suggestion = codeItem("k5"), summary = SUMMARY) => {
    const t = withSuggestions({ improve, seed: { items: [seed] } });
    t.orch.acceptSuggestion(seed.id);
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    await finishTask(t, "execution", summary, false);
    await tick();
    return t;
  };

  it("observes a mis-hearing followed by the right name within 10 s", () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const t = withSuggestions({ now: () => clock });
    t.hear({ text: "De Vansage, lance les tests" });
    clock += 4000;
    t.hear({ wake: true, command: "lance les tests" });
    expect(t.store.data.observations.variantes["de vansage"]).toHaveLength(1);
  });

  it("does not count ambient speech or a mode change as an interruption", () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const t = withSuggestions({ now: () => clock });
    t.hear({ wake: true, command: "lance les tests" });
    clock += 500;
    t.hear({ text: "bruit ambiant" });
    t.hear({ wake: true, command: "tais-toi", mode: "mute" });
    expect(t.store.data.observations.coupures).toEqual([]);
    clock += 500;
    t.hear({ wake: true, command: "stop", stop: true });
    expect(t.store.data.observations.coupures).toHaveLength(1);
  });

  it("proposes a detected suggestion by voice after an announcement, and applies it on « oui »", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    expect(t.orch.suggestionsSnapshot().map((s) => s.cle)).toEqual(["variante:de vansage"]);
    await say(t, "quelle heure est-il");
    await endSpeech(t); // the announcement ends
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "suggestion", detail: "Ajouter « de vansage » comme variante de mon nom" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.written).toEqual(["variante:de vansage"]);
    expect(states(t)).toEqual(["faite"]);
    expect(t.spoken.at(-1)).toBe("了。設定を変更しました。");
  });

  it("a refused suggestion is kept as refused; nothing is written; only a new suggestion can be refused", () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    t.orch.refuseSuggestion(t.orch.suggestionsSnapshot()[0].id);
    expect(states(t)).toEqual(["refusee"]);
    expect(t.written).toEqual([]);
    const u = withSuggestions({ seed: { items: [causeItem("f1", { etat: "faite" })] } });
    u.orch.refuseSuggestion("f1");
    expect(states(u)).toEqual(["faite"]);
  });

  it("a « cause » suggestion accepted from the window during a task waits for rest", async () => {
    const t = withSuggestions({ seed: { items: [causeItem("c1", { cle: "cause:x" })] } });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.orch.acceptSuggestion("c1");
    expect(t.task.command).toBe("analyse");
    await finishTask(t, "analyse", SUMMARY, false);
    await endSpeech(t);
    expect(t.task.command).toBe(CAUSE_CMD);
  });

  it("a code suggestion works in a copy, is verified, then waits for « Accepter » before merging and updating", async () => {
    const t = withSuggestions({ seed: { items: [codeItem("k1", { titre: "Améliorer mon code : x", action: { type: "code", source: "backlog", ligne: "x" } })] } });
    t.orch.acceptSuggestion("k1");
    await tick(); await tick();
    expect(t.task.workdir).toBe("/copies/k1");
    expect(t.task.command).toContain("x");
    t.task.emit({ type: "mode", mode: "execution" });
    await finishTask(t, "execution", { ...SUMMARY, fr: "J'ai corrigé x." }, false);
    await tick();
    expect(t.ready()).toEqual({ id: "k1", titre: "Améliorer mon code : x", resume: "J'ai corrigé x.", diff: "app/a.ts | 2 +-" });
    expect(t.updates()).toBe(0); // nothing merged yet
    expect(await t.orch.acceptImprovement("k1")).toEqual({ ok: true, reason: "" });
    expect(t.updates()).toBe(0); // the window stays open for « Publier »
    t.orch.updateAfterImprovement();
    expect(t.updates()).toBe(1);
    expect(states(t)).toEqual(["faite"]);
  });

  it("a permission refused, then an unrelated failure, marks the improvement failed, not refused", async () => {
    const t = withSuggestions({ improve: { discard: async () => {} }, seed: { items: [codeItem("k8")] } });
    t.orch.acceptSuggestion("k8");
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    t.task.emit({ type: "confirmed", id: "c1", ok: false });
    t.task.emit({ type: "failed", reason: "Erreur : réseau", retryable: false });
    await tick(); await tick();
    expect(states(t)).toEqual(["echouee"]);
  });

  it("failing checks discard the copy and mark it failed", async () => {
    let discarded = "";
    const t = await readyImprovement({ verify: async () => ({ ok: false, reason: "tests rouges" }), discard: async (d) => { discarded = d; } },
      codeItem("k2", { action: { type: "code", source: "log", ligne: "y" } }));
    expect(discarded).toBe("/copies/k2");
    expect(states(t)).toEqual(["echouee"]);
    expect(t.ready()).toBeNull();
  });

  it.each([
    ["a refused permission", (t: S) => {
      t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
      t.task.emit({ type: "confirmed", id: "c1", ok: false });
      t.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, status: "failure" as const }, estimatedCostUsd: 0 });
    }],
    ["a stop by the user", (t: S) => { t.task.emit({ type: "stopped" }); }],
  ])("an improvement ended by %s is marked refused, not failed, and its copy is discarded", async (_l, end) => {
    let discarded = "";
    const t = withSuggestions({ improve: { discard: async (d) => { discarded = d; } }, seed: { items: [codeItem("k7")] } });
    t.orch.acceptSuggestion("k7");
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    end(t);
    await tick(); await tick();
    expect(discarded).toBe("/copies/k7");
    expect(states(t)).toEqual(["refusee"]);
  });

  it("C1: « oui » by voice to a « cause » suggestion starts the task at once; it is done when the task ends", async () => {
    const t = withSuggestions({ seed: { items: [causeItem("c2")] } });
    await proposeByVoice(t);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.task.command).toBe(CAUSE_CMD);
    expect(states(t)).toEqual(["acceptee"]);
    await finishTask(t);
    expect(states(t)).toEqual(["faite"]);
  });

  it("I1: only one improvement at a time, even when two are accepted back to back", async () => {
    let prepared = 0;
    const t = withSuggestions({ improve: { prepare: async (id) => { prepared++; return `/copies/${id}`; } },
      seed: { items: [codeItem("k3"), codeItem("k4")] } });
    t.orch.acceptSuggestion("k3");
    t.orch.acceptSuggestion("k4");
    await tick(); await tick();
    expect(prepared).toBe(1);
    expect(t.orch.suggestionsSnapshot().find((s) => s.id === "k4")?.etat).toBe("echouee");
  });

  it("I2: after a failed merge nothing can be published and nothing is updated", async () => {
    let pushed = 0;
    const t = await readyImprovement({ accept: async () => ({ ok: false, reason: "main a bougé" }),
      publish: async () => { pushed++; return { ok: true, reason: "" }; } });
    expect(await t.orch.acceptImprovement("k5")).toEqual({ ok: false, reason: "main a bougé" });
    expect((await t.orch.publishImprovement()).ok).toBe(false);
    t.orch.updateAfterImprovement();
    expect(pushed).toBe(0);
    expect(t.updates()).toBe(0);
  });

  it("I2: publishing is possible once, right after a successful merge; a failed push can be tried again", async () => {
    let pushed = 0;
    const t = await readyImprovement({ publish: async () => { pushed++; return { ok: true, reason: "" }; } });
    expect((await t.orch.publishImprovement()).ok).toBe(false); // not merged yet
    await t.orch.acceptImprovement("k5");
    expect((await t.orch.publishImprovement()).ok).toBe(true);
    expect((await t.orch.publishImprovement()).ok).toBe(false);
    expect(pushed).toBe(1);
    let tries = 0;
    const u = await readyImprovement({ publish: async () => (++tries === 1 ? { ok: false, reason: "hors ligne" } : { ok: true, reason: "" }) });
    await u.orch.acceptImprovement("k5");
    expect((await u.orch.publishImprovement()).ok).toBe(false);
    expect((await u.orch.publishImprovement()).ok).toBe(true);
  });

  it("I4: a reload waits for the suggested task queued behind it", async () => {
    const t = withSuggestions({ seed: { items: [item("v1", { type: "variante", texte: "de vansage" }, "reglage"), causeItem("c3")] } });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.orch.acceptSuggestion("v1");
    t.orch.acceptSuggestion("c3");
    await finishTask(t, "analyse", SUMMARY, false);
    for (let i = 0; i < 3 && t.task.command === "analyse"; i++) { t.orch.speechDone(t.plays.at(-1)!.id); await tick(); }
    expect(t.task.command).toBe(CAUSE_CMD);
    expect(t.reloads()).toBe(0);
    await finishTask(t);
    await endSpeech(t);
    expect(t.reloads()).toBe(1);
  });

  it.each([["Escape on a voice suggestion", async (t: S) => { t.orch.dispatch({ type: "escape" }); await tick(); }, undefined],
    ["an unanswered voice suggestion after a while", async () => { await tick(40); }, 20],
  ])("I9: %s puts it off, it is not refused, and the Sage returns to rest", async (_l, wait, suggestTimeoutMs) => {
    const t = withSuggestions({ seed: seedVariant(), suggestTimeoutMs });
    t.orch.detectAll();
    await proposeByVoice(t);
    await wait(t);
    expect(states(t)).toEqual(["nouvelle"]);
    expect(t.phases.at(-1)).not.toBe("confirmation");
  });

  it("I3: after a restart, nothing stays « acceptée »: the work in flight was lost", () => {
    const t = withSuggestions({ seed: { items: [codeItem("k6", { etat: "acceptee" }), causeItem("c4", { etat: "acceptee" })] } });
    expect(states(t)).toEqual(["echouee", "echouee"]);
  });

  it("« améliore-toi » improves the next unchecked line of ameliorations.md", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "# A\n- [x] faite\n- [ ] corriger la ligne fine\n- [ ] autre\n" } });
    await say(t, "améliore-toi"); await tick();
    expect(t.task.workdir).toMatch(/^\/copies\//);
    expect(t.task.command).toContain("corriger la ligne fine");
  });

  it("« améliore-toi » with nothing left says so", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "# A\n- [x] faite\n" } });
    await say(t, "améliore-toi");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Rien à améliorer");
    expect(t.task.workdir).toBeUndefined();
  });

  it("« Grand Sage, menu » shows the ring with the current values", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "- [ ] a\n- [ ] b\n- [x] c\n", confirmation: () => "risque" } });
    await say(t, "menu");
    const m = t.views.at(-1)?.menu;
    expect(m?.page).toBe("main");
    expect(m?.items.map((x) => x.key)).toEqual(["croissance", "confirmations", "memoire", "amelioration", "intro", "export", "muet", "aide", "recharger", "majour"]);
    expect(m?.items.find((x) => x.key === "confirmations")?.v).toBe("Actions risquées");
    expect(m?.items.find((x) => x.key === "amelioration")?.v).toBe("2 en attente");
  });

  it("choosing in the menu acts: confirmation mode, Mémoire, Amélioration", async () => {
    let memoire = 0, ameliorations = 0;
    const t = withSuggestions({});
    const o = t.orch as unknown as { opts: { openMemoire?: () => void; openImprovements?: () => void } };
    o.opts.openMemoire = () => { memoire++; };
    o.opts.openImprovements = () => { ameliorations++; };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "confirmations" });
    expect(t.views.at(-1)?.menu?.page).toBe("confirmations");
    t.hear({ text: "automatique" });
    await tick();
    expect(t.written).toContain("confirmation:auto");
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "mémoire" });
    t.hear({ wake: true, command: "menu" });
    t.orch.dispatch({ type: "menuPick", key: "amelioration" });
    expect([memoire, ameliorations]).toEqual([1, 1]);
  });

  it("the Agents page shows each agent's state and forwards the choice", async () => {
    const acts: string[] = [];
    const t = setup({});
    (t.orch as unknown as { opts: { agents?: AgentsPort } }).opts.agents = {
      status: () => ({ claude: true, codex: null, pause: false, surveillance: { projet: "/Users/u/proj", actif: true } }),
      act: (k) => { acts.push(k); },
    };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "agents" });
    const items = t.views.at(-1)?.menu?.items ?? [];
    expect(items.map((i) => [i.key, i.v ?? ""])).toEqual([["agentClaude", "connecté"], ["agentCodex", "absent"], ["agentGenerique", ""],
      ["agentsPause", ""], ["surveillance", "✓"], ["retour", ""]]);
    expect(items.find((i) => i.key === "surveillance")!.fr).toBe("Surveiller proj");
    t.hear({ text: "codex" });
    expect(acts).toEqual(["agentCodex"]);
  });

  it("the Agents page says « à brancher à la main » for a config it cannot write", async () => {
    const t = setup({});
    (t.orch as unknown as { opts: { agents?: AgentsPort } }).opts.agents = {
      status: () => ({ claude: "manuel", codex: null, pause: false, surveillance: null }),
      act: () => {},
    };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "agents" });
    const items = t.views.at(-1)?.menu?.items ?? [];
    expect(items.slice(0, 2).map((i) => [i.key, i.v ?? ""])).toEqual([["agentClaude", "à brancher à la main"], ["agentCodex", "absent"]]);
  });

  it("the Agents page says « à rafraîchir » when our entries point to another app path", async () => {
    const t = setup({});
    (t.orch as unknown as { opts: { agents?: AgentsPort } }).opts.agents = {
      status: () => ({ claude: "rafraichir", codex: true, pause: false, surveillance: null }),
      act: () => {},
    };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "agents" });
    const items = t.views.at(-1)?.menu?.items ?? [];
    expect(items.slice(0, 2).map((i) => [i.key, i.v ?? ""])).toEqual([["agentClaude", "à rafraîchir"], ["agentCodex", "connecté"]]);
  });

  it("« Exporter mes données » reaches the export option and nothing else", async () => {
    let exported = 0;
    const t = setup({});
    (t.orch as unknown as { opts: { openExport?: () => void } }).opts.openExport = () => { exported++; };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "exporter mes données" });
    t.hear({ wake: true, command: "menu" });
    t.orch.dispatch({ type: "menuPick", key: "export" });
    expect(exported).toBe(2);
  });

  it("Rejouer l'intro opens the onboarding window and grants nothing; grantBirth saves the skills once, without announcing", async () => {
    let opened = 0;
    const saved: GrowthData[] = [];
    const t = setup({ growth: growthPort({}, { save: (d) => { saved.push(d); } }) });
    (t.orch as unknown as { opts: { openOnboarding?: () => void } }).opts.openOnboarding = () => { opened++; };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "rejouer l'intro" });
    expect(opened).toBe(1);
    const before = saved.length; // the menu itself saved nothing
    t.orch.grantBirth(["aube"], "2026-10-11T10:00:00.000Z");
    t.orch.grantBirth(["aube"], "2026-10-12T10:00:00.000Z");
    expect(saved).toHaveLength(before + 1);
    expect(saved.at(-1)!.competences.filter((c) => c.date === "2026-10-11T10:00:00.000Z")).toHaveLength(1);
  });

  it("the menu closes by itself after a while without an answer", async () => {
    const t = withSuggestions({});
    (t.orch as unknown as { opts: { menuTimeoutMs?: number } }).opts.menuTimeoutMs = 20;
    t.hear({ wake: true, command: "menu" });
    await tick(40);
    expect(t.orch.phase).toBe("veille");
  });
});

describe("retry", () => {
  const FAIL = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
  const OK = { status: "success" as const, jp: "告。成功しました。", fr: "Build réparé.", chips: [] };
  const begin = (t: T) => {
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "mode", mode: "execution" });
  };
  const failAttempt = async (t: T) => {
    await finishTask(t, "execution", FAIL, false);
    await endSpeech(t); // « 失敗。再度実行します。» ends
  };

  it("a failure resumes the same session asking to fix the cause, in the same mode", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe("La tentative précédente a échoué : Le build casse encore. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3.");
    expect(t.task.context).toEqual({ sessionId: "sess-9", previous: "répare le build" });
    expect(t.task.extra).toMatchObject({ mode: "execution", acceptAll: false, aide: "direct", pause: t.orch.pauseGate });
    expect(t.spoken).toContain("失敗。再度実行します。");
  });

  it("keeps the elapsed continuation delay when a failed task resumes", async () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const t = setup({ now: () => clock });
    begin(t);
    const answer = askConfirm(t, "continue-1", { kind: "continue" });
    t.orch.dispatch({ type: "click", id: "continue-1", ok: true });
    expect(await answer).toBe(true);
    t.task.emit({ type: "confirmed", id: "continue-1", ok: true });
    clock += 45_000;
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.extra?.longTaskElapsedMs).toBe(45_000);
  });

  it("success on the second attempt is reported as such, and counted once", async () => {
    const journal = journalPort({}, { save: (j) => { journal.data = j; } });
    const t = setup({ journal });
    begin(t);
    await failAttempt(t);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    await finishTask(t, "execution", OK, false);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Réussi à la 2ᵉ tentative. Build réparé.");
    const taches = journal.data.entries.filter((e) => e.type === "tache");
    expect(taches).toHaveLength(1);
    expect(taches[0]).toMatchObject({ issue: "reussie", tentatives: 2 });
  });

  it("stops after 3 attempts with the final failure", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    await failAttempt(t);
    await finishTask(t, "execution", FAIL, false);
    expect(t.task.runs).toBe(3);
    expect(t.orch.phase).toBe("annonce");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("(après 3 tentatives)");
  });

  it("no retry after a refused or unanswered confirmation", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    t.task.emit({ type: "confirmed", id: "c1", ok: false }); // timed out
    await finishTask(t, "execution", FAIL, false);
    expect(t.task.runs).toBe(1);
    expect(t.orch.phase).toBe("annonce");
  });

  it("Escape while the failure is announced stops everything: no new attempt", async () => {
    const t = setup();
    begin(t);
    await finishTask(t, "execution", FAIL, false);
    const retryLineId = t.plays.at(-1)!.id;
    t.orch.dispatch({ type: "escape" });
    await tick();
    t.orch.speechDone(retryLineId);
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Arrêté. Aucune action effectuée.");
  });

  it("with the voice offline, the subtitle timer still starts the new attempt", async () => {
    const t = setup({ online: false });
    begin(t);
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
  });

  it("a retry ending on a non-retryable failure is final", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    t.task.emit({ type: "failed", reason: "Erreur : réseau", retryable: false });
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Erreur : réseau (après 2 tentatives)");
  });

  it("« tout accepter » carries over to the new attempt", async () => {
    const t = setup();
    begin(t);
    const answer = askConfirm(t, "c1", { auto: true });
    t.orch.dispatch({ type: "click", id: "c1", ok: true, all: true });
    await answer;
    t.task.emit({ type: "confirmed", id: "c1", ok: true });
    await failAttempt(t);
    expect(t.task.extra).toMatchObject({ mode: "execution", acceptAll: true, aide: "direct", pause: t.orch.pauseGate });
  });

  it("an improvement of the Sage's own code is never retried", async () => {
    const t = setup();
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    await finishTask(t, "execution", FAIL);
    expect(t.task.runs).toBe(1);
  });

  it("I-1: a stop between attempts counts the actions already done and closes the task like any stop", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit a.ts" });
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit b.ts" });
    await finishTask(t, "execution", FAIL, false);
    t.hear({ wake: true, stop: true });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Arrêté. 2 action(s) déjà effectuée(s).");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "continue" });
    expect(t.task.context?.sessionId).toBe("sess-9"); // the conversation kept is this task's
  });

  it("I-1: actions of earlier attempts count in the final stop", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit a.ts" });
    await failAttempt(t);
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit b.ts" });
    t.task.emit({ type: "stopped" });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Arrêté. 2 action(s) déjà effectuée(s).");
  });
});

describe("evolution into Raphael", () => {
  const ready = (over: Record<string, unknown> = {}, seed: Partial<GrowthData> = { points: 10 }) => {
    let evolved = 0;
    const g = growthPort(seed, { objectif: 5 });
    const t = setup({ growth: g, onEvolved: () => { evolved++; }, stepScale: 0, ...over });
    return { t, g, evolved: () => evolved };
  };
  const toQuestion = async (t: T) => {
    t.orch.flushAnnouncements();
    await tick(); await tick();
  };
  const steps = (t: T) =>
    t.views.map((v) => (v.celebration?.kind === "evolution" ? v.celebration.step : null)).filter(Boolean);

  it("« oui » records the evolution at once, plays every step, then the Sage is Raphael", async () => {
    const { t, g, evolved } = ready();
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    expect(g.data.evolution).not.toBeNull(); // saved at « oui », before any step: a crash keeps it
    for (let i = 0; i < 100 && steps(t).at(-1) !== "emb"; i++) await tick(10); // every step (durations × 0) has its own timer
    const played = steps(t).filter((s, i, a) => s !== "notice" && s !== a[i - 1]); // one entry per step (a step renders several views)
    expect(played).toEqual(["ok", "prog", "attempt", "tiles", "attempt", "veins", "ring", "emb"]);
    expect(steps(t).at(-1)).toBe("emb");
    expect(t.spoken).toContain("world:了。");
    await endSpeech(t); // the final line ends
    expect(t.orch.phase).toBe("veille");
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(evolved()).toBe(1);
  });

  it("a command withdraws the offer, then a late « oui » plays the full sequence", async () => {
    const { t, g, evolved } = ready();
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    await say(t, "lance YouTube");
    expect(t.opened).toContain("https://www.youtube.com");
    expect(t.views.at(-1)?.confirm).toBeNull();
    // The delayed question arrives after the command withdrew the original offer.
    t.orch.dispatch({ type: "evolutionAsk" });
    await tick();
    await endSpeech(t);
    t.hear({ text: "oui", confirm: "yes" });
    expect(g.data.evolution).not.toBeNull();
    for (let i = 0; i < 100 && steps(t).at(-1) !== "emb"; i++) await tick(10);
    expect([...new Set(steps(t))]).toEqual(["notice", "ok", "prog", "attempt", "tiles", "veins", "ring", "emb"]);
    expect(evolved()).toBe(1);
    await endSpeech(t);
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(t.orch.phase).toBe("veille");
  });

  it("« non » postpones by 24 h and says so", async () => {
    const { t, g } = ready();
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: false });
    await tick();
    expect(g.data.evolution).toBeNull();
    expect(g.data.evolutionReportee).not.toBeNull();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Je te le proposerai de nouveau demain.");
  });

  it("no answer within the delay postpones too", async () => {
    const { t, g } = ready({ evolutionQuestionMs: 20 });
    await toQuestion(t);
    await tick(40);
    expect(g.data.evolutionReportee).not.toBeNull();
    expect(t.orch.phase).not.toBe("confirmation");
  });

  it("a command at rest takes priority: the offer waits, it is not postponed", async () => {
    const { t, g } = ready();
    t.hear({ wake: true, command: "analyse" });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.views.at(-1)?.confirm?.id).not.toBe("evolution");
    expect(g.data.evolutionReportee).toBeNull();
  });

  it("reduced animations: only 了 and the emblem", async () => {
    const { t } = ready({ animations: "reduit" });
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick(); await tick();
    expect([...new Set(steps(t).filter((s) => s !== "notice"))]).toEqual(["ok", "emb"]);
    // the same texts as the full sequence, at once: 了 then the final line
    expect(t.spoken.filter((s) => s.startsWith("world:"))).toEqual(["world:了。", `world:${EVOLUTION_STEPS.at(-1)!.line!.jp}`]);
  });

  it("reduced animations: the emblem comes after the 了 card only (no step timer of the full sequence)", async () => {
    const { t } = ready({ animations: "reduit", stepScale: 1 });
    await toQuestion(t);
    await tick(NOTICE_STEP.ms + 100);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick(REDUCED_STEPS[0].ms + 100);
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "evolution", step: "emb" });
  });

  it("« Passer » (Escape, from the #evo-skip button) jumps to the emblem from any step, and the cancelled steps never come back", async () => {
    const S = 0.2; // every step at a fifth of its duration
    for (const at of ["ok", "tiles", "ring"] as const) {
      const { t, evolved } = ready({ stepScale: S });
      t.orch.flushAnnouncements();
      await tick(NOTICE_STEP.ms * S + 50);
      t.orch.dispatch({ type: "click", id: "evolution", ok: true });
      const until = EVOLUTION_STEPS.slice(0, EVOLUTION_STEPS.findIndex((s) => s.name === at)).reduce((n, s) => n + s.ms, 0);
      await tick(until * S + 50);
      expect(t.views.at(-1)?.celebration, at).toEqual({ kind: "evolution", step: at });
      t.orch.dispatch({ type: "escape" });
      await tick();
      expect(t.views.at(-1)?.celebration, at).toEqual({ kind: "evolution", step: "emb" });
      expect(evolved(), at).toBe(1); // the gold theme comes with the emblem
      const n = steps(t).length;
      await tick(EVOLUTION_STEPS.reduce((n, s) => n + s.ms, 0) * S + 100); // longer than any remaining step timer
      expect(steps(t).slice(n).filter((s) => s !== "emb"), at).toEqual([]);
      expect(t.spoken.at(-1), at).toBe(`world:${EVOLUTION_STEPS.at(-1)!.line!.jp}`);
    }
  }, 20_000);

  it("a video cuts an evolution line without stopping the visual sequence", async () => {
    const { t } = ready({ stepScale: 1 });
    t.orch.flushAnnouncements();
    await tick(NOTICE_STEP.ms + 100);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick();
    expect(t.views.at(-1)?.celebration?.kind).toBe("evolution");
    const cuts = t.cuts.length;
    t.orch.setCategory("video");
    expect(t.cuts).toHaveLength(cuts + 1);
    expect(t.views.at(-1)?.celebration?.kind).toBe("evolution");
    t.orch.dispose();
  });

  it("during the sequence a task or an announcement waits: nothing cuts it; stop jumps to the emblem", async () => {
    const { t } = ready({ stepScale: 1 });
    t.orch.flushAnnouncements();
    await tick(NOTICE_STEP.ms + 100); // the 告 card, then the question
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick();
    const runs = t.task.runs;
    t.orch.dispatch({ type: "run", command: "Cherche pourquoi « x » échoue" });
    t.orch.showGrowth();
    await tick();
    expect(t.task.runs).toBe(runs);
    expect(t.views.at(-1)?.celebration?.kind).toBe("evolution");
    t.hear({ wake: true, stop: true });
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "evolution", step: "emb" });
  });

  it("an already evolved Sage is never asked", async () => {
    const { t } = ready({}, { points: 10, evolution: "2026-01-01T00:00:00.000Z" });
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm ?? null).toBeNull();
  });

  it("I3: a command on the offer wins; the offer is not postponed", async () => {
    const { t, g } = ready({ stepScale: 0 });
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    await say(t, "analyse ce projet");
    expect(t.task.command).toBe("analyse ce projet");
    expect(g.data.evolutionReportee).toBeNull();
  });

  it("M1: a step without a line shows no old subtitle", async () => {
    const { t } = ready();
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    for (let i = 0; i < 100 && steps(t).at(-1) !== "emb"; i++) await tick(10);
    const silent = t.views.filter((v) => v.celebration?.kind === "evolution" && v.celebration.step === "veins"); // the steps without a line
    expect(silent.length).toBeGreaterThan(0);
    expect(silent.every((v) => v.subtitle === null)).toBe(true);
  });

  it("« oui » checks the catalogue at once: an Ultime that waited for Raphael is granted", async () => {
    const { t, g } = ready({}, { points: 10, competences: [{ id: "palais-memoire", date: "2026-09-01T00:00:00.000Z" }] });
    await toQuestion(t);
    expect(g.data.competences.map((c) => c.id)).toEqual(["palais-memoire"]); // met, but the Grand Sage cannot hold it
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    expect(g.data.competences.map((c) => c.id)).toEqual(["palais-memoire", "roi-memoire"]);
  });
});

describe("late speech", () => {
  const FAILED = { status: "failure" as const, jp: "告。失敗しました。", fr: "x", chips: [] };

  it("passes the parts of a long phrase to the screen, and none once the phrase was cut", async () => {
    const t = setup({});
    let part: (p: { path: string | null; duration: number; more: boolean }) => void = () => {};
    t.voice.speak = async (id, _text, _v, onPart) => { part = onPart!; return { path: `/tmp/${id}-0.wav`, duration: 2, more: true }; };
    t.orch.announce({ jp: "告。長い。", fr: "Long." });
    await tick();
    const id = t.plays.at(-1)!.id;
    expect(t.plays.at(-1)).toEqual({ id, path: `/tmp/${id}-0.wav`, ms: 2000, more: true });
    part({ path: "/tmp/1.wav", duration: 3, more: true });
    expect(t.parts).toEqual([{ id, path: "/tmp/1.wav", ms: 3000, more: true }]);
    t.orch.setMode("mute"); // cut: the caption stays alone
    part({ path: "/tmp/2.wav", duration: 1, more: false });
    expect(t.parts).toHaveLength(1);
  });

  it("a phrase synthesized after a newer one is not played over it, and its end is reported", async () => {
    const t = setup();
    let release: () => void = () => {};
    const speak = t.voice.speak;
    t.voice.speak = (id, text, v) => (text === "告。遅い。" ? new Promise((r) => { release = () => r({ path: "/tmp/late.wav", duration: 1 }); }) : speak(id, text, v));
    t.orch.announce({ jp: "告。遅い。", fr: "lent" });
    t.orch.announce({ jp: "解。速い。", fr: "rapide" });
    await tick();
    const fast = t.plays.at(-1)!.id;
    release();
    await tick();
    expect(t.plays.at(-1)!.id).toBe(fast);
  });

  it("the next attempt starts even if the end of the failure line never comes", async () => {
    const t = setup({ retryFallbackMs: 20 });
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s" });
    await finishTask(t, "execution", FAILED);
    await tick(40);
    expect(t.task.runs).toBe(2);
  });

  it("a failure that cannot be retried now (another announcement on screen) closes the task normally", async () => {
    const journal = journalPort({}, { save: (j) => { journal.data = j; } });
    const t = setup({ journal });
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s" });
    t.orch.announce({ jp: "告。更新しました。", fr: "Mise à jour." }); // still thinking: the reducer lets it through
    t.task.emit({ type: "done", mode: "execution", summary: { status: "failure", jp: "告。失敗しました。", fr: "Le build casse." }, estimatedCostUsd: 0 } as never);
    await tick();
    expect(t.views.at(-1)?.outcome?.type).toBe("done");
    expect(journal.data.entries.filter((e) => e.type === "tache")).toHaveLength(1);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.command).toBe("analyse"); // not blocked by an orphan task
  });
});

describe("priorité moyenne", () => {
  it("the Mémoire window is refreshed after « retiens que »", async () => {
    let changed = 0;
    const t = setup({ growth: growthPort(), onMemoryChanged: () => { changed++; } });
    await say(t, "retiens que je travaille en TypeScript");
    expect(changed).toBeGreaterThan(0);
  });

  it("« tout oublier » also ends the current conversation: the next request starts afresh", async () => {
    const t = setup({ memory: emptyMemory(), growth: growthPort({}, { save: () => {} }) });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    await finishTask(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.orch.forgetAllMemory();
    t.hear({ wake: true, command: "et ensuite ?" });
    expect(t.task.context).toBeUndefined();
  });

  it("an improvement of the Sage's own code does not count as the user's task", async () => {
    const journal = journalPort({}, { save: (j) => { journal.data = j; } });
    const saved: GrowthData[] = [];
    const t = setup({ journal, growth: growthPort({}, { save: (d) => { saved.push(d); } }) });
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t);
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await answer;
    await finishTask(t, "execution", SUMMARY, false);
    expect(saved).toEqual([]); // no points, no confirmation counted
    expect(journal.data.entries.filter((e) => e.type === "tache")).toEqual([]);
  });

  it("« évolue » leaves the proposal already on screen pending until an explicit yes", async () => {
    const g = growthPort({ points: 10 }, { objectif: 5 });
    const t = setup({ growth: g, stepScale: 0 });
    t.hear({ wake: true, command: "évolue" });
    for (let i = 0; i < 50 && t.views.at(-1)?.confirm?.id !== "evolution"; i++) await tick(5);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    t.orch.speechDone(t.plays.at(-1)!.id);
    const spoken = [...t.spoken];
    await say(t, "évolue");
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    expect(t.spoken).toEqual(spoken);
    expect(g.data.evolution).toBeNull();
    expect(t.task.runs).toBe(0);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    expect(g.data.evolution).not.toBeNull();
    t.orch.dispatch({ type: "escape" });
  });

  it("« évolue » offers the evolution now, even within the 24 h after a « non »", async () => {
    const t = setup({ growth: growthPort({ points: 10, evolutionReportee: new Date().toISOString() }, { objectif: 5 }), stepScale: 0 });
    t.hear({ wake: true, command: "évolue" });
    for (let i = 0; i < 50 && t.views.at(-1)?.confirm?.id !== "evolution"; i++) await tick(5);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
  });
});

describe("compétences — bonus", () => {
  const FAIL = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
  function withOwned(ids: string[], extra: Parameters<typeof setup>[0] = {}) {
    const growth = growthPort({ competences: ids.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 });
    return { ...setup({ growth, ...extra }), store: growth };
  }
  const begin = (t: T, command: string, mode: Mode) => {
    t.hear({ wake: true, command });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode });
  };
  const netCut = { type: "failed", reason: "Erreur : fetch failed", retryable: false } as const;

  it("passes the step and « continuer ? » factors of owned skills to the brain, and nothing else", () => {
    const t = withOwned(["execution-precise", "concentration"]);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.task.extra).toEqual({ facteurs: { etapes: 1.25, continuer: 2 }, aide: "direct", pause: t.orch.pauseGate });
    const u = withOwned([]);
    u.hear({ wake: true, command: "corrige les tests" });
    expect(u.task.extra).toEqual({ aide: "direct", pause: u.orch.pauseGate });
  });

  it("birth skills: Éveil mesuré passes « continuer ? » ×1.25, Persévérance gives 4 attempts", async () => {
    const t = withOwned(["naissance-eveil-mesure"]);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.task.extra).toEqual({ facteurs: { etapes: 1, continuer: 1.25 }, aide: "direct", pause: t.orch.pauseGate });
    const u = withOwned(["naissance-perseverance"]);
    begin(u, "répare le build", "execution");
    await finishTask(u, "execution", FAIL, false);
    expect(u.views.at(-1)?.retry).toMatchObject({ attempt: 2, max: 4 });
  });

  it("Contemplation keeps a subtitle shown without voice 30 % longer, only when owned", async () => {
    const line = { jp: "告。テスト。", fr: "x".repeat(100) };
    const t = withOwned(["naissance-contemplation"], { online: false });
    t.orch.dispatch({ type: "announce", line, celebration: null });
    await tick();
    const u = withOwned([], { online: false });
    u.orch.dispatch({ type: "announce", line, celebration: null });
    await tick();
    expect([t.plays.at(-1)?.ms, u.plays.at(-1)?.ms]).toEqual([7800, 6000]);
  });

  it("Éveil éclair shortens the herald hold by 25 %, only when owned", async () => {
    const herald = async (ids: string[]) => {
      const t = withOwned(ids, { heraldScale: 0.1 }); // 300 ms; 225 ms with Éveil éclair
      t.orch.dispatch({ type: "announce", line: { jp: "獲得。解析者。", fr: "Compétence acquise : Analyste." },
        celebration: { kind: "skill", nom: "解析者 · Analyste", rang: "courante", motif: "acquisition" } });
      await tick();
      t.orch.speechDone(t.plays.at(-1)!.id);
      await tick(260);
      return t.orch.phase;
    };
    expect(await herald(["naissance-eveil-eclair"])).toBe("veille");
    expect(await herald([])).toBe("annonce");
  });

  describe("« Voix choisie » (spec onboarding §5)", () => {
    const withFeel = (ids: string[], feel = { speed: 0.95, intonation: 0.8 }) => {
      const writes: Array<Partial<typeof feel>> = [];
      const self = selfPort({ voiceFeel: () => feel, setVoiceFeel: (f) => { writes.push(f); Object.assign(feel, f); } });
      return { ...withOwned(ids, { self }), writes, feel };
    };
    const items = (t: ReturnType<typeof withFeel>) => t.views.at(-1)?.menu?.items ?? [];

    it("the main menu has « Voix » only when owned; its page shows the current values", () => {
      const none = withFeel([]);
      none.hear({ wake: true, command: "menu" });
      expect(items(none).map((i) => i.key)).not.toContain("voix");
      none.hear({ text: "voix" });
      expect(none.views.at(-1)?.menu?.page).toBe("main"); // the words parse to nothing
      none.orch.dispatch({ type: "menuPick", key: "voix" });
      expect(none.views.at(-1)?.menu?.page).toBe("main");
      const t = withFeel(["naissance-voix-choisie"]);
      t.hear({ wake: true, command: "menu" });
      expect(items(t).find((i) => i.key === "voix")).toMatchObject({ fr: "Voix", v: "Normale" });
      t.hear({ text: "réglages de la voix" });
      expect(t.views.at(-1)?.menu).toMatchObject({ page: "voix" });
      expect(items(t)).toMatchObject([
        { key: "vitesse", fr: "Vitesse", v: "Normale" }, { key: "intonation", fr: "Intonation", v: "Normale" }, { key: "retour" },
      ]);
    });

    it("each click or word cycles to the next value, saves it, and keeps the menu open on the page", async () => {
      const t = withFeel(["naissance-voix-choisie"]);
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "voix" });
      t.orch.dispatch({ type: "menuPick", key: "vitesse" });
      expect(t.writes).toEqual([{ speed: 1.1 }]);
      expect(items(t).find((i) => i.key === "vitesse")?.v).toBe("Rapide");
      t.hear({ text: "vitesse" });
      expect(t.writes.at(-1)).toEqual({ speed: 0.85 }); // rapide → lente
      t.orch.dispatch({ type: "menuPick", key: "intonation" });
      t.orch.dispatch({ type: "menuPick", key: "intonation" });
      expect(t.writes.slice(-2)).toEqual([{ intonation: 1.0 }, { intonation: 0.6 }]);
      expect(items(t).find((i) => i.key === "intonation")?.v).toBe("Douce");
      expect(t.orch.phase).toBe("menu");
      expect(t.views.at(-1)?.menu?.page).toBe("voix");
    });

    it("a custom saved value shows as a number and cycles from the nearest preset", () => {
      const t = withFeel(["naissance-voix-choisie"], { speed: 1.0, intonation: 0.8 });
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "voix" });
      expect(items(t).find((i) => i.key === "vitesse")?.v).toBe("1");
      t.orch.dispatch({ type: "menuPick", key: "vitesse" });
      expect(t.writes).toEqual([{ speed: 1.1 }]);
    });

    it("a refused write keeps the old value and does not crash", () => {
      const feel = { speed: 0.95, intonation: 0.8 };
      const self = selfPort({ voiceFeel: () => feel, setVoiceFeel: () => { throw new RangeError("no"); } });
      const t = withOwned(["naissance-voix-choisie"], { self });
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "voix" });
      t.orch.dispatch({ type: "menuPick", key: "vitesse" });
      expect(t.views.at(-1)?.menu?.items.find((i) => i.key === "vitesse")?.v).toBe("Normale");
    });
  });

  describe("« Langue » menu entry", () => {
    const withLang = (saved: { v: "auto" | "fr" | "en" } = { v: "auto" }, fails = false) => {
      const writes: string[] = [];
      const self = selfPort({ language: () => saved.v, setLanguage: (v) => { if (fails) throw new RangeError("no"); writes.push(v); saved.v = v; } });
      return { ...setup({ self }), writes, saved };
    };
    const items = (t: ReturnType<typeof withLang>) => t.views.at(-1)?.menu?.items ?? [];
    afterEach(() => { setLanguage("fr"); });

    it("the main menu shows « Langue » with the current setting, only when the app can change it", () => {
      const none = setup({ self: selfPort() });
      none.hear({ wake: true, command: "menu" });
      expect(none.views.at(-1)?.menu?.items.map((i) => i.key)).not.toContain("langue");
      const t = withLang({ v: "en" });
      t.hear({ wake: true, command: "menu" });
      expect(items(t).find((i) => i.key === "langue")).toMatchObject({ k: "言語", fr: "Langue", v: "English" });
    });

    it("its page offers Auto / Français / English with the current one checked, and Retour", () => {
      const t = withLang({ v: "auto" });
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "langue" });
      expect(t.views.at(-1)?.menu?.page).toBe("langue");
      expect(items(t)).toMatchObject([
        { key: "langAuto", fr: "Auto (système)", v: "✓", sel: true }, { key: "francais", fr: "Français" },
        { key: "english", fr: "English" }, { key: "retour", fr: "Retour" },
      ]);
      expect(items(t).filter((i) => i.sel).length).toBe(1);
    });

    it("a choice by click or word is saved, checked, and stays on the page", () => {
      const t = withLang({ v: "auto" });
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "language" });
      t.orch.dispatch({ type: "menuPick", key: "francais" });
      expect(t.writes).toEqual(["fr"]);
      expect(items(t).find((i) => i.sel)?.key).toBe("francais");
      t.hear({ text: "english" });
      expect(t.writes).toEqual(["fr", "en"]);
      expect(t.orch.phase).toBe("menu");
      expect(t.views.at(-1)?.menu?.page).toBe("langue");
    });

    it("the labels follow the active language at the next view", () => {
      const t = withLang({ v: "en" });
      setLanguage("en");
      t.hear({ wake: true, command: "menu" });
      expect(t.views.at(-1)).toMatchObject({ lang: "en" });
      expect(items(t).find((i) => i.key === "langue")).toMatchObject({ fr: "Language", v: "English" });
      t.hear({ text: "language" });
      expect(items(t).map((i) => i.fr)).toEqual(["Auto (system)", "Français", "English", "Back"]);
    });

    it("a refused write keeps the old value and does not crash", () => {
      const t = withLang({ v: "fr" }, true);
      t.hear({ wake: true, command: "menu" });
      t.hear({ text: "langue" });
      t.orch.dispatch({ type: "menuPick", key: "english" });
      expect(items(t).find((i) => i.sel)?.key).toBe("francais");
      expect(t.orch.phase).toBe("menu");
    });
  });

  describe("themes (spec onboarding §5)", () => {
    const withTheme = (ids: string[], saved: { theme: string; themeAuto: boolean }, hour = 12) => {
      const writes: string[] = [];
      const autos: boolean[] = [];
      const self = selfPort({ theme: () => saved, setTheme: (v) => { writes.push(v); saved.theme = v; },
        setThemeAuto: (on) => { autos.push(on); saved.themeAuto = on; } });
      const t = withOwned(ids, { self, now: () => new Date(2026, 9, 11, hour, 30).getTime() });
      return { ...t, writes, autos };
    };
    const menu = (t: ReturnType<typeof withTheme>) => { t.hear({ wake: true, command: "menu" }); return t.views.at(-1)?.menu?.items ?? []; };

    it("the view carries the resolved skin: unlocked theme, locked value falls back, auto-night", () => {
      const a = withTheme(["naissance-aube"], { theme: "aube", themeAuto: false });
      a.orch.refresh();
      expect(a.views.at(-1)?.skin).toBe("aube");
      const locked = withTheme(["naissance-aube"], { theme: "nuit", themeAuto: false });
      locked.orch.refresh();
      expect(locked.views.at(-1)?.skin).toBe("defaut");
      const night = withTheme(["naissance-nuit"], { theme: "defaut", themeAuto: true }, 22);
      night.orch.refresh();
      expect(night.views.at(-1)?.skin).toBe("nuit");
      const noAuto = withTheme(["naissance-nuit"], { theme: "defaut", themeAuto: false }, 22);
      noAuto.orch.refresh();
      expect(noAuto.views.at(-1)?.skin).toBe("defaut");
    });

    it("the menu offers « Thème » only once a theme is unlocked, and shows the current one", () => {
      expect(menu(withTheme([], { theme: "defaut", themeAuto: false })).map((i) => i.key)).not.toContain("theme");
      const items = menu(withTheme(["naissance-nuit"], { theme: "nuit", themeAuto: false }));
      expect(items.find((i) => i.key === "theme")).toMatchObject({ fr: "Thème", v: "Nuit" });
    });

    it("choosing « Thème » cycles through défaut and the unlocked themes, never a locked one, and saves", async () => {
      const saved = { theme: "defaut", themeAuto: false };
      const t = withTheme(["naissance-aube", "naissance-nuit"], saved);
      const seen: string[] = [];
      for (let i = 0; i < 4; i++) {
        t.hear({ wake: true, command: "menu" });
        t.orch.dispatch({ type: "menuPick", key: "theme" });
        await tick();
        seen.push(saved.theme);
      }
      expect(t.writes).toEqual(["aube", "nuit", "defaut", "aube"]);
      expect(seen).not.toContain("crepuscule");
      expect(t.views.at(-1)?.subtitle?.fr).toContain("Thème : Aube.");
    });

    it("choosing « défaut » switches themeAuto off at night, so the screen really leaves Nuit; a theme leaves it as is", async () => {
      const saved = { theme: "nuit", themeAuto: true };
      const t = withTheme(["naissance-aube", "naissance-nuit"], saved, 22);
      t.hear({ wake: true, command: "menu" });
      t.orch.dispatch({ type: "menuPick", key: "theme" }); // nuit → défaut (cycle: défaut, aube, nuit)
      await tick();
      expect(t.writes).toEqual(["defaut"]);
      expect(t.autos).toEqual([false]);
      expect(saved.themeAuto).toBe(false);
      t.hear({ wake: true, command: "menu" });
      t.orch.dispatch({ type: "menuPick", key: "theme" }); // défaut → aube
      await tick();
      expect(t.writes).toEqual(["defaut", "aube"]);
      expect(t.autos).toEqual([false]); // unchanged by a theme
    });

    it("a saved locked theme counts as défaut when cycling", async () => {
      const t = withTheme(["naissance-aube"], { theme: "nuit", themeAuto: false });
      t.hear({ wake: true, command: "menu" });
      t.orch.dispatch({ type: "menuPick", key: "theme" });
      await tick();
      expect(t.writes).toEqual(["aube"]);
    });
  });

  it("the view carries the herald factor only when Éveil éclair is owned", () => {
    const a = withOwned(["naissance-eveil-eclair"]);
    a.orch.refresh();
    const b = withOwned([]);
    b.orch.refresh();
    expect(a.views.at(-1)?.heraldFactor).toBe(0.75);
    expect(b.views.at(-1)?.heraldFactor).toBeUndefined();
  });

  it("Indomptable gives a task 4 attempts", async () => {
    const t = withOwned(["indomptable"]);
    begin(t, "répare le build", "execution");
    await finishTask(t, "execution", FAIL, false);
    expect(t.views.at(-1)?.retry).toMatchObject({ attempt: 2, max: 4 });
    await endSpeech(t);
    expect(t.task.command).toContain("Tentative 2/4.");
  });

  it("with Résistance réseau a network cut is retried once, with a neutral prompt", async () => {
    const t = withOwned(["resistance-reseau"]);
    begin(t, "analyse le projet", "analyse");
    t.task.emit(netCut);
    await tick();
    await endSpeech(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe(networkRetryPrompt(2, 3)); // never « Trouve la cause… » for a cut
    expect(t.task.extra).toMatchObject({ mode: "analyse", acceptAll: false, aide: "direct", pause: t.orch.pauseGate });
    t.task.emit(netCut);
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.views.at(-1)?.outcome).toMatchObject({ type: "failed" });
  });

  it("without it a network cut ends the task", async () => {
    const t = withOwned([]);
    begin(t, "analyse le projet", "analyse");
    t.task.emit(netCut);
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.views.at(-1)?.outcome).toMatchObject({ type: "failed" });
  });

  it("Maître du dialogue keeps a conversation twice as long", async () => {
    let clock = Date.parse("2026-09-28T10:00:00.000Z");
    const later = async (ids: string[]) => {
      clock = Date.parse("2026-09-28T10:00:00.000Z");
      const t = withOwned(ids, { now: () => clock });
      begin(t, "analyse le projet", "analyse");
      await finishTask(t, "analyse", SUMMARY, false);
      t.orch.speechDone(t.plays.at(-1)!.id);
      clock += 20 * 60_000;
      t.hear({ wake: true, command: "et les tests ?" });
      return t.task.context;
    };
    expect(await later([])).toBeUndefined();
    expect(await later(["maitre-dialogue"])).toEqual({ sessionId: "s1", previous: "analyse le projet" });
  });
});

describe("compétences — compteurs et annonces", () => {
  function withSkills(seed: Partial<GrowthData> = {}, c: Partial<Counters> = {}, extra: Parameters<typeof setup>[0] = {}) {
    const growth = growthPort({ ...seed, compteurs: { ...EMPTY_COUNTERS, ...c } }, { objectif: 1e9 });
    return { ...setup({ growth, ...extra }), store: growth };
  }
  const run = async (t: T, mode: Mode, tools: BrainEvent[] = []) => {
    t.task.emit({ type: "mode", mode });
    for (const e of tools) t.task.emit(e);
    await finishTask(t, mode, SUMMARY, false);
  };
  const TOOLS: BrainEvent[] = [
    { type: "tool", tool: "Read", detail: "Read a.ts", file: "/p/a.ts", target: "a.ts" }, { type: "tool", tool: "Grep", detail: 'Grep "x"', target: "x" },
    { type: "tool", tool: "Edit", detail: "Edit a.ts", target: "a.ts" }, { type: "tool", tool: "Bash", detail: "Bash npm test" },
    { type: "tool", tool: "WebFetch", detail: "WebFetch mdn", target: "developer.mozilla.org" }, { type: "tool", tool: "WebSearch", detail: "WebSearch vitest", target: "vitest" },
  ];

  it("counts each tool of the task once, the task once, and the request as spoken", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "corrige les tests" });
    await run(t, "execution", TOOLS);
    expect(t.store.data.compteurs).toMatchObject({ taches: 1, executions: 1, lectures: 1, recherchesCode: 1, fichiersModifies: 1, commandes: 1,
      pagesWeb: 1, recherchesWeb: 1, demandesVoix: 1, demandesClavier: 0 });
    const k = withSkills(); // a request after the keyboard shortcut counts as a keyboard request
    k.orch.dispatch({ type: "hotkey" });
    k.hear({ text: "analyse ce projet" });
    expect(k.store.data.compteurs).toMatchObject({ demandesClavier: 1, demandesVoix: 0 });
  });

  it("an improvement of the Sage's own code counts nothing", async () => {
    const t = withSkills();
    t.orch.dispatch({ type: "run", command: "Amélioration : x", workdir: "/tmp/copie" });
    await run(t, "execution", TOOLS);
    expect(t.store.data.compteurs).toEqual(EMPTY_COUNTERS);
  });

  it("a success after a retry is one task, one success after a retry, and the tools of every attempt", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit(TOOLS[0]);
    await finishTask(t, "execution", { ...SUMMARY, status: "failure", fr: "2 tests échouent." }, false);
    await endSpeech(t);
    t.task.emit(TOOLS[0]);
    await finishTask(t, "execution", SUMMARY, false);
    expect(t.store.data.compteurs).toMatchObject({ taches: 1, reprisesReussies: 1, testsRougesVerts: 1, echecs: 0, lectures: 2 });
  });

  it("counts a Notice card for a successful report only, never for a failure report", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "corrige les tests" });
    await finishTask(t, "execution", { ...SUMMARY, jp: "告。修正しました。" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse le projet" });
    await finishTask(t, "analyse", { ...SUMMARY, status: "failure", jp: "告。失敗しました。" });
    expect(t.store.data.compteurs.notices).toBe(1);
  });

  it("« améliore-toi » is not an accepted suggestion", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS } as SuggestionsData };
    const self = selfPort({ readBacklog: () => "- [ ] Rendre le menu plus lisible" });
    const improve = improvePort({ diff: async () => "" });
    const t = withSkills({}, {}, { suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null }, self, improve });
    await say(t, "améliore-toi");
    expect(sugg.data.items).toHaveLength(1); // the improvement did start
    expect(t.store.data.compteurs.suggestions).toBe(0);
  });

  it("a failed task counts one failure; a network failure counts as overcome at the next success", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "analyse le projet" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false });
    await tick();
    expect(t.store.data.compteurs).toMatchObject({ echecs: 1, echecsReseau: 0 });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse le projet" });
    await run(t, "analyse");
    expect(t.store.data.compteurs).toMatchObject({ echecs: 1, echecsReseau: 1, taches: 1 });
  });

  describe("network cuts overcome inside a task", () => {
    const own = (id: string) => ({ competences: [{ id, date: "2026-09-01T00:00:00.000Z" }] });
    const cut = async (t: ReturnType<typeof withSkills>) => {
      t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
      t.task.emit({ type: "mode", mode: "analyse" });
      t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false });
      await tick();
      await endSpeech(t);
    };
    it.each([
      ["one cut retried then success counts 1", "resistance-reseau", 1, { echecs: 0, echecsReseau: 1, taches: 1 }],
      ["two cuts retried then success counts 2", "annulation-reseau", 2, { echecsReseau: 2, taches: 1 }],
    ])("%s", async (_l, skillId, cuts, expected) => {
      const t = withSkills(own(skillId));
      t.hear({ wake: true, command: "analyse le projet" });
      for (let i = 0; i < cuts; i++) await cut(t);
      await run(t, "analyse");
      expect(t.store.data.compteurs).toMatchObject(expected);
    });
    it("a retried cut then a final failure counts nothing", async () => {
      const t = withSkills(own("resistance-reseau"));
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      for (let i = 0; i < 2; i++) { // attempts 2 and 3 fail for good
        await finishTask(t, "analyse", { status: "failure", jp: "告。失敗しました。", fr: "Non.", chips: [] }, false);
        await endSpeech(t);
      }
      expect(t.store.data.compteurs).toMatchObject({ echecs: 1, echecsReseau: 0 });
    });
    it("a final network failure then a later success is not counted twice", async () => {
      const t = withSkills(own("resistance-reseau"));
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false }); // the retry cuts too: final failure
      await tick();
      expect(t.store.data.compteurs).toMatchObject({ echecs: 1, echecsReseau: 0 });
      t.orch.speechDone(t.plays.at(-1)!.id);
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      await run(t, "analyse");
      expect(t.store.data.compteurs).toMatchObject({ echecs: 1, echecsReseau: 2, taches: 1 }); // 1 final failure + 1 overcome cut
    });
  });

  it("counts refusals, « tout accepter » once per task, and « continuer ? »", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const ask = (id: string, kind: "action" | "continue" = "action") => void askConfirm(t, id, { kind, auto: true });
    ask("c1");
    t.orch.dispatch({ type: "click", id: "c1", ok: false });
    ask("c2");
    t.orch.dispatch({ type: "click", id: "c2", ok: true, all: true });
    ask("c3", "continue");
    t.orch.dispatch({ type: "click", id: "c3", ok: true });
    await finishTask(t, "execution", SUMMARY, false);
    expect(t.store.data.compteurs).toMatchObject({ refus: 1, toutAccepter: 1, delais: 1, confirmations: 3 });
  });

  it("counts the time asked, the menu opened, « Pouvez-vous répéter ? » and accounts", async () => {
    const t = withSkills({}, {}, { listenTimeoutMs: 10 });
    await say(t, "quelle heure est-il");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "menu" });
    t.orch.dispatch({ type: "menuClose" });
    t.orch.dispatch({ type: "hotkey" });
    await tick(30);
    expect(t.store.data.compteurs).toMatchObject({ heure: 1, menu: 1, repetitions: 1 });
  });

  it("announces by rank, one after the other, each once", async () => {
    const t = withSkills({}, { lectures: 499, recherchesCode: 199 });
    t.hear({ wake: true, command: "analyse le projet" });
    await run(t, "analyse", TOOLS.slice(0, 2));
    await endSpeech(t); // the report ends: rest
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "読解 · Lecture", rang: "courante", motif: "acquisition" });
    expect(t.spoken).toContain("獲得。読解。");
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "探知 · Recherche" });
    await endSpeech(t);
    expect(t.views.at(-1)?.phase).toBe("veille");
    expect(t.store.data.competences.map((c) => c.id)).toEqual(["lecture", "recherche"]);
  });

  it("an evolution is announced with 進化 and its effect to come", async () => {
    const t = withSkills({ competences: [{ id: "analyste", date: "2026-09-01T00:00:00.000Z" }] }, { analyses: 99 });
    t.hear({ wake: true, command: "analyse le projet" });
    await run(t, "analyse");
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "高速解析 · Analyse rapide", rang: "extraordinaire", motif: "evolution", aVenir: true });
    expect(t.spoken).toContain("進化。高速解析。");
  });

  it("checks the catalogue at start-up", async () => {
    const t = withSkills({}, { heure: 10, menu: 10 });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "時計 · Horloge" });
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "整理 · Ordre" });
  });

  it("ten encrypted backups give Résistance à la perte, announced at once at rest, not after the next task", async () => {
    const t = withSkills();
    for (let i = 0; i < 10; i++) t.orch.countBackup();
    expect(t.store.data.competences.map((c) => c.id)).toEqual(["resistance-perte"]);
    await tick();
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", motif: "resistance" });
  });

  it("counts one long session per launch, once the app has run 2 hours", async () => {
    let clock = Date.parse("2026-09-28T08:00:00.000Z");
    const t = withSkills({}, {}, { now: () => clock });
    clock += 2 * 60 * 60_000;
    for (let i = 0; i < 2; i++) {
      t.hear({ wake: true, command: "analyse le projet" });
      await run(t, "analyse");
      t.orch.speechDone(t.plays.at(-1)!.id);
    }
    expect(t.store.data.compteurs.sessionsLongues).toBe(1);
  });
});

describe("compétences — the herald plays to its end", () => {
  const announce = (t: ReturnType<typeof setup>, rang: Rank) => t.orch.dispatch({ type: "announce",
    line: { jp: "獲得。解析者。", fr: "Compétence acquise : Analyste." }, celebration: { kind: "skill", nom: "解析者 · Analyste", rang, motif: "acquisition" } });

  it("an announcement lasts at least its herald (3.0 s; 6.4 s for an Ultime), even when its line is shorter", async () => {
    const t = setup({ heraldScale: 0.02 }); // 60 ms and 128 ms
    announce(t, "courante");
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // the spoken line (1.5 s) ends before the herald
    expect(t.orch.phase).toBe("annonce");
    await tick(100);
    expect(t.orch.phase).toBe("veille");
    announce(t, "ultime");
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick(90);
    expect(t.orch.phase).toBe("annonce"); // 90 ms < 128 ms: the long herald still plays
    await tick(60);
    expect(t.orch.phase).toBe("veille");
  });

  it("« stop » still ends it at once, and the late end of the first never cuts the next announcement", async () => {
    const t = setup({ heraldScale: 0.02 });
    announce(t, "courante");
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, stop: true });
    expect(t.orch.phase).toBe("veille");
    announce(t, "courante");
    await tick(100); // the first herald's timer fires meanwhile
    expect(t.orch.phase).toBe("annonce");
  });

  it("an announcement without a herald ends with its speech", async () => {
    const t = setup({ heraldScale: 1 });
    t.orch.dispatch({ type: "announce", line: { jp: "告。テスト。", fr: "Test." }, celebration: null });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("veille");
  });
});

describe("compétences émergentes", () => {
  const P = "/p";
  const KEY = `action:${P}:analyse projet`;
  const day = (d: number, h = 10) => new Date(2026, 8, d, h).getTime(); // 2026-09-28 is a Monday
  const NAME = { kanji: "開拓", nom: "Éclaireur", description: "Relance ton analyse.", phrase: "nouvelle route" };
  const SIG = (n: number) => ({ [KEY]: { type: "action" as const, projet: P, dates: Array.from({ length: n }, (_, i) => new Date(day(21 + i)).toISOString()),
    libelle: "« analyse ce projet »", commande: "analyse ce projet", motsCles: ["analyse", "projet"] } });
  function withEmergent(seed: Partial<GrowthData>, nameSkill?: (r: NamingRequest) => Promise<unknown>) {
    const growth = growthPort(seed, { objectif: 1e9 });
    const clock = { t: day(28) };
    return { ...setup({ growth, memory: { ...emptyMemory(), projectDir: P }, now: () => clock.t, nameSkill }), store: growth, clock };
  }
  const analyse = async (t: ReturnType<typeof setup>) => {
    t.hear({ wake: true, command: "analyse ce projet" });
    await finishTask(t, "analyse");
  };
  const skill = (over: Partial<EmergentSkill>): EmergentSkill => ({ id: "em:1", rang: "courante", kanji: "熟練", nom: "Spécialiste de migrations",
    description: "", type: "zone", effets: ["memoire"], signatures: [`zone:${P}:migrations:.sql`], projet: P, date: "2026-09-20T10:00:00.000Z",
    fois: 0, usages: [], memoire: "Zone migrations/ (*.sql) — fichiers souvent touchés : migrations/001.sql.", motsCles: ["migrations", "sql"], ...over });

  it("the fifth time a request comes back in 14 days, the Sage names a skill, announces it, and its phrase relaunches the request", async () => {
    const nameSkill = vi.fn(async (_r: NamingRequest) => NAME);
    const t = withEmergent({ signatures: SIG(4) }, nameSkill);
    await analyse(t);
    expect(nameSkill).toHaveBeenCalledTimes(1);
    expect(nameSkill.mock.calls[0][0]).toMatchObject({ kind: "nouvelle", key: KEY, consigne: PHRASE_ASK });
    expect(t.store.data.emergentes[0]).toMatchObject({ phrase: "nouvelle route", commande: "analyse ce projet", effets: ["raccourci"] });
    await endSpeech(t); // the report ends
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "開拓 · Éclaireur", rang: "courante", motif: "acquisition", emergente: true });
    expect(t.spoken).toContain("獲得。開拓。");
    await endSpeech(t);
    const runs = t.task.runs;
    t.hear({ wake: true, command: "Nouvelle route" });
    expect(t.task.runs).toBe(runs + 1);
    expect(t.task.command).toBe("analyse ce projet");
    expect([t.task.workdir, t.task.extra]).toEqual([undefined, { aide: "direct", pause: t.orch.pauseGate }]); // exactly the user's task: no copy of the Sage, no bonus, no mode forced
    t.task.emit({ type: "mode", mode: "execution" }); // an ordinary task: its actions are still confirmed
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash rm -rf build", reason: "suppression" });
    expect(t.views.at(-1)?.confirm).toMatchObject({ id: "c1" });
  });

  it("hand-edited emergent data that breaks the naming never leaves the Sage stuck at work", async () => {
    const broken = skill({ rang: "extraordinaire", usages: null as never }); // nextNaming throws on it
    const t = withEmergent({ signatures: SIG(4), emergentes: [broken] }, async () => NAME);
    await analyse(t);
    expect(t.orch.phase).not.toBe("travail");
  });

  it("Claude failing gives the local name; the skill is still created", async () => {
    const t = withEmergent({ signatures: SIG(4) }, async () => { throw new Error("offline"); });
    await analyse(t);
    expect(t.store.data.emergentes[0]).toMatchObject({ kanji: "熟練", nom: "Habitué : analyse", phrase: "routine analyse" });
  });

  it("creates at most one new emergent skill a day", async () => {
    const nameSkill = vi.fn(async () => NAME);
    const t = withEmergent({ signatures: SIG(4), derniereEmergente: "2026-09-28" }, nameSkill);
    await analyse(t);
    expect(nameSkill).not.toHaveBeenCalled();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.clock.t = day(29);
    await analyse(t);
    expect(nameSkill).toHaveBeenCalledTimes(1);
  });

  it("never names at start-up: only at the end of a successful task", async () => {
    const nameSkill = vi.fn(async () => NAME);
    const t = withEmergent({ signatures: SIG(5) }, nameSkill);
    await tick();
    expect(nameSkill).not.toHaveBeenCalled();
    await analyse(t);
    expect(nameSkill).toHaveBeenCalledTimes(1);
  });

  it("a name that arrives during a task waits for rest; the task is not interrupted", async () => {
    let answer!: (v: unknown) => void;
    const t = withEmergent({ signatures: SIG(4) }, () => new Promise((r) => { answer = r; }));
    await analyse(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    answer(NAME);
    await tick();
    expect(t.store.data.emergentes).toHaveLength(1);
    expect(t.orch.phase).toBe("travail");
    expect(t.views.at(-1)?.celebration).toBeNull();
    await finishTask(t, "execution", SUMMARY, false);
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", emergente: true });
  });

  it("without a project folder, nothing is observed and nothing is named (« même projet »)", async () => {
    const nameSkill = vi.fn(async () => NAME);
    const none = "action::analyse projet"; // what a project-less observation would have counted
    const store = { data: { ...EMPTY_GROWTH, signatures: { [none]: { ...SIG(4)[KEY], projet: "" } } } as GrowthData };
    const growth: GrowthPort = { load: () => store.data, save: (d) => { store.data = d; }, objectif: 1e9, warning: null,
      findApp: () => null, lookupSite: async () => null };
    const t = setup({ growth, now: () => day(28), nameSkill });
    await analyse(t);
    expect(nameSkill).not.toHaveBeenCalled();
    expect(store.data.signatures[none].dates).toHaveLength(4);
    expect(store.data.emergentes).toEqual([]);
  });

  it("a zone's targeted memory reaches Claude only for a task about that zone", () => {
    const t = withEmergent({ emergentes: [skill({})] });
    t.hear({ wake: true, command: "ajoute une colonne dans les migrations" });
    expect(t.task.memory?.competences).toEqual([skill({}).memoire]);
    const u = withEmergent({ emergentes: [skill({})] });
    u.hear({ wake: true, command: "résume le README" });
    expect(u.task.memory?.competences).toBeUndefined();
  });

  it("a Résistance's check is passed as a reminder, apart from the notes", () => {
    const res = skill({ type: "resistance", rang: "resistance", effets: ["conseil", "rappel"], outil: "tsc", conseil: "c", memoire: undefined,
      signatures: [`resistance:${P}:tsc`] });
    const t = withEmergent({ emergentes: [res] });
    t.hear({ wake: true, command: "résume le README" });
    expect(t.task.memory?.verifications).toEqual(["tsc"]);
    expect(t.task.memory?.competences).toBeUndefined();
  });

  it("offers one piece of advice a day at rest, and starts nothing", async () => {
    const adv = skill({ type: "resistance", rang: "resistance", effets: ["conseil", "rappel"], outil: "tsc", memoire: undefined,
      conseil: "Les erreurs tsc reviennent ici : je vérifie avec tsc avant de dire terminé.", signatures: [`resistance:${P}:tsc`] });
    const t = withEmergent({ emergentes: [adv] });
    const time = async () => {
      await say(t, "quelle heure est-il");
      await endSpeech(t);
    };
    await time();
    expect(t.spoken).toContain("告。助言があります。");
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Notice : Conseil : Les erreurs tsc reviennent ici : je vérifie avec tsc avant de dire terminé.");
    expect(t.store.data.dernierConseil).toBe("2026-09-28");
    await endSpeech(t);
    await time();
    expect(t.spoken.filter((s) => s === "告。助言があります。")).toHaveLength(1);
    expect(t.task.runs).toBe(0);
  });
});

describe("compétences — ce que le Sage sait selon son niveau", () => {
  function withLevel(seed: Partial<GrowthData>) {
    return setup({ growth: growthPort(seed, { objectif: 1e9 }) });
  }
  const ask = async (t: ReturnType<typeof setup>, command: string) => {
    t.hear({ wake: true, command });
    await tick();
    const line = { jp: t.spoken.at(-1), fr: t.views.at(-1)?.subtitle?.fr };
    await endSpeech(t);
    return line;
  };

  it("answers at the Grand Sage's level, by voice, without running a task, never repeating the words heard", async () => {
    const t = withLevel({});
    expect(await ask(t, "comment obtenir Roi de la mémoire ?")).toEqual({ jp: "解析不能。", fr: "Analyse impossible — mon niveau est insuffisant." });
    expect((await ask(t, "comment obtenir Indomptable")).fr)
      .toBe("Réponse : Indomptable : je perçois seulement qu'elle naît de Ténacité et Constance. Le reste m'échappe.");
    expect((await ask(t, "comment obtenir la compétence <b>Pizza</b>")).fr).toBe("Réponse : Je ne connais aucune compétence de ce nom.");
    expect(t.task.runs).toBe(0);
  });

  it("Raphael reveals everything", async () => {
    const t = withLevel({ evolution: "2026-09-01T00:00:00.000Z" });
    expect((await ask(t, "comment obtenir Roi de la mémoire")).fr).toBe("Réponse : Roi de la mémoire : Raphael + Palais de mémoire (1 / 2 possédées).");
  });

  it("« quelles compétences puis-je obtenir ? » names at most three, only when asked", async () => {
    const t = withLevel({});
    const l = await ask(t, "Quelles compétences puis-je obtenir ?");
    expect(l.jp).toBe("解。獲得に近いスキルを示します。");
    expect(l.fr?.split(" ; ")).toHaveLength(3);
    expect(t.task.runs).toBe(0);
  });
});


describe("editor growth integration",()=>{
  const now=new Date(2026,8,28,15).getTime();
  const w: WorkData={...EMPTY_WORK,battements:Array.from({length:64},(_,i)=>({time:now-3600000-(63-i)*300000,project:"/p",file:i%2?"src/ui/a.tsx":"src/ui/b.tsx",language:"typescript",branch:null,isWrite:false,editor:"vscode"}))};
  const work: WorkPort={data:()=>w,warning:null};
  it("recomputes the code summary across midnight with the same work object", async () => {
    const summary = vi.spyOn(workTime, "timeSummary");
    try {
      let clock = new Date(2026, 8, 28, 23, 59).getTime();
      const current: WorkData = { ...EMPTY_WORK, anciens: {
        "2026-09-22": { total: 3600, langages: { typescript: 3600 }, projets: {}, frameworks: {} },
      } };
      const t = setup({ growth: growthPort(), work: { data: () => current, warning: null }, now: () => clock });
      await say(t, "montre ta croissance");
      const calls = summary.mock.calls.length;
      expect(t.views.at(-1)?.growth?.code?.semaine).toBe(3600);
      clock = new Date(2026, 8, 29, 0, 1).getTime();
      t.orch.refresh();
      expect(t.views.at(-1)?.growth?.code?.semaine).toBe(0);
      expect(t.views.at(-1)?.growth?.code?.total).toBe(3600);
      expect(summary).toHaveBeenCalledTimes(calls + 1);
    } finally { summary.mockRestore(); }
  });
  it("reuses the rendered code summary until work data or beats change", async () => {
    const summary = vi.spyOn(workTime, "timeSummary");
    try {
      let current: WorkData = { ...EMPTY_WORK };
      const t = setup({ growth: growthPort(), work: { data: () => current, warning: null }, now: () => now });
      await say(t, "montre ta croissance");
      const calls = summary.mock.calls.length;
      t.orch.refresh();
      expect(summary).toHaveBeenCalledTimes(calls);
      expect(t.views.at(-1)?.growth?.code).toBeNull();
      current = { ...current, anciens: { "2026-09-27": { total: 3600, langages: { typescript: 3600 }, projets: {}, frameworks: {} } } };
      t.orch.refresh();
      expect(summary).toHaveBeenCalledTimes(calls + 1);
      expect(t.views.at(-1)?.growth?.code?.total).toBe(3600);
      current = { ...current, battements: w.battements };
      t.orch.refresh();
      expect(summary).toHaveBeenCalledTimes(calls + 2);
      expect(t.views.at(-1)?.growth?.code?.total).toBeGreaterThan(3600);
      t.orch.refresh();
      expect(summary).toHaveBeenCalledTimes(calls + 2);
    } finally { summary.mockRestore(); }
  });
  it("shows code time and passes language memory only to user tasks",async()=>{
    const growth=growthPort({langages:[{id:"langage:typescript",sujet:"langage",cle:"typescript",rang:"courante",niveau:1,kanji:"熟練",nom:"Types",description:"",date:new Date(now).toISOString()}]});
    const t=setup({growth,work,memory:emptyMemory(),now:()=>now});
    await say(t,"analyse ce projet");
    expect(t.task.memory?.langages?.[0]).toContain("Langage TypeScript");
    await finishTask(t);await endSpeech(t);
    await say(t,"montre ta croissance");
    expect(t.views.at(-1)?.growth?.code?.langages[0]).toMatchObject({label:"TypeScript",niveau:1});
  });
  it("resumes heartbeat naming after an improvement and keeps its memory empty", async () => {
    let clock = now;
    const growth = growthPort();
    const t = setup({ growth, work, memory: emptyMemory(), now: () => clock, nameSkill: async () => null });
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    expect(t.task.memory?.langages).toBeUndefined();
    expect(t.task.memory?.verifications).toBeUndefined();
    clock += 180000;
    t.orch.workChanged();
    expect(growth.data.langages).toEqual([]);
    await finishTask(t, "execution");
    await endSpeech(t);
    t.orch.workChanged();
    await tick();
    expect(growth.data.langages[0]).toMatchObject({ id: "langage:typescript", niveau: 1 });
  });
  it("announces a skill from an idle heartbeat without any task", async () => {
    const growth = growthPort(); let clock = now;
    const t = setup({ growth, work, memory: emptyMemory(), now: () => clock, nameSkill: async () => null });
    clock += 180000;
    t.orch.workChanged(); await tick();
    expect(t.task.runs).toBe(0);
    expect(growth.data.langages[0]).toMatchObject({ id: "langage:typescript", niveau: 1 });
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "熟練 · Pratique de TypeScript" });
  });
  it("heartbeats during a task wait until its report before announcing the skill",async()=>{
    const growth=growthPort();let clock=now;
    const t=setup({growth,work,memory:emptyMemory(),now:()=>clock,nameSkill:async()=>null});
    await say(t,"analyse ce projet");clock+=180000;t.orch.workChanged();await tick();
    expect(growth.data.langages).toEqual([]);
    expect(growth.data.pointsCode).toBeGreaterThan(0);
    const views = t.views.length;
    clock += 10000; t.orch.workChanged();
    expect(t.views).toHaveLength(views);
    await finishTask(t);
    expect(growth.data.langages[0]).toMatchObject({id:"langage:typescript",niveau:1});
    expect(t.views.at(-1)?.celebration?.kind).not.toBe("skill");
    await endSpeech(t);
    expect(t.views.at(-1)?.celebration).toMatchObject({kind:"skill",nom:"熟練 · Pratique de TypeScript"});
  });
  describe("name call (Nom reçu)", () => {
    const WHO = { name: "Aki", sayName: true, reading: "アキ" };
    const greeted = (over: Parameters<typeof setup>[0] = {}, ids = ["naissance-nom-recu"], who: { name: string | null; sayName: boolean; reading?: string | null } = WHO) =>
      setup({ growth: growthPort({ competences: ids.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 }),
        nameCall: () => who, ...over });

    it("wake word alone: subtitle « Je t'écoute, Aki. » and the Japanese line through the say effect", async () => {
      const t = greeted();
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.orch.phase).toBe("ecoute");
      expect(t.spoken).toEqual(["アキ、聞いています。"]);
      expect(t.views.at(-1)?.subtitle).toEqual({ jp: "アキ、聞いています。", fr: "Je t'écoute, Aki." });
      expect(t.plays).toHaveLength(1);
      t.orch.speechDone(t.plays[0]!.id);
      expect(t.listening.at(-1)).toBe(true);
      expect(t.orch.phase).toBe("ecoute"); // the greeting's end changes nothing else
    });

    it("without a reading: subtitle only, nothing spoken, microphone untouched", async () => {
      const t = greeted({}, ["naissance-nom-recu"], { name: "Aki", sayName: true, reading: null });
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.spoken).toEqual([]);
      expect(t.listening).toEqual([]);
      expect(t.views.at(-1)?.subtitle?.fr).toBe("Je t'écoute, Aki.");
      expect(t.plays).toHaveLength(1);
      expect(t.plays[0]!.path).toBeNull();
    });

    it("the hotkey enters the listening phase through the same place", async () => {
      const t = greeted();
      t.orch.dispatch({ type: "hotkey" });
      await tick();
      expect(t.spoken).toEqual(["アキ、聞いています。"]);
    });

    it.each([
      ["skill not owned", [], WHO],
      ["another birth skill", ["naissance-aube"], WHO],
      ["sayName false", ["naissance-nom-recu"], { ...WHO, sayName: false }],
      ["no name", ["naissance-nom-recu"], { ...WHO, name: null }],
    ])("says nothing: %s", async (_l, ids, who) => {
      const t = greeted({}, ids, who);
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.spoken).toEqual([]);
      expect(t.plays).toEqual([]);
      expect(t.views.at(-1)?.subtitle).toBeNull();
    });

    it("a wake word with a command starts the task without a greeting", async () => {
      const t = greeted();
      t.hear({ wake: true, command: "analyse ce projet" });
      await tick();
      expect(t.spoken).not.toContain("アキ、聞いています。");
    });

    it("never twice within five minutes, again after", async () => {
      let now = 1_000_000;
      const t = greeted({ now: () => now });
      t.hear({ wake: true, command: "" });
      await tick();
      t.orch.dispatch({ type: "escape" });
      expect(t.orch.phase).toBe("veille");
      now += 4 * 60_000;
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.orch.phase).toBe("ecoute");
      expect(t.spoken).toEqual(["アキ、聞いています。"]);
      t.orch.dispatch({ type: "escape" });
      now += 61_000;
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.spoken).toEqual(["アキ、聞いています。", "アキ、聞いています。"]);
    });

    it("a failing getter never breaks listening", async () => {
      const t = greeted({ nameCall: () => { throw new Error("locked"); } });
      t.hear({ wake: true, command: "" });
      await tick();
      expect(t.orch.phase).toBe("ecoute");
      expect(t.spoken).toEqual([]);
    });
  });
});

describe("« Mettre à jour » answers", () => {
  const LINE = { jp: "告。", fr: "Déjà à jour" };
  const pick = (restarts: boolean) => {
    let updates = 0;
    const t = setup({ onUpdateRequested: () => { updates++; }, updateRestarts: () => restarts });
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuPick", key: "majour" });
    return { t, updates: () => updates };
  };

  it("nothing to restart for: no question, the answer is said", async () => {
    const { t, updates } = pick(false);
    expect(updates()).toBe(1);
    t.orch.updateAnswer(LINE);
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", subtitle: { fr: expect.stringMatching(/déjà à jour/i) } });
  });

  it("a restart is asked first; its failure ends the wait", async () => {
    const { t, updates } = pick(true);
    expect(updates()).toBe(0);
    t.orch.dispatch({ type: "click", id: "menu:majour", ok: true });
    expect(updates()).toBe(1);
    expect(t.views.at(-1)!.phase).toBe("reflexion");
    t.orch.updateAnswer(LINE);
    await tick();
    expect(t.views.at(-1)!.phase).toBe("annonce");
  });

  it("during a task it waits for rest and never replaces the task", async () => {
    const t = setup();
    await say(t, "analyse");
    expect(t.views.at(-1)!.phase).toBe("reflexion");
    t.orch.updateAnswer(LINE);
    expect(t.views.at(-1)!.phase).toBe("reflexion");
    await finishTask(t);
    await endSpeech(t);
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", subtitle: { fr: expect.stringMatching(/déjà à jour/i) } });
  });
});
