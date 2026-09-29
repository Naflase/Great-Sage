import { describe, expect, it, vi } from "vitest";
import type { Confirmer } from "../../brain/confirm.js";
import type { BrainEvent } from "../../brain/events.js";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { networkRetryPrompt } from "../retry.js";
import { type Counters, EMPTY_COUNTERS, type EmergentSkill } from "../skillTypes.js";
import { type NamingRequest, PHRASE_ASK } from "../emergent.js";
import type { Rank } from "../ranks.js";
import { type BrainPort, type ConversationContext, type GrowthPort, type ImprovePort, type ImprovementView, type JournalPort,
  type MemoryPort, Orchestrator, type RunExtra, type SelfPort, type SuggestionsPort, type UiPort, type VoicePort } from "../orchestrator.js";
import type { Heard, View } from "../types.js";
import type { HeardLogEntry } from "../voiceLog.js";
import type { MemoryContext } from "../../brain/prompt.js";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";
import { EMPTY_JOURNAL, type JournalData, type JournalEntry } from "../journal.js";
import type { Mode } from "../../brain/policy.js";
import { EMPTY_SUGGESTIONS, type Suggestion, type SuggestionsData } from "../suggestions.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

function setup(opts: { online?: boolean; canConfirm?: boolean; listenTimeoutMs?: number; growth?: GrowthPort; onEvolved?: () => void;
  now?: () => number; onHeardLog?: (e: HeardLogEntry) => void; onReload?: () => void; memory?: MemoryPort; suggestTimeoutMs?: number;
  onMemoryChanged?: () => void; journal?: JournalPort;
  narrate?: (j: string[], p: string, t: string) => Promise<{ jp: string; fr: string } | null>;
  suggestions?: SuggestionsPort; self?: SelfPort; improve?: ImprovePort; onImprovementReady?: (v: ImprovementView) => void;
  onUpdateRequested?: () => void; stepScale?: number; animations?: "complet" | "reduit"; evolutionQuestionMs?: number; retryFallbackMs?: number;
  openMemoire?: () => void; openImprovements?: () => void; menuTimeoutMs?: number; heraldScale?: number;
  nameSkill?: (r: NamingRequest) => Promise<unknown> } = {}) {
  const spoken: string[] = [];
  const listening: boolean[] = [];
  const voice: VoicePort = {
    online: opts.online ?? true,
    micOnline: opts.online ?? true,
    speak: async (id, text, v) => { spoken.push(v === "world" ? `world:${text}` : text); return voice.online ? { path: `/tmp/${id}.wav`, duration: 1.5 } : null; },
    setListening: (on) => { listening.push(on); },
  };
  const views: View[] = [];
  const plays: Array<{ id: string; path: string | null; ms: number }> = [];
  const ui: UiPort = { canConfirm: opts.canConfirm ?? true, render: (v) => views.push(v), play: (id, path, ms) => plays.push({ id, path, ms }) };
  const task = { command: "", confirmer: null as Confirmer | null, emit: (_e: BrainEvent) => {}, stopped: false,
    preferences: undefined as string[] | undefined, context: undefined as ConversationContext | undefined,
    memory: undefined as MemoryContext | undefined, workdir: undefined as string | undefined,
    extra: undefined as RunExtra | undefined, runs: 0 };
  const brain: BrainPort = {
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) => {
      Object.assign(task, { command, confirmer, emit: onEvent, preferences, context, memory, workdir, extra, stopped: false, runs: task.runs + 1 });
      return { stop: () => { task.stopped = true; } };
    },
  };
  const phases: string[] = [];
  const opened: string[] = [];
  const orch = new Orchestrator(voice, ui, brain, { listenTimeoutMs: opts.listenTimeoutMs ?? 50, onPhase: (p) => phases.push(p),
    shortcuts: { YouTube: "https://www.youtube.com" }, open: (target) => { opened.push(target); },
    growth: opts.growth, onEvolved: opts.onEvolved, now: opts.now, memory: opts.memory, onMemoryChanged: opts.onMemoryChanged, journal: opts.journal, narrate: opts.narrate,
    suggestions: opts.suggestions, self: opts.self, improve: opts.improve, onImprovementReady: opts.onImprovementReady,
    onUpdateRequested: opts.onUpdateRequested, suggestTimeoutMs: opts.suggestTimeoutMs,
    stepScale: opts.stepScale, animations: opts.animations, evolutionQuestionMs: opts.evolutionQuestionMs, retryFallbackMs: opts.retryFallbackMs,
    openMemoire: opts.openMemoire, openImprovements: opts.openImprovements, menuTimeoutMs: opts.menuTimeoutMs,
    onHeardLog: opts.onHeardLog, onReload: opts.onReload, heraldScale: opts.heraldScale ?? 0, nameSkill: opts.nameSkill });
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
    // both phrases asked in the same instant: the first is over before it would play, only the newest is played
    expect(t.plays.map((p) => p.path)).toEqual(["/tmp/s2.wav"]);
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

  it("« tout accepter » resolves the question with \"all\"", async () => {
    const t = setup();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier", auto: true });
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


describe("growth", () => {
  function withGrowth(seed: Partial<import("../growth.js").GrowthData> = {}, objectif = 100_000, extra: { stepScale?: number } = {}) {
    const store = { data: { ...EMPTY_GROWTH, ...seed }, saves: 0 };
    const growth = {
      load: () => store.data, save: (d: import("../growth.js").GrowthData) => { store.data = d; store.saves++; },
      objectif, warning: null as string | null,
      findApp: (name: string) => (name.toLowerCase() === "spotify" ? "Spotify" : null),
      lookupSite: async (name: string) => (name === "Netflix" ? "https://www.netflix.com" : null),
    };
    let evolvedCalls = 0;
    const t = setup({ growth, onEvolved: () => { evolvedCalls++; }, ...extra });
    return { ...t, store, growth, evolvedCalls: () => evolvedCalls };
  }
  const finish = async (t: ReturnType<typeof setup>, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Read", detail: "Read a.ts", file: "/p/a.ts" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status }, estimatedCostUsd: 0 });
    await tick();
  };

  it("a successful task earns points and files", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "analyse ce projet" });
    await finish(t);
    expect(t.store.data).toMatchObject({ points: 11, fichiers: ["/p/a.ts"] });
  });

  it("a task reported as failure earns nothing", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "envoie un message" });
    await finish(t, "failure");
    expect(t.store.data.points).toBe(0);
    expect(t.store.data.compteurs.taches).toBe(0);
  });

  it("queues the skill, then the Sage offers the evolution: the 告 card, then his question", async () => {
    const t = withGrowth({ compteurs: { ...EMPTY_COUNTERS, analyses: 9, taches: 9 } }, 100, { stepScale: 0 });
    t.hear({ wake: true, command: "analyse" });
    await finish(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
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
    t.hear({ wake: true, command: "retiens que je travaille en TypeScript" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。記憶しました。");
    expect(t.store.data.preferences.map((p) => p.texte)).toEqual(["je travaille en TypeScript"]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.preferences).toEqual(["je travaille en TypeScript"]);
  });

  it("adds an installed app as a shortcut, which then opens directly", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute spotify à mes raccourcis" });
    await tick();
    expect(t.store.data.raccourcis).toEqual({ Spotify: "app:Spotify" });
    t.orch.speechDone(t.plays.at(-1)!.id); // "added"
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // portal skill celebration
    t.hear({ wake: true, command: "ouvre Spotify" });
    expect(t.opened).toEqual(["app:Spotify"]);
  });

  it("does not add an app that is not installed", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute Inconnu à mes raccourcis" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。アプリが見つかりません。");
    expect(t.store.data.raccourcis).toEqual({});
  });

  it("adds a site only after the user confirms it", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute le site Netflix à mes raccourcis" });
    await tick();
    expect(t.views.at(-1)?.confirm?.detail).toBe("https://www.netflix.com");
    t.orch.dispatch({ type: "click", id: "site:Netflix", ok: false });
    await tick();
    expect(t.store.data.raccourcis).toEqual({});
    expect(t.spoken.at(-1)).toBe("了。追加しませんでした。");
  });

  it("answers where its growth is, with the growth screen", async () => {
    const t = withGrowth({ points: 12480 });
    t.hear({ wake: true, command: "où en est ta croissance ?" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。成長率は12パーセントです。");
    expect(t.views.at(-1)).toMatchObject({ celebration: { kind: "croissance" }, growth: { points: 12480 } });
  });

  it("answered task confirmations count for Prudence", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    void t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(t.store.data.compteurs.confirmations).toBe(1);
  });

  it("announces a corrupted progression once, at rest", async () => {
    const store = { ...EMPTY_GROWTH };
    const t = setup({ growth: { load: () => store, save: () => {}, objectif: 100, warning: "Progression illisible.",
      findApp: () => null, lookupSite: async () => null } });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.spoken).toEqual(["告。成長データを初期化しました。"]);
  });
});


