import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderId } from "../../brain/provider.js";
import type { RouteDecision } from "../../brain/router.js";
import { type BrainPort, ROUTE_WAIT_MS } from "../orchestrator.js";
import { EMPTY_SUGGESTIONS, requestSuggestion } from "../suggestions.js";
import { type T, SUMMARY, askConfirm, endSpeech, finishTask, growthPort, selfPort, setup, tick } from "./orchestratorHarness.js";

const LOCAL: RouteDecision = { target: "local", difficulty: "simple", intent: "fichiers", score: 0.95, why: "simple" };
const MAIN: RouteDecision = { target: "main", difficulty: "complexe", intent: null, score: null, why: "noForm" };
const SIMPLE = "liste les fichiers";
const FAIL = { ...SUMMARY, status: "failure" as const };

/** A route answered by hand: `answer(i, d)` settles the i-th question. */
function pendingRoute() {
  const asked: string[] = [];
  const settle: Array<{ resolve: (d: RouteDecision | null) => void; reject: (e: Error) => void }> = [];
  const route: BrainPort["route"] = (command) => {
    asked.push(command);
    return new Promise((resolve, reject) => settle.push({ resolve, reject }));
  };
  return { asked, route, answer: async (d: RouteDecision | null, i = settle.length - 1) => { settle[i].resolve(d); await tick(); },
    fail: async () => { settle.at(-1)!.reject(new Error("broken")); await tick(); } };
}
const setupRoute = (over: Parameters<typeof setup>[0] = {}) => {
  const r = pendingRoute();
  return { ...setup({ now: () => 0, provider: () => "claude", route: r.route, ...over }), r };
};
const ask = (t: T, command = SIMPLE) => t.hear({ wake: true, command });
const announced = (t: T) => t.views.filter((v, i, all) => v.phase === "annonce" && all[i - 1]?.phase !== "annonce").length;

/** A next step proposed by an earlier report (`suite`), accepted from the suggestions window with `accept`. */
const SUITE = "relis le module date";
function withSuite() {
  const now = new Date("2026-11-08T14:00:00+01:00");
  const { data, id } = requestSuggestion(EMPTY_SUGGESTIONS, { cle: "suite:x", famille: "projet", titre: "x", detail: "x", action: { type: "suite", commande: SUITE } }, now);
  const store = { data };
  const t = setupRoute({ growth: growthPort(), now: () => now.getTime(), self: selfPort(), suggestions: { load: () => store.data, save: (d) => { store.data = d; }, warning: null } });
  return { t, accept: () => t.orch.acceptSuggestion(id!) };
}

afterEach(() => vi.useRealTimers());

