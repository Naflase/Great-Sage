import { afterEach, describe, expect, it, vi } from "vitest";
import { type T, SUMMARY, endSpeech, finishTask, setup, tick } from "./orchestratorHarness.js";

// The installed app attaches no route until the local AI exists: a request must then start exactly as it did before the
// router. These logs were recorded on main at f5ea982, before BrainPort.route existed, and this file runs there unchanged.
// They hold the order of everything the orchestrator does: views, voice, timers, phases, the brain, and where the first
// microtask after the request falls. A change here is a change for every user.

/** Runs `scenario` with every outgoing call written in order. */
async function record(scenario: (t: T, log: (line: string) => void) => Promise<void>, opts: Parameters<typeof setup>[0] = {}): Promise<string[]> {
  const lines: string[] = [];
  const log = (line: string) => { lines.push(line); };
  const t = setup({ now: () => 0, provider: () => "claude", ...opts });
  const watch = <V>(list: V[], name: string, show: (v: V) => string) => {
    list.push = (...items: V[]) => { for (const v of items) log(`${name} ${show(v)}`); return Array.prototype.push.apply(list, items); };
  };
  watch(t.views, "view", (v) => `${v.phase} | ${v.command} | ${v.subtitle?.fr ?? "-"}${v.continued ? " | continued" : ""}`);
  watch(t.plays, "play", (p) => `${p.id} ${p.path ? "voice" : "text"}`);
  watch(t.spoken, "speak", (s) => s);
  watch(t.listening, "microphone", String);
  watch(t.phases, "phase", String);
  let runs = 0;
  Object.defineProperty(t.task, "runs", { get: () => runs, set: (n: number) => {
    runs = n;
    log(`RUN ${t.task.command} | ${t.task.context ? `after ${t.task.context.previous}` : "fresh"} | ${JSON.stringify(Object.keys(t.task.extra ?? {}).sort())}`);
  } });
  const timer = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms = 0) => { if (ms > 0) log(`timer ${ms}`); return timer(fn, ms); }) as typeof setTimeout);
  await scenario(t, log);
  vi.restoreAllMocks();
  t.orch.dispose();
  return lines;
}

/** A request, with a mark where the call returns and where the first microtask runs. */
const ask = async (t: T, log: (line: string) => void, command: string) => {
  queueMicrotask(() => log("-- first microtask"));
  t.hear({ wake: true, command });
  log("-- returned");
  await tick();
};

afterEach(() => vi.restoreAllMocks());