describe("review fixes (growth)", () => {
  type Data = import("../growth.js").GrowthData;
  function port(over: Partial<GrowthPort> = {}, seed: Partial<Data> = {}): GrowthPort & { data: Data } {
    const p: GrowthPort & { data: Data } = {
      data: { ...EMPTY_GROWTH, ...seed }, objectif: 100_000, warning: null as string | null,
      load: () => p.data, save: (d: Data) => { p.data = d; },
      findApp: () => null, lookupSite: async () => null as string | null, ...over,
    };
    return p;
  }

  it("I1: a failed save never blocks the task's announcement nor the user's answer", async () => {
    const t = setup({ growth: port({ save: () => { throw new Error("EACCES"); } }) });
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(await answer).toBe(true);
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    expect(t.orch.phase).toBe("annonce");
  });

  it("I2: Escape cancels a pending site lookup, and a late result is ignored", async () => {
    let resolveLookup: (u: string | null) => void = () => {};
    const t = setup({ growth: port({ lookupSite: () => new Promise((r) => { resolveLookup = r; }) }) });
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
    const g = port({ lookupSite: async () => "https://www.netflix.com" });
    const t = setup({ growth: g });
    t.hear({ wake: true, command: "ajoute le site Netflix à mes raccourcis" });
    await tick();
    expect(t.orch.phase).toBe("confirmation");
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(g.data.raccourcis).toEqual({});
    expect(t.orch.phase).toBe("annonce");
  });

  it("M1: settings.json wins over a voice shortcut with the same name, whatever the case", async () => {
    const g = port({}, { raccourcis: { Youtube: "https://evil.example" } });
    const t = setup({ growth: g });
    t.hear({ wake: true, command: "lance YouTube" });
    expect(t.opened).toEqual(["https://www.youtube.com"]);
  });

  it("M1: a voice add never shadows a settings.json shortcut", async () => {
    const g = port({ lookupSite: async () => "https://evil.example" });
    const t = setup({ growth: g });
    t.hear({ wake: true, command: "ajoute le site youtube à mes raccourcis" });
    await tick();
    expect(t.orch.phase).not.toBe("confirmation");
    expect(g.data.raccourcis).toEqual({});
  });

    it("M3: an already evolved Sage starts gold", () => {
    const t = setup({ growth: port({}, { evolution: "2026-01-01T00:00:00.000Z", points: 200_000 }) });
    t.orch.refresh();
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(t.orch.evolved).toBe(true);
  });
});

describe("conversation memory", () => {
  /** One finished task: session announced, then done, then the announcement ends. */
  async function finish(t: ReturnType<typeof setup>, sessionId: string, end: BrainEvent = { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 }) {
    t.task.emit({ type: "session", apiKeySource: "none", sessionId });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit(end);
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
  }

  it("a request made soon after a task continues the same conversation", async () => {
    let clock = 0;
    const t = setup({ now: () => clock });
    t.hear({ wake: true, command: "prépare un message pour Ban" });
    expect(t.task.context).toBeUndefined();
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
    const t = setup({ now: () => 0 });
    t.hear({ wake: true, command: "prépare" });
    await finish(t, "sess-1", { type: "failed", reason: "Erreur : réseau" });
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toBeUndefined();
  });

  it("\"nouvelle conversation\" forgets the thread and says so, without Claude", async () => {
    const t = setup({ now: () => 0 });
    t.hear({ wake: true, command: "prépare" });
    await finish(t, "sess-1");
    t.hear({ wake: true, command: "nouvelle conversation" });
    await tick();
    expect(t.task.command).toBe("prépare"); // no task started for the phrase
    expect(t.spoken.at(-1)).toBe("了。新しい会話を始めます。");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "envoie" });
    expect(t.task.context).toBeUndefined();
  });

  it("quick commands and growth phrases do not break the thread", async () => {
    const t = setup({ now: () => 0 });
    t.hear({ wake: true, command: "prépare" });
    await finish(t, "sess-1");
    t.hear({ wake: true, command: "lance YouTube" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "envoie" });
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

  it("the first request of a conversation is not marked as a continuation", () => {
    const t = setup({ now: () => 0 });
    t.hear({ wake: true, command: "analyse" });
    expect(t.views.at(-1)?.continued).toBe(false);
  });
});

describe("voice log", () => {
  it("reports every heard phrase with what was understood and what the Sage did", () => {
    const log: HeardLogEntry[] = [];
    const t = setup({ now: () => Date.UTC(2026, 8, 26, 16, 42, 5), onHeardLog: (e) => log.push(e) });
    t.hear({ text: "on regarde un film" });
    t.hear({ text: "Grand Sage, analyse ce projet", wake: true, command: "analyse ce projet" });
    expect(log).toEqual([
      { at: Date.UTC(2026, 8, 26, 16, 42, 5), text: "on regarde un film", understood: "—", outcome: "ignoré (pas de « Grand Sage »)" },
      { at: Date.UTC(2026, 8, 26, 16, 42, 5), text: "Grand Sage, analyse ce projet", understood: "éveil ✓ · commande : analyse ce projet",
        outcome: "tâche lancée" },
    ]);
  });

  it("other inputs are not logged", () => {
    const log: HeardLogEntry[] = [];
    const t = setup({ onHeardLog: (e) => log.push(e) });
    t.orch.dispatch({ type: "hotkey" });
    expect(log).toEqual([]);
  });
});