describe("routing a request before its task", () => {
  it("a simple request goes to the local AI with its intent", async () => {
    const t = setupRoute();
    ask(t);
    expect(t.r.asked).toEqual([SIMPLE]);
    expect(t.task.runs).toBe(0);
    expect(t.views.at(-1)).toMatchObject({ phase: "reflexion", command: SIMPLE });
    await t.r.answer(LOCAL);
    expect(t.task).toMatchObject({ runs: 1, command: SIMPLE, context: undefined });
    expect(t.task.extra).toMatchObject({ provider: "local", intent: "fichiers" });
    await finishTask(t);
    await endSpeech(t);
    expect(t.orch.phase).toBe("veille");
  });

  it("a main decision keeps the chosen provider", async () => {
    const t = setupRoute({ provider: () => "codex" });
    ask(t);
    await t.r.answer(MAIN);
    expect(t.task.runs).toBe(1);
    expect(t.task.extra?.provider).toBe("codex");
    expect(t.task.extra).not.toHaveProperty("intent");
  });

  it("null, a rejection, a throw or no route port start the task as before", async () => {
    const none = setupRoute();
    ask(none);
    await none.r.answer(null);
    const broken = setupRoute();
    ask(broken);
    await broken.r.fail();
    const thrown = setupRoute({ route: () => { throw new Error("broken"); } });
    ask(thrown);
    const absent = setup({ now: () => 0, provider: () => "claude" });
    ask(absent);
    for (const t of [none, broken, thrown, absent]) {
      expect(t.task.runs).toBe(1); // for the last two, without any wait
      expect(t.task.extra?.provider).toBe("claude");
      expect(t.task.extra).not.toHaveProperty("intent");
    }
  });

  it("a router that never answers lets the request go main after ROUTE_WAIT_MS, once", async () => {
    vi.useFakeTimers();
    const t = setupRoute();
    ask(t);
    await vi.advanceTimersByTimeAsync(ROUTE_WAIT_MS - 1);
    expect(t.task.runs).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.task.runs).toBe(1);
    expect(t.task.extra?.provider).toBe("claude");
    const late = t.r.answer(LOCAL);
    await vi.advanceTimersByTimeAsync(10);
    await late;
    expect(t.task.runs).toBe(1);
    expect(t.task.extra?.provider).toBe("claude");
  });

  it("an answer in time leaves no timer that starts it again", async () => {
    vi.useFakeTimers();
    const t = setupRoute();
    ask(t);
    const answered = t.r.answer(LOCAL);
    await vi.advanceTimersByTimeAsync(ROUTE_WAIT_MS * 3);
    await answered;
    expect(t.task.runs).toBe(1);
  });

  it("a request that continues a conversation is never routed", async () => {
    const t = setupRoute();
    ask(t, "corrige la date");
    await t.r.answer(MAIN);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    await finishTask(t);
    await endSpeech(t);
    ask(t, SIMPLE);
    expect(t.r.asked).toEqual(["corrige la date"]);
    expect(t.task.runs).toBe(2);
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "corrige la date" });
  });

  it("shortcuts, mode words, the Sage's own answers and runs never reach the router", async () => {
    const t = setupRoute();
    ask(t, "lance YouTube");
    await tick();
    await endSpeech(t);
    expect(t.opened).toHaveLength(1);
    ask(t, "quelle heure est-il");
    await tick();
    await endSpeech(t);
    t.hear({ wake: true, command: "mode direct", mode: "direct" });
    await tick();
    await endSpeech(t);
    expect(t.task.runs).toBe(0);
    t.orch.dispatch({ type: "run", command: SIMPLE });
    expect(t.task.runs).toBe(1);
    expect(t.r.asked).toEqual([]);
  });

  // No heard request carries these today. The router reads only the phrase: an improvement of the Sage's own code, another text
  // sent to the brain or a mode already granted must never reach the local AI if one does someday.
  it.each([["workdir", { workdir: "/copies/x" }], ["prompt", { prompt: "corrige le build" }], ["mode", { mode: "execution" }]])(
    "a heard request that carries a %s is never routed", (_name, more) => {
      const t = setupRoute();
      t.hear({ text: "du bruit" }); // the last input is a phrase
      (t.orch as unknown as { run: (e: object) => void }).run({ type: "startTask", command: SIMPLE, ...more });
      expect(t.r.asked).toEqual([]);
      expect(t.task.runs).toBe(1);
      expect(t.task.extra?.provider).toBe("claude");
    });

  it("a retry of a routed task stays local and is not routed again", async () => {
    const t = setupRoute();
    ask(t);
    await t.r.answer(LOCAL);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "loc-1" });
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: FAIL, estimatedCostUsd: 0 });
    await tick();
    await endSpeech(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.extra).toMatchObject({ provider: "local", intent: "fichiers" });
    expect(t.r.asked).toHaveLength(1);
  });

  it("a routed task leaves no conversation to continue", async () => {
    const t = setupRoute();
    ask(t);
    await t.r.answer(LOCAL);
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "loc-1" });
    await finishTask(t);
    await endSpeech(t);
    ask(t, "corrige la date");
    await t.r.answer(MAIN);
    expect(t.task.runs).toBe(2);
    expect(t.task.context).toBeUndefined();
  });
});