describe("without a route, a request starts as before the router", () => {
  it("a request, its answer, then one that continues the conversation", async () => {
    expect(await record(async (t, log) => {
      await ask(t, log, "liste les fichiers");
      t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s" });
      await finishTask(t);
      await ask(t, log, "et à Lyon"); // over the announcement, its text just shown
      await finishTask(t, "analyse", SUMMARY, false);
      await endSpeech(t);
    })).toMatchInlineSnapshot(`
      [
        "RUN liste les fichiers | fresh | ["aide","pause","provider"]",
        "view reflexion | liste les fichiers | -",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
        "view reflexion | liste les fichiers | -",
        "microphone false",
        "timer 1500",
        "speak 了。解析を開始します。",
        "view travail | liste les fichiers | -",
        "phase travail",
        "microphone false",
        "timer 1500",
        "speak 解。二つです。",
        "phase annonce",
        "view annonce | liste les fichiers | Réponse : Il y en a deux.",
        "play s2 voice",
        "RUN et à Lyon | after liste les fichiers | ["aide","pause","provider"]",
        "view reflexion | et à Lyon | - | continued",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
        "microphone false",
        "timer 1500",
        "speak 解。二つです。",
        "phase annonce",
        "view annonce | et à Lyon | Réponse : Il y en a deux. | continued",
        "play s3 voice",
        "microphone true",
        "view veille |  | - | continued",
        "phase veille",
      ]
    `);
  });

  it("Escape at once, then a new request", async () => {
    expect(await record(async (t, log) => {
      await ask(t, log, "liste les fichiers");
      t.orch.dispatch({ type: "escape" });
      log(`stop asked: ${t.task.stopped}`);
      t.task.emit({ type: "stopped" });
      await tick();
      await endSpeech(t);
      await ask(t, log, "quel temps fait-il");
    })).toMatchInlineSnapshot(`
      [
        "RUN liste les fichiers | fresh | ["aide","pause","provider"]",
        "view reflexion | liste les fichiers | -",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
        "view reflexion | liste les fichiers | -",
        "stop asked: true",
        "microphone false",
        "timer 1500",
        "speak 了。停止しました。",
        "phase annonce",
        "view annonce | liste les fichiers | Arrêté. Aucune action effectuée.",
        "play s1 voice",
        "microphone true",
        "view veille |  | -",
        "phase veille",
        "RUN quel temps fait-il | fresh | ["aide","pause","provider"]",
        "view reflexion | quel temps fait-il | -",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
      ]
    `);
  });

  it("the menu opened and a run asked while the Sage thinks, then a retry", async () => {
    expect(await record(async (t, log) => {
      await ask(t, log, "répare le build");
      t.orch.dispatch({ type: "menuOpen" });
      log("-- menu asked");
      t.orch.dispatch({ type: "menuClose" });
      t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s" });
      t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
      await tick();
      await endSpeech(t);
      await ask(t, log, "encore");
      t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s2" });
      t.task.emit({ type: "mode", mode: "execution" });
      await finishTask(t, "execution", { ...SUMMARY, status: "failure" }, false);
      await endSpeech(t);
    })).toMatchInlineSnapshot(`
      [
        "RUN répare le build | fresh | ["aide","pause","provider"]",
        "view reflexion | répare le build | -",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
        "microphone false",
        "timer 1500",
        "speak 問。どれを開きますか？",
        "timer 20000",
        "view menu |  | -",
        "phase menu",
        "-- menu asked",
        "view veille |  | -",
        "phase veille",
        "view veille |  | -",
        "microphone false",
        "timer 1500",
        "speak 解。二つです。",
        "phase annonce",
        "view annonce |  | Réponse : Il y en a deux.",
        "play s2 voice",
        "microphone true",
        "view veille |  | -",
        "phase veille",
        "RUN encore | after répare le build | ["aide","pause","provider"]",
        "view reflexion | encore | - | continued",
        "phase reflexion",
        "-- returned",
        "-- first microtask",
        "view reflexion | encore | - | continued",
        "microphone false",
        "timer 1500",
        "speak 了。実行を開始します。",
        "view travail | encore | - | continued",
        "phase travail",
        "microphone false",
        "timer 1500",
        "speak 失敗。再度実行します。",
        "view travail | encore | - | continued",
        "timer 8000",
        "view travail | encore | - | continued",
        "view travail | encore | Échec — nouvelle tentative (2/3) | continued",
        "play s4 voice",
        "microphone true",
        "RUN La tentative précédente a échoué : Il y en a deux. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3. | after encore | ["acceptAll","aide","longTaskElapsedMs","mode","pause","provider"]",
        "view travail | encore | Échec — nouvelle tentative (2/3) | continued",
      ]
    `);
  });

  it("a shortcut, the time the Sage tells himself, and a run that is not a heard phrase", async () => {
    expect(await record(async (t, log) => {
      await ask(t, log, "lance YouTube");
      await endSpeech(t);
      await ask(t, log, "quelle heure est-il");
      await endSpeech(t);
      t.orch.dispatch({ type: "run", command: "liste les fichiers" });
      log("-- returned");
      await tick();
    })).toMatchInlineSnapshot(`
      [
        "microphone false",
        "timer 1500",
        "speak 了。YouTubeを開きます。",
        "phase annonce",
        "-- returned",
        "-- first microtask",
        "view annonce |  | Compris. J'ouvre YouTube.",
        "play s1 voice",
        "microphone true",
        "view veille |  | -",
        "phase veille",
        "microphone false",
        "timer 1500",
        "speak 告。現在、1時ちょうどです。",
        "phase annonce",
        "phase annonce",
        "-- returned",
        "-- first microtask",
        "view annonce |  | Notice : Il est 1h00.",
        "play s2 voice",
        "microphone true",
        "view veille |  | -",
        "phase veille",
        "RUN liste les fichiers | fresh | ["aide","pause","provider"]",
        "view reflexion | liste les fichiers | -",
        "phase reflexion",
        "-- returned",
      ]
    `);
  });
});