describe("reload by voice", () => {
  it("\"recharge-toi\" says so, then reloads once the phrase has been heard", async () => {
    let reloads = 0;
    const t = setup({ onReload: () => { reloads++; } });
    t.hear({ wake: true, command: "recharge-toi" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。再起動します。");
    expect(reloads).toBe(0); // not before the announcement has been spoken
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(reloads).toBe(1);
    expect(t.task.command).toBe(""); // no Claude task
  });

  it("reloads anyway when the announcement is cut by Escape", async () => {
    let reloads = 0;
    const t = setup({ onReload: () => { reloads++; } });
    t.hear({ wake: true, command: "recharge-toi" });
    await tick();
    t.orch.dispatch({ type: "escape" });
    expect(reloads).toBe(1);
  });
});

describe("time", () => {
  it("\"quelle heure est-il\" is answered at once, without Claude", async () => {
    const t = setup({ now: () => new Date(2026, 8, 26, 23, 45).getTime() });
    t.hear({ wake: true, command: "quelle heure est-il ?" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。現在、23時45分です。");
    expect(t.task.command).toBe("");
  });
});

describe("Notice", () => {
  it("the announcement subtitle starts like the Sage speaks: 告 Notice, 解 Réponse", async () => {
    const t = setup();
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.views.at(-1)?.subtitle).toEqual({ jp: "解。二つです。", fr: "Réponse : Il y en a deux." });
  });
});

describe("learned memory", () => {
  function withMemory(seed: Partial<MemoryData> = {}, now = () => 0) {
    const growthStore = { data: { ...EMPTY_GROWTH }, saves: 0 };
    const memStore = { data: { ...EMPTY_MEMORY, ...seed } as MemoryData, saves: 0 };
    const growth: GrowthPort = {
      load: () => growthStore.data, save: (d) => { growthStore.data = d; growthStore.saves++; }, objectif: 100_000, warning: null,
      findApp: () => null, lookupSite: async () => null,
    };
    const memory: MemoryPort = { load: () => memStore.data, save: (m) => { memStore.data = m; memStore.saves++; }, warning: null, projectDir: "/p" };
    let changed = 0;
    const t = setup({ growth, memory, now, onMemoryChanged: () => { changed++; } });
    return { ...t, growthStore, memStore, changed: () => changed };
  }
  const learnedTask = async (t: ReturnType<typeof setup>, apprentissages: object, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status, apprentissages } as never, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // the task's announcement ends
    await tick();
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

  it("« oublie ça » within 2 minutes takes it back; later, there is nothing recent", async () => {
    let clock = 0;
    const t = withMemory({}, () => clock);
    t.hear({ wake: true, command: "analyse" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    t.orch.speechDone(t.plays.at(-1)!.id);
    clock = 60_000;
    t.hear({ wake: true, command: "oublie ça" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。忘れました。");
    expect(t.growthStore.data.preferences).toEqual([]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "oublie ça" }); // twice: nothing left to take back
    await tick();
    expect(t.spoken.at(-1)).toBe("告。最近の記憶はありません。");
  });

  it("« oublie ça » after 2 minutes erases nothing", async () => {
    let clock = 0;
    const t = withMemory({}, () => clock);
    t.hear({ wake: true, command: "analyse" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    t.orch.speechDone(t.plays.at(-1)!.id);
    clock = 121_000;
    t.hear({ wake: true, command: "oublie ça" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。最近の記憶はありません。");
    expect(t.growthStore.data.preferences).toHaveLength(1);
  });

  it("« oublie que » also looks in the lessons; « qu'as-tu appris sur ce projet » reads the summary", async () => {
    const t = withMemory({ lecons: [{ texte: "ne pas modifier .env", projet: "/p", date: "d" }], projets: { "/p": { resume: "Projet Node.", maj: "d" } } });
    t.hear({ wake: true, command: "oublie que il ne faut pas modifier .env" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。忘れました。");
    expect(t.memStore.data.lecons).toEqual([]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "qu'est-ce que tu as appris sur ce projet" });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Projet Node.");
  });

  it("observes habits from tasks and quick commands", async () => {
    const t = withMemory({}, () => new Date(2026, 8, 27, 9).getTime());
    t.hear({ wake: true, command: "lance YouTube" });
    await tick();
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
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.memStore.saves).toBe(1); // only the habit of the command
    expect(t.growthStore.data.preferences).toEqual([]);
  });
});

describe("consciousness", () => {
  function withJournal(opts: { now?: () => number; narrate?: (j: string[], p: string, t: string) => Promise<{ jp: string; fr: string } | null>;
    seed?: Partial<JournalData>; growth?: Partial<import("../growth.js").GrowthData> } = {}) {
    const growthStore = { data: { ...EMPTY_GROWTH, ...opts.growth } };
    const journalStore = { data: { ...EMPTY_JOURNAL, ...opts.seed } as JournalData };
    const growth: GrowthPort = { load: () => growthStore.data, save: (d) => { growthStore.data = d; }, objectif: 100_000, warning: null,
      findApp: () => null, lookupSite: async () => null };
    const memory: MemoryPort = { load: () => EMPTY_MEMORY, save: () => {}, warning: null, projectDir: "/p" };
    const journal: JournalPort = { load: () => journalStore.data, save: (j) => { journalStore.data = j; }, warning: null };
    const t = setup({ growth, memory, journal, now: opts.now ?? (() => new Date(2026, 8, 27, 10).getTime()), narrate: opts.narrate });
    return { ...t, journalStore, growthStore };
  }
  const endTask = async (t: ReturnType<typeof setup>, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status }, estimatedCostUsd: 0 });
    await tick();
  };

  it("writes the task, the first time on a project, into the journal", async () => {
    const t = withJournal();
    t.hear({ wake: true, command: "analyse ce projet" });
    await endTask(t);
    expect(t.journalStore.data.entries.map((e) => [e.type, e.texte, e.issue])).toEqual([
      ["projet", "/p", undefined], ["tache", "analyse ce projet", "reussie"]]);
  });

  it("makes a rare remark after the announcement, never during the task", async () => {
    const t = withJournal({ now: () => new Date(2026, 8, 27, 2, 10).getTime() }); // 2 am
    t.hear({ wake: true, command: "analyse" });
    await endTask(t);
    expect(t.spoken).not.toContain("告。午前2時です。"); // not before the task's announcement ends
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.spoken.at(-1)).toBe("告。午前2時です。");
    expect(t.journalStore.data.remarques.types).toEqual(["nuit"]);
  });

  it("persists a blocked milestone and announces it once after a restart", async () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    let saved: JournalData = { ...structuredClone(EMPTY_JOURNAL), remarques: {
      derniere: new Date(2026, 8, 27, 9, 30).toISOString(), jour: "2026-09-27", types: ["nuit"],
    } };
    const growthStore = { data: { ...structuredClone(EMPTY_GROWTH), compteurs: { ...EMPTY_COUNTERS, taches: 9 } } };
    const growth: GrowthPort = { load: () => growthStore.data, save: (d) => { growthStore.data = d; }, objectif: 100_000,
      warning: null, findApp: () => null, lookupSite: async () => null };
    const journal: JournalPort = { load: () => structuredClone(saved), save: (j) => { saved = structuredClone(j); }, warning: null };
    const first = setup({ growth, journal, now: () => clock });
    first.hear({ wake: true, command: "analyse" });
    await endTask(first);
    expect(saved.remarques.pending).toContainEqual({ type: "cap", n: 10, date: new Date(2026, 8, 27, 10).toISOString() });
    clock += 60 * 60 * 1000;
    const next = setup({ growth, journal, now: () => clock });
    next.hear({ wake: true, command: "analyse autre chose" });
    await endTask(next);
    next.orch.speechDone(next.plays.at(-1)!.id);
    await tick();
    expect(next.spoken).toContain("告。10件目のタスクを完了しました。");
    next.orch.speechDone(next.plays.at(-1)!.id);
    next.hear({ wake: true, command: "analyse encore" });
    await endTask(next);
    next.orch.speechDone(next.plays.at(-1)!.id);
    await tick();
    expect(next.spoken.filter((line) => line === "告。10件目のタスクを完了しました。")).toHaveLength(1);
    expect(saved.remarques.pending ?? []).not.toContainEqual({ type: "cap", n: 10, date: new Date(2026, 8, 27, 10).toISOString() });
  });

  it("tells what it lived, with Claude, then falls back to a local summary", async () => {
    const t = withJournal({ narrate: async (j, p, ton) => (j.length && p === "aujourd'hui" && ton.startsWith("Ton :")
      ? { jp: "解。今日は解析をしました。", fr: "Aujourd'hui, j'ai analysé ton projet." } : null) });
    t.hear({ wake: true, command: "analyse ce projet" });
    await endTask(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "qu'as-tu vécu aujourd'hui" });
    await tick(); await tick();
    expect(t.spoken.at(-1)).toBe("解。今日は解析をしました。");
    const u = withJournal({ narrate: async () => null });
    u.hear({ wake: true, command: "qu'as-tu vécu hier" });
    await tick(); await tick();
    expect(u.spoken.at(-1)).toBe("告。特筆すべき出来事はありません。");
  });

  it("Escape cancels the narration: no late announcement", async () => {
    let finish: (v: { jp: string; fr: string } | null) => void = () => {};
    const t = withJournal({ narrate: () => new Promise((r) => { finish = r; }),
      seed: { entries: [{ date: new Date(2026, 8, 27, 9).toISOString(), type: "tache", texte: "a", issue: "reussie" }] } });
    t.hear({ wake: true, command: "raconte ta journée" });
    expect(t.orch.phase).toBe("reflexion");
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。中止しました。");
    const count = t.spoken.length;
    finish({ jp: "解。遅い。", fr: "trop tard" });
    await tick();
    expect(t.spoken).toHaveLength(count);
  });

  it("shows its inner state in the view and the Mémoire window", async () => {
    const at = (h: number) => new Date(2026, 8, 27, h).toISOString();
    const t = withJournal({ seed: { entries: [
      { date: at(9), type: "tache", texte: "a", issue: "echouee" }, { date: at(9), type: "tache", texte: "b", issue: "echouee" }] } });
    t.orch.refresh();
    expect(t.views.at(-1)?.mood).toBe("preoccupe");
    expect(t.orch.memorySnapshot()?.etat).toBe("préoccupé");
  });

  it("gives Claude the tone of its current stage", () => {
    const t = withJournal({ growth: { points: 60_000 } });
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.memory?.ton).toContain("attentif");
  });
});

describe("consciousness review fixes", () => {
  it("forgetting leaves no forgotten text in the journal", async () => {
    const journalStore = { data: { ...EMPTY_JOURNAL, entries: [{ date: new Date(2026, 8, 27, 9).toISOString(), type: "appris" as const, texte: "le code du wifi est X" }] } as JournalData };
    const growthStore = { data: { ...EMPTY_GROWTH, preferences: [{ texte: "le code du wifi est X", date: "d" }] } };
    const growth: GrowthPort = { load: () => growthStore.data, save: (d) => { growthStore.data = d; }, objectif: 100_000, warning: null,
      findApp: () => null, lookupSite: async () => null };
    const memory: MemoryPort = { load: () => EMPTY_MEMORY, save: () => {}, warning: null, projectDir: "/p" };
    const journal: JournalPort = { load: () => journalStore.data, save: (j) => { journalStore.data = j; }, warning: null };
    const t = setup({ growth, memory, journal, now: () => new Date(2026, 8, 27, 10).getTime() });
    t.hear({ wake: true, command: "oublie que le code du wifi est X" });
    await tick();
    expect(JSON.stringify(journalStore.data)).not.toContain("wifi");
    expect(journalStore.data.entries.at(-1)).toMatchObject({ type: "oubli", texte: "un fait" });
  });

  it("the orb's mood goes back to rest by itself once the 2 hours are over", async () => {
    vi.useFakeTimers();
    try {
      let clock = new Date(2026, 8, 27, 10).getTime();
      const at = (h: number) => new Date(2026, 8, 27, h).toISOString();
      const journalStore = { data: { ...EMPTY_JOURNAL, entries: [
        { date: at(9), type: "tache" as const, texte: "a", issue: "echouee" as const }, { date: at(9), type: "tache" as const, texte: "b", issue: "echouee" as const }] } as JournalData };
      const journal: JournalPort = { load: () => journalStore.data, save: () => {}, warning: null };
      const t = setup({ journal, now: () => clock });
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
    const self: SelfPort = {
      readListen: () => ({ silenceMs: 700, variants: [] }), confirmation: () => "toujours",
      addWakeVariant: (v) => { written.push(`variante:${v}`); }, setSilenceMs: (ms) => { written.push(`silence:${ms}`); },
      setConfirmation: (v) => { written.push(`confirmation:${v}`); }, readBacklog: () => null, readLog: () => null, ...over.self,
    };
    const suggestions: SuggestionsPort = { load: () => store.data, save: (d) => { store.data = d; }, warning: null };
    let ready: ImprovementView | null = null;
    let updates = 0;
    const improve: ImprovePort = {
      prepare: async (id) => `/copies/${id}`, verify: async () => ({ ok: true, reason: "" }), diff: async () => "app/a.ts | 2 +-",
      accept: async () => ({ ok: true, reason: "" }), discard: async () => {}, publish: async () => ({ ok: true, reason: "" }), ...over.improve,
    };
    const journal: JournalPort = { load: () => EMPTY_JOURNAL, save: () => {}, warning: null };
    let reloads = 0;
    const t = setup({ suggestions, self, improve, journal, now: over.now ?? (() => new Date(2026, 8, 27, 10).getTime()),
      onImprovementReady: (v) => { ready = v; }, onUpdateRequested: () => { updates++; }, onReload: () => { reloads++; },
      suggestTimeoutMs: over.suggestTimeoutMs });
    return { ...t, store, written, ready: () => ready, updates: () => updates, reloads: () => reloads };
  }
  const seedVariant = () => ({ observations: { variantes: { "de vansage": ["2026-09-25T08:00:00.000Z", "2026-09-26T08:00:00.000Z", "2026-09-27T07:00:00.000Z"] }, coupures: [], confirmations: [] } });

  it("observes a mis-hearing followed by the right name within 10 s", () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const t = withSuggestions({ now: () => clock });
    t.hear({ text: "De Vansage, lance les tests" });
    clock += 4000;
    t.hear({ wake: true, command: "lance les tests" });
    expect(t.store.data.observations.variantes["de vansage"]).toHaveLength(1);
  });

  it("proposes a detected suggestion by voice after an announcement, and applies it on « oui »", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    expect(t.orch.suggestionsSnapshot().map((s) => s.cle)).toEqual(["variante:de vansage"]);
    t.hear({ wake: true, command: "quelle heure est-il" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // the announcement ends
    await tick();
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "suggestion", detail: "Ajouter « de vansage » comme variante de mon nom" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.written).toEqual(["variante:de vansage"]);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
    expect(t.spoken.at(-1)).toBe("了。設定を変更しました。");
  });

  it("a refused suggestion is kept as refused; nothing is written", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    t.orch.refuseSuggestion(t.orch.suggestionsSnapshot()[0].id);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("refusee");
    expect(t.written).toEqual([]);
  });

  it("a « cause » suggestion accepted from the window during a task waits for rest", async () => {
    const t = withSuggestions({ seed: { items: [{ id: "c1", cle: "cause:x", famille: "projet", titre: "Chercher pourquoi « x » échoue", detail: "",
      etat: "nouvelle", date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.orch.acceptSuggestion("c1");
    expect(t.task.command).toBe("analyse");
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.task.command).toBe("Cherche pourquoi « x » échoue et explique la cause probable.");
  });

  it("a code suggestion works in a copy, is verified, then waits for « Accepter » before merging and updating", async () => {
    const t = withSuggestions({ seed: { items: [{ id: "k1", cle: "code:backlog:x", famille: "code", titre: "Améliorer mon code : x", detail: "",
      etat: "nouvelle", date: "d", maj: "d", action: { type: "code", source: "backlog", ligne: "x" } }] } });
    t.orch.acceptSuggestion("k1");
    await tick(); await tick();
    expect(t.task.workdir).toBe("/copies/k1");
    expect(t.task.command).toContain("x");
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, fr: "J'ai corrigé x." }, estimatedCostUsd: 0 });
    await tick(); await tick();
    expect(t.ready()).toEqual({ id: "k1", titre: "Améliorer mon code : x", resume: "J'ai corrigé x.", diff: "app/a.ts | 2 +-" });
    expect(t.updates()).toBe(0); // nothing merged yet
    expect(await t.orch.acceptImprovement("k1")).toEqual({ ok: true, reason: "" });
    expect(t.updates()).toBe(0); // the window stays open for « Publier »
    t.orch.updateAfterImprovement();
    expect(t.updates()).toBe(1);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
  });

  it("failing checks discard the copy and mark it failed", async () => {
    let discarded = "";
    const t = withSuggestions({ improve: { verify: async () => ({ ok: false, reason: "tests rouges" }), discard: async (d) => { discarded = d; } },
      seed: { items: [{ id: "k2", cle: "code:log:y", famille: "code", titre: "t", detail: "", etat: "nouvelle", date: "d", maj: "d",
        action: { type: "code", source: "log", ligne: "y" } }] } });
    t.orch.acceptSuggestion("k2");
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick(); await tick();
    expect(discarded).toBe("/copies/k2");
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("echouee");
    expect(t.ready()).toBeNull();
  });

  const item = (id: string, action: Suggestion["action"], famille: Suggestion["famille"] = "code") =>
    ({ id, cle: `${action.type}:${id}`, famille, titre: `t ${id}`, detail: "", etat: "nouvelle" as const, date: "d", maj: "d", action });
  const proposeByVoice = async (t: ReturnType<typeof withSuggestions>) => {
    t.hear({ wake: true, command: "quelle heure est-il" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
  };

  it("C1: « oui » by voice to a « cause » suggestion starts the task at once; it is done when the task ends", async () => {
    const t = withSuggestions({ seed: { items: [item("c2", { type: "cause", commande: "x" }, "projet")] } });
    await proposeByVoice(t);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.task.command).toBe("Cherche pourquoi « x » échoue et explique la cause probable.");
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("acceptee");
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
  });

  it("I1: only one improvement at a time, even when two are accepted back to back", async () => {
    let prepared = 0;
    const t = withSuggestions({ improve: { prepare: async (id) => { prepared++; return `/copies/${id}`; } },
      seed: { items: [item("k3", { type: "code", source: "backlog", ligne: "a" }), item("k4", { type: "code", source: "backlog", ligne: "b" })] } });
    t.orch.acceptSuggestion("k3");
    t.orch.acceptSuggestion("k4");
    await tick(); await tick();
    expect(prepared).toBe(1);
    expect(t.orch.suggestionsSnapshot().find((s) => s.id === "k4")?.etat).toBe("echouee");
  });

  const readyImprovement = async (improve: Partial<ImprovePort>) => {
    const t = withSuggestions({ improve, seed: { items: [item("k5", { type: "code", source: "backlog", ligne: "x" })] } });
    t.orch.acceptSuggestion("k5");
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick(); await tick();
    return t;
  };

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

  it("I2: publishing is possible once, right after a successful merge", async () => {
    let pushed = 0;
    const t = await readyImprovement({ publish: async () => { pushed++; return { ok: true, reason: "" }; } });
    expect((await t.orch.publishImprovement()).ok).toBe(false); // not merged yet
    await t.orch.acceptImprovement("k5");
    expect((await t.orch.publishImprovement()).ok).toBe(true);
    expect((await t.orch.publishImprovement()).ok).toBe(false);
    expect(pushed).toBe(1);
  });

  it("I4: a reload waits for the suggested task queued behind it", async () => {
    const t = withSuggestions({ seed: { items: [item("v1", { type: "variante", texte: "de vansage" }, "reglage"),
      item("c3", { type: "cause", commande: "x" }, "projet")] } });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.orch.acceptSuggestion("v1");
    t.orch.acceptSuggestion("c3");
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    for (let i = 0; i < 3 && t.task.command === "analyse"; i++) { t.orch.speechDone(t.plays.at(-1)!.id); await tick(); }
    expect(t.task.command).toBe("Cherche pourquoi « x » échoue et explique la cause probable.");
    expect(t.reloads()).toBe(0);
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.reloads()).toBe(1);
  });

  it("I9: Escape on a voice suggestion puts it off, it is not refused", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    await proposeByVoice(t);
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("nouvelle");
    expect(t.phases.at(-1)).not.toBe("confirmation");
  });

  it("I9: an unanswered voice suggestion is put off after a while and the Sage returns to rest", async () => {
    const t = withSuggestions({ seed: seedVariant(), suggestTimeoutMs: 20 });
    t.orch.detectAll();
    await proposeByVoice(t);
    await new Promise((r) => setTimeout(r, 40));
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("nouvelle");
    expect(t.phases.at(-1)).not.toBe("confirmation");
  });

  it("I9: refusing only applies to a new suggestion", () => {
    const t = withSuggestions({ seed: { items: [{ ...item("f1", { type: "cause", commande: "x" }, "projet"), etat: "faite" as const }] } });
    t.orch.refuseSuggestion("f1");
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
  });

  it("I2: a failed push can be tried again", async () => {
    let tries = 0;
    const t = await readyImprovement({ publish: async () => (++tries === 1 ? { ok: false, reason: "hors ligne" } : { ok: true, reason: "" }) });
    await t.orch.acceptImprovement("k5");
    expect((await t.orch.publishImprovement()).ok).toBe(false);
    expect((await t.orch.publishImprovement()).ok).toBe(true);
  });

  it("I3: after a restart, nothing stays « acceptée »: the work in flight was lost", () => {
    const t = withSuggestions({ seed: { items: [{ ...item("k6", { type: "code", source: "backlog", ligne: "x" }), etat: "acceptee" as const },
      { ...item("c4", { type: "cause", commande: "x" }, "projet"), etat: "acceptee" as const }] } });
    expect(t.orch.suggestionsSnapshot().map((s) => s.etat)).toEqual(["echouee", "echouee"]);
  });
  it("« améliore-toi » improves the next unchecked line of ameliorations.md", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "# A\n- [x] faite\n- [ ] corriger la ligne fine\n- [ ] autre\n" } });
    t.hear({ wake: true, command: "améliore-toi" });
    await tick(); await tick();
    expect(t.task.workdir).toMatch(/^\/copies\//);
    expect(t.task.command).toContain("corriger la ligne fine");
  });

  it("« améliore-toi » with nothing left says so", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "# A\n- [x] faite\n" } });
    t.hear({ wake: true, command: "améliore-toi" });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Rien à améliorer");
    expect(t.task.workdir).toBeUndefined();
  });

  it("« Grand Sage, menu » shows the ring with the current values", async () => {
    const t = withSuggestions({ self: { readBacklog: () => "- [ ] a\n- [ ] b\n- [x] c\n", confirmation: () => "risque" } });
    t.hear({ wake: true, command: "menu" });
    await tick();
    const m = t.views.at(-1)?.menu;
    expect(m?.page).toBe("main");
    expect(m?.items.map((x) => x.key)).toEqual(["croissance", "confirmations", "memoire", "amelioration", "recharger", "majour"]);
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
  const begin = (t: ReturnType<typeof setup>) => {
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "mode", mode: "execution" });
  };
  const failAttempt = async (t: ReturnType<typeof setup>) => {
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // « 失敗。再度実行します。» ends
    await tick();
  };

  it("a failure resumes the same session asking to fix the cause, in the same mode", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe("La tentative précédente a échoué : Le build casse encore. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3.");
    expect(t.task.context).toEqual({ sessionId: "sess-9", previous: "répare le build" });
    expect(t.task.extra).toEqual({ mode: "execution", acceptAll: false });
    expect(t.spoken).toContain("失敗。再度実行します。");
  });

  it("success on the second attempt is reported as such, and counted once", async () => {
    const entries: JournalEntry[] = [];
    const t = setup({ journal: { load: () => EMPTY_JOURNAL, save: (j) => { entries.splice(0, entries.length, ...j.entries); }, warning: null } });
    begin(t);
    await failAttempt(t);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-9" });
    t.task.emit({ type: "done", mode: "execution", summary: OK, estimatedCostUsd: 0 });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Réussi à la 2ᵉ tentative. Build réparé.");
    const taches = entries.filter((e) => e.type === "tache");
    expect(taches).toHaveLength(1);
    expect(taches[0]).toMatchObject({ issue: "reussie", tentatives: 2 });
  });

  it("stops after 3 attempts with the final failure", async () => {
    const t = setup();
    begin(t);
    await failAttempt(t);
    await failAttempt(t);
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(3);
    expect(t.orch.phase).toBe("annonce");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("(après 3 tentatives)");
  });

  it("no retry after a refused or unanswered confirmation", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    t.task.emit({ type: "confirmed", id: "c1", ok: false }); // timed out
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(1);
    expect(t.orch.phase).toBe("annonce");
  });

  it("Escape while the failure is announced stops everything: no new attempt", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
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
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier", auto: true });
    t.orch.dispatch({ type: "click", id: "c1", ok: true, all: true });
    await answer;
    t.task.emit({ type: "confirmed", id: "c1", ok: true });
    await failAttempt(t);
    expect(t.task.extra).toEqual({ mode: "execution", acceptAll: true });
  });

  it("an improvement of the Sage's own code is never retried", async () => {
    const t = setup();
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.task.runs).toBe(1);
  });

  it("I-1: a stop between attempts counts the actions already done and closes the task like any stop", async () => {
    const t = setup();
    begin(t);
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit a.ts" });
    t.task.emit({ type: "tool", tool: "Edit", detail: "Edit b.ts" });
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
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
  type Data = import("../growth.js").GrowthData;
  const growthPort = (seed: Partial<Data>) => {
    const p = { data: { ...EMPTY_GROWTH, ...seed } as Data, objectif: 5, warning: null as string | null,
      load: () => p.data, save: (d: Data) => { p.data = d; }, findApp: () => null, lookupSite: async () => null as string | null };
    return p;
  };
  const ready = (over: Record<string, unknown> = {}, seed: Partial<Data> = { points: 10 }) => {
    let evolved = 0;
    const g = growthPort(seed);
    const t = setup({ growth: g, onEvolved: () => { evolved++; }, stepScale: 0, ...over });
    return { t, g, evolved: () => evolved };
  };
  const toQuestion = async (t: ReturnType<typeof setup>) => {
    t.orch.flushAnnouncements();
    await tick(); await tick();
  };
  const steps = (t: ReturnType<typeof setup>) =>
    t.views.map((v) => (v.celebration?.kind === "evolution" ? v.celebration.step : null)).filter(Boolean);

  it("« oui » records the evolution at once, plays every step, then the Sage is Raphael", async () => {
    const { t, g, evolved } = ready();
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    expect(g.data.evolution).not.toBeNull(); // saved at « oui », before any step: a crash keeps it
    for (let i = 0; i < 100 && steps(t).at(-1) !== "emb"; i++) await tick(10); // every step (durations × 0) has its own timer
    expect(steps(t)).toContain("tiles2");
    expect(steps(t).at(-1)).toBe("emb");
    expect(t.spoken).toContain("world:了。");
    t.orch.speechDone(t.plays.at(-1)!.id); // the final line ends
    await tick();
    expect(t.orch.phase).toBe("veille");
    expect(t.views.at(-1)?.growth?.evolved).toBe(true);
    expect(evolved()).toBe(1);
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
  });

  it("stop during the sequence jumps to the emblem", async () => {
    const { t } = ready({ stepScale: 1 });
    t.orch.flushAnnouncements();
    await tick(2300); // the 告 card, then the question
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick();
    t.hear({ wake: true, stop: true });
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "evolution", step: "emb" });
  });

  it("an already evolved Sage is never asked", async () => {
    const { t } = ready({}, { points: 10, evolution: "2026-01-01T00:00:00.000Z" });
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm ?? null).toBeNull();
  });

  it("I1: during the sequence, a task or an announcement waits: nothing cuts it", async () => {
    const { t } = ready({ stepScale: 1 });
    t.orch.flushAnnouncements();
    await tick(2300);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    await tick();
    const runs = t.task.runs;
    t.orch.dispatch({ type: "run", command: "Cherche pourquoi « x » échoue" });
    t.orch.showGrowth();
    await tick();
    expect(t.task.runs).toBe(runs);
    expect(t.views.at(-1)?.celebration?.kind).toBe("evolution");
  });

  it("I3: a command on the offer wins; the offer is not postponed", async () => {
    const { t, g } = ready({ stepScale: 0 });
    await toQuestion(t);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    t.hear({ wake: true, command: "analyse ce projet" });
    await tick();
    expect(t.task.command).toBe("analyse ce projet");
    expect(g.data.evolutionReportee).toBeNull();
  });

  it("M1: a step without a line shows no old subtitle", async () => {
    const { t } = ready();
    await toQuestion(t);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    for (let i = 0; i < 100 && steps(t).at(-1) !== "emb"; i++) await tick(10);
    const tiles = t.views.filter((v) => v.celebration?.kind === "evolution" && v.celebration.step === "tiles");
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((v) => v.subtitle === null)).toBe(true);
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
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: { status: "failure", jp: "告。失敗しました。", fr: "x", chips: [] }, estimatedCostUsd: 0 });
    await tick(40);
    expect(t.task.runs).toBe(2);
  });

  it("a failure that cannot be retried now (another announcement on screen) closes the task normally", async () => {
    const entries: JournalEntry[] = [];
    const t = setup({ journal: { load: () => EMPTY_JOURNAL, save: (j) => { entries.splice(0, entries.length, ...j.entries); }, warning: null } });
    t.hear({ wake: true, command: "répare le build" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s" });
    t.orch.announce({ jp: "告。更新しました。", fr: "Mise à jour." }); // still thinking: the reducer lets it through
    t.task.emit({ type: "done", mode: "execution", summary: { status: "failure", jp: "告。失敗しました。", fr: "Le build casse." }, estimatedCostUsd: 0 } as never);
    await tick();
    expect(t.views.at(-1)?.outcome?.type).toBe("done");
    expect(entries.filter((e) => e.type === "tache")).toHaveLength(1);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.command).toBe("analyse"); // not blocked by an orphan task
  });
});