describe("something happens while the router decides", () => {
  it.each([
    ["Escape", (t: T) => t.orch.dispatch({ type: "escape" })],
    ["« stop »", (t: T) => t.hear({ wake: true, stop: true, command: "stop" })],
  ])("%s ends the request once, and the late answer starts nothing", async (_name, stop) => {
    const t = setupRoute();
    ask(t);
    stop(t);
    await tick();
    expect(announced(t)).toBe(1);
    stop(t); // the second one only closes the announcement
    await tick();
    expect(announced(t)).toBe(1);
    await t.r.answer(LOCAL);
    expect(t.task.runs).toBe(0);
    expect(t.orch.phase).toBe("veille");
    ask(t, "liste les dossiers"); // the next request is a fresh one
    await t.r.answer(LOCAL, 0); // the first answer again: not for this request
    expect(t.task.runs).toBe(0);
    await t.r.answer(MAIN);
    expect(t.task).toMatchObject({ runs: 1, command: "liste les dossiers" });
  });

  it("the stopped request's timer starts nothing either", async () => {
    vi.useFakeTimers();
    const t = setupRoute();
    ask(t);
    t.orch.dispatch({ type: "escape" });
    await vi.advanceTimersByTimeAsync(ROUTE_WAIT_MS * 2);
    expect(t.task.runs).toBe(0);
  });

  it("the same words asked again after a stop start one task", async () => {
    const t = setupRoute();
    ask(t);
    t.orch.dispatch({ type: "escape" });
    await tick();
    await endSpeech(t);
    ask(t);
    await t.r.answer(LOCAL, 0);
    expect(t.task.runs).toBe(0);
    await t.r.answer(LOCAL, 1);
    expect(t.task.runs).toBe(1);
  });

  it("a suggestion accepted while routing waits for the end of the routed task", async () => {
    const { t, accept } = withSuite();
    ask(t);
    accept();
    expect(t.task.runs).toBe(0);
    await t.r.answer(LOCAL);
    expect(t.task).toMatchObject({ runs: 1, command: SIMPLE });
    await finishTask(t);
    expect(t.task.runs).toBe(1);
    await endSpeech(t);
    expect(t.task).toMatchObject({ runs: 2, command: SUITE });
    expect(t.task.extra?.provider).toBe("claude");
    expect(t.r.asked).toEqual([SIMPLE]);
  });

  it("a suggestion accepted while routing still starts when the request is stopped", async () => {
    const { t, accept } = withSuite();
    ask(t);
    accept();
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(t.task.runs).toBe(0);
    await endSpeech(t);
    expect(t.task).toMatchObject({ runs: 1, command: SUITE });
    await t.r.answer(LOCAL);
    expect(t.task.runs).toBe(1);
  });

  it("a routine due while routing waits for the end of the routed task", async () => {
    const t = setupRoute();
    ask(t);
    (t.orch as unknown as { startRun: (r: { command: string; routine: true }) => void }).startRun({ command: "résume la journée", routine: true });
    expect(t.task.runs).toBe(0);
    await t.r.answer(LOCAL);
    expect(t.task).toMatchObject({ runs: 1, command: SIMPLE });
    await finishTask(t);
    await endSpeech(t);
    expect(t.task).toMatchObject({ runs: 2, command: "résume la journée" });
    expect(t.r.asked).toEqual([SIMPLE]);
  });

  it("a video in front, then the menu asked: the request starts and the menu waits, as during any task", async () => {
    const t = setupRoute();
    ask(t);
    t.orch.setCategory("video");
    t.orch.dispatch({ type: "menuOpen" });
    expect(t.task).toMatchObject({ runs: 1, command: SIMPLE });
    expect(t.orch.phase).toBe("reflexion");
    await t.r.answer(LOCAL);
    expect(t.task.runs).toBe(1);
  });

  it("two late answers of the rituals for the same words ask the router once", async () => {
    const late: Array<(handled: boolean) => void> = [];
    const t = setupRoute();
    (t.orch as unknown as { rituals: unknown }).rituals = { command: () => new Promise((resolve) => late.push(resolve)), resume: () => {}, dueQuestion: () => null };
    ask(t, "mes tâches");
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuClose" });
    ask(t, "mes tâches");
    expect(late).toHaveLength(2);
    late[1](false);
    late[0](false);
    await tick();
    expect(t.r.asked).toEqual(["mes tâches"]);
    await t.r.answer(MAIN);
    expect(t.task.runs).toBe(1);
  });

  // Whatever takes the screen settles the question: the request starts with the main provider, then everything goes as today.
  it.each([
    ["the menu", (t: T) => t.orch.dispatch({ type: "menuOpen" }), "menu"],
    ["an announcement", (t: T) => t.orch.dispatch({ type: "announce", line: SUMMARY, celebration: null }), "annonce"],
  ] as const)("%s during the decision does not lose the request", async (_name, act, phase) => {
    const t = setupRoute();
    ask(t);
    act(t);
    expect(t.task).toMatchObject({ runs: 1, command: SIMPLE });
    expect(t.task.extra?.provider).toBe("claude");
    expect(t.orch.phase).toBe(phase);
    await t.r.answer(LOCAL);
    expect(t.task.runs).toBe(1);
  });

  it("another order to the Sage settles the question first: the request keeps its provider and its mode", async () => {
    let provider: ProviderId = "claude";
    const t = setupRoute({ provider: () => provider,
      self: selfPort({ provider: () => provider, setProvider: (p) => { provider = p; } }), codexStatus: () => "connecte" });
    ask(t);
    t.hear({ wake: true, command: "utilise codex", text: "utilise codex" });
    expect(t.task.runs).toBe(1);
    expect(t.task.extra?.provider).toBe("claude");
    expect(provider).toBe("claude"); // refused during a task, as today
  });

  it("noise, a spoken « oui » or the end of an older phrase change nothing", async () => {
    const t = setupRoute();
    ask(t);
    t.hear({ text: "bonjour tout le monde" });
    t.hear({ text: "oui", confirm: "yes" });
    t.hear({ text: "mode direct", mode: "direct" }); // overheard in the room: not an order without the wake word
    t.orch.dispatch({ type: "hotkey" });
    t.orch.speechDone("s0");
    expect(t.task.runs).toBe(0);
    await t.r.answer(LOCAL);
    expect(t.task.extra?.provider).toBe("local");
  });

  it("a spoken request stays counted as spoken when the hotkey is pressed while the router decides", async () => {
    for (const route of [undefined, async () => LOCAL]) {
      const growth = growthPort();
      const t = setup({ now: () => 0, growth, ...(route ? { route } : {}) });
      ask(t);
      t.orch.dispatch({ type: "hotkey" });
      await tick();
      expect(t.task.runs).toBe(1);
      expect(growth.data.compteurs).toMatchObject({ demandesVoix: 1, demandesClavier: 0 });
    }
  });

  it("quitting while the router decides starts nothing and leaves no timer", async () => {
    vi.useFakeTimers();
    const t = setupRoute();
    ask(t);
    const before = vi.getTimerCount();
    t.orch.dispose();
    expect(vi.getTimerCount()).toBe(before - 1);
    const late = t.r.answer(LOCAL);
    await vi.advanceTimersByTimeAsync(ROUTE_WAIT_MS * 2);
    await late;
    expect(t.task.runs).toBe(0);
  });
});

describe("an older task still running while the router decides", () => {
  type Old = Pick<T["task"], "emit" | "confirmer">;
  const QUESTION = { id: "c1", kind: "action" as const, tool: "Bash", detail: "rm x", reason: "r" };
  const asks = (old: Old) => {
    const answers: unknown[] = [];
    void old.confirmer!(QUESTION, new AbortController().signal).then((a) => answers.push(a));
    old.emit({ type: "confirm", ...QUESTION });
    return answers;
  };
  const stop = async (t: T) => {
    t.orch.dispatch({ type: "escape" });
    if (t.task.stopped) t.task.emit({ type: "stopped" }); // without a route, the new task has started and ends here
    await tick();
    await endSpeech(t);
  };

  /** The menu leaves a first task running, a second request follows, then `act`: all that is shown, said and answered. */
  async function play(routed: boolean, act: (t: T, old: Old) => Promise<void>) {
    const r = pendingRoute();
    const t = setup({ now: () => 0, provider: () => "claude", growth: growthPort(), ...(routed ? { route: r.route } : {}) });
    ask(t, "corrige le build");
    if (routed) await r.answer(null);
    const old = { emit: t.task.emit, confirmer: t.task.confirmer };
    t.orch.dispatch({ type: "menuOpen" });
    ask(t);
    await act(t, old);
    await tick();
    const changes = (list: string[]) => list.filter((v, i) => v !== list[i - 1]);
    const stopped = t.orch.phase !== "reflexion";
    const inside = t.orch as unknown as { task: unknown; growth: { taskRunning: boolean } };
    if (routed && !stopped) await r.answer(MAIN); // without a route, the new task has already started
    return { plays: t.plays, spoken: t.spoken, phases: changes(t.phases),
      views: changes(t.views.map((v) => `${v.phase} | ${v.command} | ${v.confirm?.detail} | ${v.subtitle?.fr}`)),
      working: inside.growth.taskRunning, busy: inside.task !== null, // what keeps a naming, a switch of provider… waiting
      ...(stopped ? {} : { runs: t.task.runs, command: t.task.command, provider: t.task.extra?.provider }) };
  }

  it.each<[string, (t: T, old: Old) => Promise<void>]>([
    ["its question is never shown, and « oui » authorises nothing", async (t, old) => {
      const answers = asks(old);
      await tick();
      t.orch.dispatch({ type: "click", id: "c1", ok: true });
      t.hear({ text: "oui", confirm: "yes" });
      await tick();
      expect(answers).toEqual([false]);
      expect(t.orch.phase).toBe("reflexion");
    }],
    ["its answer is never shown as the new request's", async (t, old) => {
      old.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, fr: "ancienne réponse" }, estimatedCostUsd: 0 });
      await tick();
      expect(t.orch.phase).toBe("reflexion");
    }],
    ["its failure neither", async (t, old) => { old.emit({ type: "failed", reason: "boom" }); await tick(); expect(t.orch.phase).toBe("reflexion"); }],
    ["after Escape, its answer stays silent", async (t, old) => {
      await stop(t);
      old.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, fr: "ancienne réponse" }, estimatedCostUsd: 0 });
      await tick();
      expect(t.orch.phase).toBe("veille");
    }],
    ["after Escape, its question stays hidden", async (t, old) => { await stop(t); const answers = asks(old); await tick(); expect(answers).toEqual([false]); }],
    ["after Escape, a question held by a video blocks nothing", async (t, old) => {
      await stop(t);
      t.orch.dispatch({ type: "menuOpen" });
      t.orch.setCategory("video");
      asks(old);
      t.orch.setCategory("autre");
      expect(t.orch.phase).toBe("menu");
    }],
  ])("%s, as without a route", async (_name, act) => {
    expect(await play(true, act)).toEqual(await play(false, act));
  });

  it("a question already held by a video is refused as soon as the new request is routed", async () => {
    const r = pendingRoute();
    const t = setup({ now: () => 0, provider: () => "claude", route: r.route });
    ask(t, "corrige le build");
    await r.answer(null);
    const old = { emit: t.task.emit, confirmer: t.task.confirmer };
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.setCategory("video");
    const answers = asks(old);
    ask(t);
    await tick();
    expect(answers).toEqual([false]);
    t.orch.setCategory("autre");
    await tick();
    expect(t.views.some((v) => v.confirm)).toBe(false);
  });

  it("a question already held by a video is dropped with the request when it is stopped, as without a route", async () => {
    const run = async (routed: boolean) => {
      const r = pendingRoute();
      const t = setup({ now: () => 0, provider: () => "claude", ...(routed ? { route: r.route } : {}) });
      ask(t, "corrige le build");
      if (routed) await r.answer(null);
      const old = { emit: t.task.emit, confirmer: t.task.confirmer };
      t.orch.dispatch({ type: "menuOpen" });
      t.orch.setCategory("video");
      asks(old);
      ask(t);
      await stop(t);
      t.orch.setCategory("autre");
      t.orch.dispatch({ type: "menuOpen" });
      return t.orch.phase;
    };
    expect(await run(false)).toBe("menu");
    expect(await run(true)).toBe("menu");
  });
});