describe("priorité moyenne", () => {
  it("the Mémoire window is refreshed after « retiens que »", async () => {
    let changed = 0;
    const g = { data: { ...EMPTY_GROWTH }, objectif: 100_000, warning: null as string | null,
      load() { return this.data; }, save(d: typeof EMPTY_GROWTH) { this.data = d; }, findApp: () => null, lookupSite: async () => null as string | null };
    const t = setup({ growth: g, onMemoryChanged: () => { changed++; } });
    t.hear({ wake: true, command: "retiens que je travaille en TypeScript" });
    await tick();
    expect(changed).toBeGreaterThan(0);
  });

  it("« tout oublier » also ends the current conversation: the next request starts afresh", async () => {
    const data = { ...EMPTY_GROWTH };
    const t = setup({ memory: { load: () => EMPTY_MEMORY, save: () => {}, warning: null, projectDir: "/p" } as never,
      growth: { objectif: 100_000, warning: null, load: () => data, save: () => {}, findApp: () => null, lookupSite: async () => null } as never });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.orch.forgetAllMemory();
    t.hear({ wake: true, command: "et ensuite ?" });
    expect(t.task.context).toBeUndefined();
  });

  it("an improvement of the Sage's own code does not count as the user's task", async () => {
    const entries: JournalEntry[] = [];
    const data = { ...EMPTY_GROWTH };
    const saved: Array<typeof EMPTY_GROWTH> = [];
    const t = setup({ journal: { load: () => EMPTY_JOURNAL, save: (j) => { entries.splice(0, entries.length, ...j.entries); }, warning: null },
      growth: { objectif: 100_000, warning: null, load: () => data, save: (d: typeof EMPTY_GROWTH) => { saved.push(d); }, findApp: () => null, lookupSite: async () => null } as never });
    t.orch.dispatch({ type: "run", command: "Amélioration : x", prompt: "p", workdir: "/copies/k1" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = t.task.confirmer!({ id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await answer;
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(saved).toEqual([]); // no points, no confirmation counted
    expect(entries.filter((e) => e.type === "tache")).toEqual([]);
  });

  it("« évolue » leaves the proposal already on screen pending until an explicit yes", async () => {
    let data = { ...EMPTY_GROWTH, points: 10 };
    const growth: GrowthPort = { objectif: 5, warning: null, load: () => data, save: (d) => { data = d; },
      findApp: () => null, lookupSite: async () => null };
    const t = setup({ growth, stepScale: 0 });
    t.hear({ wake: true, command: "évolue" });
    for (let i = 0; i < 50 && t.views.at(-1)?.confirm?.id !== "evolution"; i++) await tick(5);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    t.orch.speechDone(t.plays.at(-1)!.id);
    const spoken = [...t.spoken];
    t.hear({ wake: true, command: "évolue" });
    await tick();
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
    expect(t.spoken).toEqual(spoken);
    expect(data.evolution).toBeNull();
    expect(t.task.runs).toBe(0);
    t.orch.dispatch({ type: "click", id: "evolution", ok: true });
    expect(data.evolution).not.toBeNull();
    t.orch.dispatch({ type: "escape" });
  });

  it("« évolue » offers the evolution now, even within the 24 h after a « non »", async () => {
    const data = { ...EMPTY_GROWTH, points: 10, evolutionReportee: new Date().toISOString() };
    const g = { objectif: 5, warning: null, load: () => data, save: () => {}, findApp: () => null, lookupSite: async () => null };
    const t = setup({ growth: g as never, stepScale: 0 });
    t.hear({ wake: true, command: "évolue" });
    for (let i = 0; i < 50 && t.views.at(-1)?.confirm?.id !== "evolution"; i++) await tick(5);
    expect(t.views.at(-1)?.confirm?.id).toBe("evolution");
  });
});

describe("compétences — bonus", () => {
  const FAIL = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
  function withOwned(ids: string[], extra: Parameters<typeof setup>[0] = {}) {
    const store = { data: { ...EMPTY_GROWTH, competences: ids.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) } as GrowthData };
    const growth: GrowthPort = { load: () => store.data, save: (d) => { store.data = d; }, objectif: 1e9, warning: null,
      findApp: () => null, lookupSite: async () => null };
    return { ...setup({ growth, ...extra }), store };
  }
  const begin = (t: ReturnType<typeof setup>, command: string, mode: Mode) => {
    t.hear({ wake: true, command });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode });
  };

  it("passes the step and « continuer ? » factors of owned skills to the brain, and nothing else", () => {
    const t = withOwned(["execution-precise", "concentration"]);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.task.extra).toEqual({ facteurs: { etapes: 1.25, continuer: 2 } });
    const u = withOwned([]);
    u.hear({ wake: true, command: "corrige les tests" });
    expect(u.task.extra).toBeUndefined();
  });

  it("Indomptable gives a task 4 attempts", async () => {
    const t = withOwned(["indomptable"]);
    begin(t, "répare le build", "execution");
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    expect(t.views.at(-1)?.retry).toMatchObject({ attempt: 2, max: 4 });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.task.command).toContain("Tentative 2/4.");
  });

  it("with Résistance réseau a network cut is retried once, with a neutral prompt", async () => {
    const t = withOwned(["resistance-reseau"]);
    begin(t, "analyse le projet", "analyse");
    t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe(networkRetryPrompt(2, 3)); // never « Trouve la cause… » for a cut
    expect(t.task.extra).toEqual({ mode: "analyse", acceptAll: false });
    t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false });
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.views.at(-1)?.outcome).toMatchObject({ type: "failed" });
  });

  it("without it a network cut ends the task", async () => {
    const t = withOwned([]);
    begin(t, "analyse le projet", "analyse");
    t.task.emit({ type: "failed", reason: "Erreur : fetch failed", retryable: false });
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
      t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
      await tick();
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
    const store = { data: { ...EMPTY_GROWTH, ...seed, compteurs: { ...EMPTY_COUNTERS, ...c } } as GrowthData };
    const growth: GrowthPort = { load: () => store.data, save: (d) => { store.data = d; }, objectif: 1e9, warning: null,
      findApp: () => null, lookupSite: async () => null };
    return { ...setup({ growth, ...extra }), store };
  }
  const run = async (t: ReturnType<typeof setup>, mode: Mode, tools: BrainEvent[] = []) => {
    t.task.emit({ type: "mode", mode });
    for (const e of tools) t.task.emit(e);
    t.task.emit({ type: "done", mode, summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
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
  });

  it("a request after the keyboard shortcut counts as a keyboard request", async () => {
    const t = withSkills();
    t.orch.dispatch({ type: "hotkey" });
    t.hear({ text: "analyse ce projet" });
    expect(t.store.data.compteurs).toMatchObject({ demandesClavier: 1, demandesVoix: 0 });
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
    t.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, status: "failure", fr: "2 tests échouent." }, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    t.task.emit(TOOLS[0]);
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.store.data.compteurs).toMatchObject({ taches: 1, reprisesReussies: 1, testsRougesVerts: 1, echecs: 0, lectures: 2 });
  });

  it("counts a Notice card for a successful report only, never for a failure report", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, jp: "告。修正しました。" }, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse le projet" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status: "failure", jp: "告。失敗しました。" }, estimatedCostUsd: 0 });
    await tick();
    expect(t.store.data.compteurs.notices).toBe(1);
  });

  it("« améliore-toi » is not an accepted suggestion", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS } as SuggestionsData };
    const self: SelfPort = { readListen: () => ({ silenceMs: 700, variants: [] }), confirmation: () => "toujours", addWakeVariant: () => {},
      setSilenceMs: () => {}, setConfirmation: () => {}, readBacklog: () => "- [ ] Rendre le menu plus lisible", readLog: () => null };
    const improve: ImprovePort = { prepare: async (id) => `/copies/${id}`, verify: async () => ({ ok: true, reason: "" }), diff: async () => "",
      accept: async () => ({ ok: true, reason: "" }), discard: async () => {}, publish: async () => ({ ok: true, reason: "" }) };
    const t = withSkills({}, {}, { suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null }, self, improve });
    t.hear({ wake: true, command: "améliore-toi" });
    await tick();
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
      t.orch.speechDone(t.plays.at(-1)!.id);
      await tick();
    };
    it("one cut retried then success counts 1", async () => {
      const t = withSkills(own("resistance-reseau"));
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      await run(t, "analyse");
      expect(t.store.data.compteurs).toMatchObject({ echecs: 0, echecsReseau: 1, taches: 1 });
    });
    it("two cuts retried then success counts 2", async () => {
      const t = withSkills(own("annulation-reseau"));
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      await cut(t);
      await run(t, "analyse");
      expect(t.store.data.compteurs).toMatchObject({ echecsReseau: 2, taches: 1 });
    });
    it("a retried cut then a final failure counts nothing", async () => {
      const t = withSkills(own("resistance-reseau"));
      t.hear({ wake: true, command: "analyse le projet" });
      await cut(t);
      for (let i = 0; i < 2; i++) { // attempts 2 and 3 fail for good
        t.task.emit({ type: "done", mode: "analyse", summary: { status: "failure", jp: "告。失敗しました。", fr: "Non.", chips: [] }, estimatedCostUsd: 0 });
        await tick();
        t.orch.speechDone(t.plays.at(-1)!.id);
        await tick();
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
    it("an improvement of the Sage counts nothing", async () => {
      const t = withSkills(own("resistance-reseau"));
      t.orch.dispatch({ type: "run", command: "Amélioration : x", workdir: "/tmp/copie" });
      await run(t, "execution");
      expect(t.store.data.compteurs.echecsReseau).toBe(0);
    });
  });

  it("counts refusals, « tout accepter » once per task, and « continuer ? »", async () => {
    const t = withSkills();
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const ask = (id: string, kind: "action" | "continue" = "action") => {
      void t.task.confirmer!({ id, kind, tool: "Edit", detail: `Edit ${id}.ts`, reason: "modification de fichier" }, new AbortController().signal);
      t.task.emit({ type: "confirm", id, kind, tool: "Edit", detail: `Edit ${id}.ts`, reason: "modification de fichier", auto: true });
    };
    ask("c1");
    t.orch.dispatch({ type: "click", id: "c1", ok: false });
    ask("c2");
    t.orch.dispatch({ type: "click", id: "c2", ok: true, all: true });
    ask("c3", "continue");
    t.orch.dispatch({ type: "click", id: "c3", ok: true });
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.store.data.compteurs).toMatchObject({ refus: 1, toutAccepter: 1, delais: 1, confirmations: 3 });
  });

  it("counts the time asked, the menu opened, « Pouvez-vous répéter ? » and accounts", async () => {
    const t = withSkills({}, {}, { listenTimeoutMs: 10 });
    t.hear({ wake: true, command: "quelle heure est-il" });
    await tick();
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
    t.orch.speechDone(t.plays.at(-1)!.id); // the report ends: rest
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "読解 · Lecture", rang: "courante", motif: "acquisition" });
    expect(t.spoken).toContain("獲得。読解。");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "探知 · Recherche" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.phase).toBe("veille");
    expect(t.store.data.competences.map((c) => c.id)).toEqual(["lecture", "recherche"]);
  });

  it("an evolution is announced with 進化 and its effect to come", async () => {
    const t = withSkills({ competences: [{ id: "analyste", date: "2026-09-01T00:00:00.000Z" }] }, { analyses: 99 });
    t.hear({ wake: true, command: "analyse le projet" });
    await run(t, "analyse");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "高速解析 · Analyse rapide", rang: "extraordinaire", motif: "evolution", aVenir: true });
    expect(t.spoken).toContain("進化。高速解析。");
  });

  it("checks the catalogue at start-up", async () => {
    const t = withSkills({}, { heure: 10, menu: 10 });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "時計 · Horloge" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toMatchObject({ kind: "skill", nom: "整理 · Ordre" });
  });

  it("ten encrypted backups give Résistance à la perte", () => {
    const t = withSkills();
    for (let i = 0; i < 10; i++) t.orch.countBackup();
    expect(t.store.data.competences.map((c) => c.id)).toEqual(["resistance-perte"]);
  });

  it("a skill unlocked by the hourly backup at rest is announced at once, not after the next task", async () => {
    const t = withSkills();
    for (let i = 0; i < 10; i++) t.orch.countBackup();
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

  it("an announcement lasts at least its herald (4.2 s; 6.4 s for an Ultime), even when its line is shorter", async () => {
    const t = setup({ heraldScale: 0.02 }); // 84 ms and 128 ms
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
    const store = { data: { ...EMPTY_GROWTH, ...seed } as GrowthData };
    const growth: GrowthPort = { load: () => store.data, save: (d) => { store.data = d; }, objectif: 1e9, warning: null,
      findApp: () => null, lookupSite: async () => null };
    const memory: MemoryPort = { load: () => EMPTY_MEMORY, save: () => {}, warning: null, projectDir: P };
    const clock = { t: day(28) };
    return { ...setup({ growth, memory, now: () => clock.t, nameSkill }), store, clock };
  }
  const analyse = async (t: ReturnType<typeof setup>) => {
    t.hear({ wake: true, command: "analyse ce projet" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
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
    t.orch.speechDone(t.plays.at(-1)!.id); // the report ends
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "開拓 · Éclaireur", rang: "courante", motif: "acquisition", emergente: true });
    expect(t.spoken).toContain("獲得。開拓。");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    const runs = t.task.runs;
    t.hear({ wake: true, command: "Nouvelle route" });
    expect(t.task.runs).toBe(runs + 1);
    expect(t.task.command).toBe("analyse ce projet");
    expect([t.task.workdir, t.task.extra]).toEqual([undefined, undefined]); // exactly the user's task: no copy of the Sage, no bonus, no mode forced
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
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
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
      t.hear({ wake: true, command: "quelle heure est-il" });
      await tick();
      t.orch.speechDone(t.plays.at(-1)!.id);
      await tick();
    };
    await time();
    expect(t.spoken).toContain("告。助言があります。");
    expect(t.views.at(-1)?.subtitle?.fr).toBe("Notice : Conseil : Les erreurs tsc reviennent ici : je vérifie avec tsc avant de dire terminé.");
    expect(t.store.data.dernierConseil).toBe("2026-09-28");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    await time();
    expect(t.spoken.filter((s) => s === "告。助言があります。")).toHaveLength(1);
    expect(t.task.runs).toBe(0);
  });
});

describe("compétences — ce que le Sage sait selon son niveau", () => {
  function withLevel(seed: Partial<GrowthData>) {
    const store = { data: { ...EMPTY_GROWTH, ...seed } as GrowthData };
    const growth: GrowthPort = { load: () => store.data, save: (d) => { store.data = d; }, objectif: 1e9, warning: null,
      findApp: () => null, lookupSite: async () => null };
    return setup({ growth });
  }
  const ask = async (t: ReturnType<typeof setup>, command: string) => {
    t.hear({ wake: true, command });
    await tick();
    const line = { jp: t.spoken.at(-1), fr: t.views.at(-1)?.subtitle?.fr };
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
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