describe("routing and the text that waits for its voice", () => {
  it("a request made while an answer still waits for its voice shows the same as without a route", async () => {
    const play = async (route?: BrainPort["route"]) => {
      const t = setup({ now: () => 0, provider: () => "claude", ...(route ? { route } : {}) });
      ask(t);
      await tick();
      let speak: (v: { path: string; duration: number } | null) => void = () => {};
      const voice = t.voice.speak;
      t.voice.speak = () => new Promise((resolve) => { speak = resolve; });
      t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
      expect(t.views.at(-1)?.phase).toBe("reflexion"); // the answer waits for its voice
      ask(t, "liste les dossiers");
      expect(t.views.at(-1)).toMatchObject({ phase: "reflexion", command: "liste les dossiers", subtitle: null });
      speak({ path: "/tmp/old.wav", duration: 1 });
      await tick();
      expect(t.views.at(-1)).toMatchObject({ phase: "reflexion", command: "liste les dossiers", subtitle: null });
      t.voice.speak = voice;
      expect(t.task).toMatchObject({ runs: 2, command: "liste les dossiers" });
      await finishTask(t);
      await endSpeech(t);
      expect(t.orch.phase).toBe("veille");
      return { plays: t.plays, phases: t.phases, views: t.views.map((v) => `${v.phase} ${v.command} ${v.subtitle?.fr}`) };
    };
    expect(await play(async () => LOCAL)).toEqual(await play());
  });

  it("the answer arrives between the request and its text: nothing of the old phrase comes back", async () => {
    vi.useFakeTimers();
    const t = setupRoute();
    t.voice.speak = () => new Promise(() => {}); // a voice that never comes: the text is shown alone after its delay
    t.orch.dispatch({ type: "announce", line: SUMMARY, celebration: null });
    ask(t);
    await vi.advanceTimersByTimeAsync(ROUTE_WAIT_MS + 2000); // past the text's delay and the router's
    expect(t.task.runs).toBe(1);
    expect(t.views.at(-1)).toMatchObject({ phase: "reflexion", command: SIMPLE, subtitle: null });
  });

  it("a question asked by the local task is shown at once, as any task's", async () => {
    const t = setupRoute();
    ask(t);
    await t.r.answer(LOCAL);
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t);
    expect(t.views.at(-1)?.phase).toBe("confirmation");
  });
});

describe("any order of events", () => {
  /** A small seeded generator (mulberry32): the same walks at every run. */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  /** One random walk with a route (or none): the commands run, the ones stopped before any task, and how it ends. */
  async function walk(seed: number, routed: boolean) {
    const next = random(seed), answers = random(seed + 1_000_000);
    const r = pendingRoute();
    const t = setup({ now: () => 0, provider: () => "claude", ...(routed ? { route: r.route } : {}) });
    const ran: string[] = [], dropped: string[] = [];
    let waiting = false; // a request asked, its answer not given yet
    let running = false, asked = 0, runs = 0;
    const sync = () => {
      if (r.asked.length > asked) { asked = r.asked.length; waiting = true; }
      if (t.task.runs > runs) { runs = t.task.runs; ran.push(t.task.command); waiting = false; running = true; }
    };
    const answer = async () => { if (waiting) await r.answer(answers() < 0.5 ? LOCAL : answers() < 0.5 ? MAIN : null); sync(); waiting = false; };
    const end = async (type: "done" | "stopped") => {
      if (!running) return;
      running = false;
      t.task.emit(type === "done" ? { type, mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } : { type });
      await tick();
    };
    const speechEnds = async () => { if (t.plays.length) await endSpeech(t); sync(); };
    for (let i = 0; i < 25; i++) {
      const op = Math.floor(next() * 9);
      if (op <= 2) ask(t, `liste ${seed} ${i}`);
      else if (op === 3) {
        if (waiting) { dropped.push(r.asked.at(-1)!); waiting = false; }
        t.orch.dispatch({ type: "escape" });
        if (running && t.task.stopped) await end("stopped");
      } else if (op === 4) t.orch.dispatch({ type: "menuOpen" });
      else if (op === 5) t.hear({ text: "du bruit" });
      else if (op === 6) t.orch.dispatch({ type: "announce", line: SUMMARY, celebration: null });
      else if (op === 7) { await answer(); await end("done"); } // without a route the task has already started: give it its chance
      else await speechEnds();
      sync();
      if (answers() < 0.4) await answer();
      await tick();
    }
    await answer();
    await end("done");
    t.orch.dispatch({ type: "menuClose" });
    for (let i = 0; i < 3; i++) await speechEnds();
    const phase = t.orch.phase;
    t.orch.dispose();
    return { ran, dropped, phase };
  }

  it("every request runs exactly once, with or without a route, unless it was stopped while the router decided", async () => {
    let droppedInAll = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { ran, dropped, phase } = await walk(seed, true);
      expect(new Set(ran).size, `seed ${seed}: run twice`).toBe(ran.length);
      expect(ran.filter((c) => dropped.includes(c)), `seed ${seed}: stopped, then run`).toEqual([]);
      expect(phase, `seed ${seed}: left thinking`).toBe("veille");
      const today = await walk(seed, false);
      expect(today.phase, `seed ${seed}`).toBe("veille");
      if (!dropped.length) expect(ran, `seed ${seed}: not the same requests`).toEqual(today.ran);
      droppedInAll += dropped.length;
    }
    expect(droppedInAll).toBeGreaterThan(0); // the walks do reach the case they exclude
  });
});
