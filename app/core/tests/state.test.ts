import { describe, expect, it } from "vitest";
import { typedHeard } from "../typed.js";
import type { BrainEvent } from "../../brain/events.js";
import { API_KEY_WARNING, INITIAL, MAX_TOOLS, reduce, toView, wantsEscape } from "../state.js";
import type { Effect, Heard, Input, SageState } from "../types.js";
import { setLanguage } from "../i18n.js";
import { menuKey } from "../menu.js";

const heard = (h: Partial<Heard>): Input => ({ type: "heard", heard: { text: "", wake: false, command: "", stop: false, confirm: null, ...h } });
const brain = (event: BrainEvent): Input => ({ type: "brain", event });
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: ["2 fichiers"] };

function run(inputs: Input[], from: SageState = INITIAL) {
  let state = from;
  const effects: Effect[] = [];
  for (const i of inputs) {
    const r = reduce(state, i);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

const working = () => run([heard({ wake: true, command: "corrige les tests" }), brain({ type: "mode", mode: "execution" })]).state;
const confirmEvent = (id: string, kind: "action" | "continue" = "action"): Input =>
  brain({ type: "confirm", id, kind, tool: "Bash", detail: `Bash ${id}`, reason: "opération git irréversible" });

describe("reduce", () => {
  it("wake word with a command starts a task", () => {
    const { state, effects } = run([heard({ wake: true, command: "analyse ce projet." })]);
    expect(state.phase).toBe("reflexion");
    expect(state.command).toBe("analyse ce projet.");
    expect(effects).toEqual([{ type: "startTask", command: "analyse ce projet." }]);
  });

  it("wake word alone listens, then the next phrase is the command", () => {
    const a = run([heard({ wake: true, command: "" })]);
    expect(a.state.phase).toBe("ecoute");
    expect(a.effects).toEqual([{ type: "listenTimer", on: true }]);
    const b = run([heard({ text: "Analyse ce projet." })], a.state);
    expect(b.state.phase).toBe("reflexion");
    expect(b.effects).toEqual([{ type: "listenTimer", on: false }, { type: "startTask", command: "Analyse ce projet." }]);
  });

  it("hotkey toggles listening; a listening timeout goes back to veille asking to repeat", () => {
    expect(run([{ type: "hotkey" }]).state.phase).toBe("ecoute");
    expect(run([{ type: "hotkey" }, { type: "hotkey" }]).state.phase).toBe("veille");
    const { state, effects } = run([{ type: "hotkey" }, { type: "listenTimeout" }]);
    expect(state.phase).toBe("veille");
    expect(effects.at(-1)).toEqual({ type: "say", id: "s1", jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" });
  });

  it("mode acknowledges aloud and shows the panel", () => {
    const { state, effects } = run([heard({ wake: true, command: "analyse" }), brain({ type: "mode", mode: "analyse" })]);
    expect(state.phase).toBe("travail");
    expect(state.mode).toBe("analyse");
    expect(effects.at(-1)).toEqual({ type: "say", id: "s1", jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." });
  });

  it("appends tool lines, flags denied ones, keeps the last 12", () => {
    const inputs: Input[] = Array.from({ length: 14 }, (_, i) => brain({ type: "tool", tool: "Read", detail: `Read f${i}` }));
    inputs.push(brain({ type: "denied", tool: "Edit", detail: "Edit a.ts", reason: "x" }));
    const { state } = run(inputs, working());
    expect(state.tools).toHaveLength(MAX_TOOLS);
    expect(state.tools.at(-1)).toEqual({ detail: "Edit a.ts", denied: true });
    expect(state.tools[0].detail).toBe("Read f3");
  });

  it("asks a confirmation aloud and answers it from the voice", () => {
    const a = run([confirmEvent("c1")], working());
    expect(a.state.phase).toBe("confirmation");
    expect(a.effects).toEqual([{ type: "say", id: "s2", jp: "問。この操作を実行してもよろしいですか？",
      fr: "Confirmez-vous ? opération git irréversible — Bash c1" }]);
    const b = run([{ type: "speechEnded", id: "s2" }, heard({ text: "Oui", confirm: "yes" })], a.state);
    expect(b.effects).toEqual([{ type: "answer", id: "c1", ok: true }]);
    expect(b.state.phase).toBe("travail");
  });

  it("stray yes outside a confirmation does nothing", () => {
    for (const from of [INITIAL, working()]) {
      const { state, effects } = run([heard({ text: "oui vas-y", confirm: "yes" })], from);
      expect(effects).toEqual([]);
      expect(state).toEqual(from);
    }
  });

  it("queues two confirmations and answers them in order", () => {
    const a = run([confirmEvent("c1"), confirmEvent("c2", "continue")], working());
    expect(a.effects.filter((e) => e.type === "say")).toHaveLength(1); // only the first question is asked
    const b = run([{ type: "speechEnded", id: "s2" }, heard({ confirm: "no" })], a.state);
    expect(b.effects[0]).toEqual({ type: "answer", id: "c1", ok: false });
    expect(b.effects[1]).toMatchObject({ type: "say", jp: "問。処理に時間がかかっています。続けますか？" });
    expect(b.state.phase).toBe("confirmation");
    const c = run([{ type: "speechEnded", id: "s3" }, heard({ confirm: "yes" })], b.state);
    expect(c.effects).toEqual([{ type: "answer", id: "c2", ok: true }]);
    expect(c.state.phase).toBe("travail");
  });

  it("a timed-out confirmation leaves the screen and the next one is asked", () => {
    const a = run([confirmEvent("c1"), confirmEvent("c2"), brain({ type: "confirmed", id: "c1", ok: false })], working());
    expect(a.state.confirms.map((c) => c.id)).toEqual(["c2"]);
    expect(a.effects.at(-1)).toMatchObject({ type: "say", fr: expect.stringContaining("Bash c2") });
  });

  it("a second wake during a task starts nothing", () => {
    const { effects } = run([heard({ wake: true, command: "supprime tout" })], working());
    expect(effects).toEqual([]);
  });

  it("stop by voice or Escape stops the running task, even before the mode is known", () => {
    const thinking = run([heard({ wake: true, command: "analyse" })]).state;
    expect(run([heard({ wake: true, stop: true })], thinking).effects).toEqual([{ type: "stopTask" }]);
    expect(run([{ type: "escape" }], working()).effects).toEqual([{ type: "stopTask" }]);
    const confirming = run([confirmEvent("c1")], working()).state;
    expect(run([heard({ wake: true, stop: true, confirm: "no" })], confirming).effects).toEqual([{ type: "stopTask" }]);
  });

  it("announces the result, then goes back to veille when that speech ends", () => {
    const a = run([brain({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0.1 })], working());
    expect(a.state.phase).toBe("annonce");
    expect(a.effects).toEqual([{ type: "say", id: "s2", jp: "解。二つです。", fr: "Il y en a deux." }]);
    expect(run([{ type: "speechEnded", id: "s1" }], a.state).state.phase).toBe("annonce");
    expect(run([{ type: "speechEnded", id: "s2" }], a.state).state.phase).toBe("veille");
  });

  it("announces failures and stops with what was done", () => {
    expect(run([brain({ type: "failed", reason: "Erreur : réseau" })], working()).effects)
      .toEqual([{ type: "say", id: "s2", jp: "告。失敗しました。", fr: "Erreur : réseau" }]);
    const withTools = run([brain({ type: "tool", tool: "Edit", detail: "Edit a" }),
      brain({ type: "denied", tool: "Bash", detail: "Bash rm", reason: "x" }), brain({ type: "stopped" })], working());
    expect(withTools.effects.at(-1)).toMatchObject({ jp: "了。停止しました。", fr: "Arrêté. 1 action(s) déjà effectuée(s)." });
  });

  it("warns when Claude Code bills an API key instead of the subscription", () => {
    const s = run([brain({ type: "session", apiKeySource: "ANTHROPIC_API_KEY" })], working()).state;
    expect(s.warning).toBe(API_KEY_WARNING);
    expect(run([brain({ type: "session", apiKeySource: "none" })], s).state.warning).toBeNull();
  });

  it("Escape during the announcement goes back to veille; a new command there starts a task", () => {
    const annonce = run([brain({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 })], working()).state;
    expect(run([{ type: "escape" }], annonce).state.phase).toBe("veille");
    expect(run([heard({ wake: true, command: "encore" })], annonce).effects).toEqual([{ type: "startTask", command: "encore" }]);
  });

  it("toView exposes the confirmation on screen", () => {
    const s = run([confirmEvent("c1"), confirmEvent("c2")], working()).state;
    const v = toView(s, { jp: "問。", fr: "?" }, false, true);
    expect(v.confirm?.id).toBe("c1");
    expect(v.voiceOnline).toBe(false);
    expect(v.micOnline).toBe(true);
    expect(v.subtitle).toEqual({ jp: "問。", fr: "?" });
  });
});


describe("review fixes", () => {
  const asking = () => run([confirmEvent("c1")], working()).state; // question spoken as s2

  it("a click answers only the confirmation that is on screen", () => {
    expect(run([{ type: "click", id: "c9", ok: true }], asking()).effects).toEqual([]);
    expect(run([{ type: "click", id: "c1", ok: true }], asking()).effects).toEqual([{ type: "answer", id: "c1", ok: true }]);
    expect(run([{ type: "click", id: "c1", ok: false }], asking()).effects).toEqual([{ type: "answer", id: "c1", ok: false }]);
  });

  it("a spoken answer counts only after the question has been heard", () => {
    expect(run([heard({ confirm: "yes" })], asking()).effects).toEqual([]);
    expect(run([{ type: "speechEnded", id: "s1" }, heard({ confirm: "yes" })], asking()).effects).toEqual([]);
    expect(run([{ type: "speechEnded", id: "s2" }, heard({ confirm: "yes" })], asking()).effects)
      .toEqual([{ type: "answer", id: "c1", ok: true }]);
  });

  it("a refused or timed-out action is not counted as done", () => {
    const tool = brain({ type: "tool", tool: "Bash", detail: "Bash c1" }); // the SDK announces the call before asking
    const refused = run([tool, confirmEvent("c1"), { type: "click", id: "c1", ok: false }, brain({ type: "stopped" })], working());
    expect(refused.state.tools).toEqual([{ detail: "Bash c1", denied: true }]);
    expect(refused.effects.at(-1)).toMatchObject({ fr: "Arrêté. Aucune action effectuée." });
    const timedOut = run([tool, confirmEvent("c1"), brain({ type: "confirmed", id: "c1", ok: false })], working());
    expect(timedOut.state.tools).toEqual([{ detail: "Bash c1", denied: true }]);
  });

  it("a policy denial marks the announced line instead of adding a second one", () => {
    const { state } = run([brain({ type: "tool", tool: "Edit", detail: "Edit a.ts" }),
      brain({ type: "denied", tool: "Edit", detail: "Edit a.ts", reason: "x" })], working());
    expect(state.tools).toEqual([{ detail: "Edit a.ts", denied: true }]);
  });

  it("Escape is captured only when the user expects it", () => {
    expect(["veille", "reflexion", "travail"].map((p) => wantsEscape(p as never))).toEqual([false, false, false]);
    expect(["ecoute", "confirmation", "annonce"].map((p) => wantsEscape(p as never))).toEqual([true, true, true]);
  });
});


describe("quick commands", () => {
  const ctx = { shortcuts: { YouTube: "https://www.youtube.com", Discord: "app:Discord" } };

  it("opens a shortcut at once instead of starting a Claude task", () => {
    const { state, effects } = reduce(INITIAL, heard({ wake: true, command: "lance-moi YouTube" }), ctx);
    expect(effects).toEqual([
      { type: "open", target: "https://www.youtube.com" },
      { type: "say", id: "s1", jp: "了。YouTubeを開きます。", fr: "Compris. J'ouvre YouTube." },
    ]);
    expect(state.phase).toBe("annonce");
    expect(state.outcome).toBeNull();
    expect(reduce(state, { type: "speechEnded", id: "s1" }, ctx).state.phase).toBe("veille");
  });

  it("works after the wake word alone", () => {
    const listening = reduce(INITIAL, heard({ wake: true, command: "" }), ctx).state;
    const { effects } = reduce(listening, heard({ text: "Ouvre Discord." }), ctx);
    expect(effects).toEqual([{ type: "listenTimer", on: false }, { type: "open", target: "app:Discord" },
      { type: "say", id: "s1", jp: "了。Discordを開きます。", fr: "Compris. J'ouvre Discord." }]);
  });

  it("anything else still goes to Claude", () => {
    expect(reduce(INITIAL, heard({ wake: true, command: "ouvre youtube et cherche des chats" }), ctx).effects)
      .toEqual([{ type: "startTask", command: "ouvre youtube et cherche des chats" }]);
  });
});


describe("growth", () => {
  it("a growth phrase is handled by the app, not by Claude", () => {
    const { state, effects } = run([heard({ wake: true, command: "retiens que je travaille en TypeScript" })]);
    expect(effects).toEqual([{ type: "growth", command: { kind: "retiens", texte: "je travaille en TypeScript" } }]);
    expect(state.phase).toBe("reflexion");
  });

  it("an announcement is spoken, can celebrate, and ends in veille", () => {
    const thinking = run([heard({ wake: true, command: "où en est ta croissance ?" })]).state;
    const a = run([{ type: "announce", line: { jp: "告。", fr: "12 %" }, celebration: { kind: "croissance" } }], thinking);
    expect(a.state.phase).toBe("annonce");
    expect(a.state.celebration).toEqual({ kind: "croissance" });
    expect(a.effects).toEqual([{ type: "say", id: "s1", jp: "告。", fr: "12 %" }]);
    // the growth panel is not timed: the end of the phrase leaves it there
    expect(run([{ type: "speechEnded", id: "s1" }], a.state).state).toMatchObject({ phase: "annonce", celebration: { kind: "croissance" } });
  });

  it("a skill announcement still ends by itself, and the growth panel closes on escape or « close »", () => {
    const skill = { kind: "skill" as const, nom: "解析者 · Analyste", rang: "courante" as const, motif: "acquisition" as const };
    const s = run([{ type: "announce", line: { jp: "獲得。", fr: "x" }, celebration: skill }]);
    expect(run([{ type: "speechEnded", id: "s1" }], s.state).state).toMatchObject({ phase: "veille", celebration: null });
    const g = run([{ type: "announce", line: { jp: "告。", fr: "12 %" }, celebration: { kind: "croissance" } }]).state;
    expect(run([{ type: "escape" }], g).state).toMatchObject({ phase: "veille", celebration: null });
    for (const command of ["ferme", "close"]) {
      expect(run([heard({ wake: true, command })], g)).toMatchObject({ state: { phase: "veille", celebration: null }, effects: [] });
    }
    expect(run([heard({ wake: true, command: "ferme" })]).effects).toEqual([{ type: "startTask", command: "ferme" }]); // no panel: a request
  });

  it("announcements never interrupt a running task", () => {
    expect(run([{ type: "announce", line: { jp: "告。", fr: "x" }, celebration: { kind: "skill", nom: "解析者 · Analyste" } }], working()).effects)
      .toEqual([]);
  });

  it("a found site asks for confirmation, and the answer returns to thinking for the result", () => {
    const thinking = run([heard({ wake: true, command: "ajoute le site Netflix à mes raccourcis" })]).state;
    const asked = run([{ type: "siteFound", name: "Netflix", url: "https://www.netflix.com" }], thinking);
    expect(asked.state.phase).toBe("confirmation");
    expect(asked.state.confirms).toEqual([{ id: "site:Netflix", kind: "action", detail: "https://www.netflix.com",
      reason: "ajouter le site Netflix à tes raccourcis" }]);
    const answered = run([{ type: "click", id: "site:Netflix", ok: true }], asked.state);
    expect(answered.effects).toEqual([{ type: "answer", id: "site:Netflix", ok: true }]);
    expect(answered.state.phase).toBe("reflexion");
    // a site found after the user moved on is ignored
    expect(run([{ type: "siteFound", name: "Netflix", url: "https://www.netflix.com" }]).effects).toEqual([]);
  });

  it("toView carries the growth view and the celebration", () => {
    const g = { code: null, points: 1, objectif: 10, ratio: 0.1, stage: 0 as const, evolved: false, available: false, rangs: [], preferences: [], journal: [] };
    const v = toView(INITIAL, null, true, true, g);
    expect(v.growth).toBe(g);
    expect(v.celebration).toBeNull();
  });
});

describe("work scene", () => {
  it("tool events build the scene, refusals mark it, a new task starts empty", () => {
    let s = working();
    s = run([brain({ type: "tool", tool: "Read", detail: "Read src/app.ts", target: "src/app.ts" }),
      brain({ type: "tool", tool: "Grep", detail: 'Grep "x"' }),
      brain({ type: "tool", tool: "Read", detail: "Read .env", target: ".env" }),
      brain({ type: "denied", tool: "Read", detail: "Read .env", reason: "fichier sensible" })], s).state;
    expect(s.scene.items.map((i) => [i.label, i.status])).toEqual([["src/app.ts", "read"], [".env", "denied"]]);
    expect(s.scene.effects.map((e) => e.kind)).toEqual(["wave"]);
    expect(toView(s, null, true, true).scene).toBe(s.scene);
    const again = run([brain({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }),
      heard({ wake: true, command: "autre chose" })], s).state;
    expect(again.scene.items).toEqual([]);
  });

  it.each([
    ["a spoken or clicked no", { type: "click", id: "c1", ok: false } as Input],
    ["a confirmation refused by the brain (timeout)", brain({ type: "confirmed", id: "c1", ok: false })],
  ])("%s marks the refused file", (_l, refusal) => {
    const s = run([brain({ type: "tool", tool: "Edit", detail: "Edit a.ts", target: "a.ts" }),
      brain({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" }), refusal], working()).state;
    expect(s.scene.items[0].status).toBe("denied");
  });

  it("tool events outside a task do not touch the scene", () => {
    const s = run([brain({ type: "tool", tool: "Read", detail: "Read a.ts", target: "a.ts" })]).state;
    expect(s.scene.items).toEqual([]);
  });
});

describe("suggestions in the reducer", () => {
  it("a suggestion is asked like a confirmation from rest, and its answer goes back to thinking", () => {
    const { state, effects } = run([{ type: "suggest", id: "s1", titre: "Ajouter « de vansage »" }]);
    expect(state.phase).toBe("confirmation");
    expect(state.confirms[0]).toMatchObject({ id: "sugg:s1", kind: "suggestion", detail: "Ajouter « de vansage »" });
    expect(effects[0]).toMatchObject({ type: "say", jp: "問。提案があります。" });
    const after = reduce({ ...state, asked: true }, { type: "click", id: "sugg:s1", ok: true }).state;
    expect(after.phase).toBe("reflexion");
    expect(run([{ type: "suggest", id: "s2", titre: "x" }], working()).state.phase).toBe("travail"); // never during a task
  });

  it("run starts a task with its own prompt and folder", () => {
    const { state, effects } = run([{ type: "run", command: "Amélioration : x", prompt: "fais x", workdir: "/copie" }]);
    expect(state.phase).toBe("reflexion");
    expect(effects).toEqual([{ type: "startTask", command: "Amélioration : x", prompt: "fais x", workdir: "/copie" }]);
    expect(run([{ type: "run", command: "y" }], working()).effects).toEqual([]);
  });

  it("« tout accepter » answers the question on screen and the ordinary ones waiting behind it", () => {
    const ev = (id: string, auto: boolean): Input =>
      brain({ type: "confirm", id, kind: "action", tool: "Edit", detail: `Edit ${id}`, reason: "modification de fichier", auto });
    const s0 = run([ev("c1", true), ev("c2", true), ev("c3", false), ev("c4", true)], working()).state;
    const r = reduce(s0, { type: "click", id: "c1", ok: true, all: true });
    expect(r.effects.filter((e) => e.type === "answer")).toEqual([
      { type: "answer", id: "c1", ok: true, all: true }, { type: "answer", id: "c2", ok: true, all: true }, { type: "answer", id: "c4", ok: true, all: true }]);
    expect(r.state.confirms.map((c) => c.id)).toEqual(["c3"]); // the dangerous one is still asked
    expect(r.state.phase).toBe("confirmation");
  });

  it("« oui pour tout » by voice", () => {
    const s0 = run([confirmEvent("c1")], working()).state;
    const r = reduce({ ...s0, asked: true }, { type: "heard", heard: { text: "oui pour tout", wake: false, command: "", stop: false, confirm: "all" } });
    expect(r.effects).toContainEqual({ type: "answer", id: "c1", ok: true, all: true });
  });
});

describe("retry", () => {
  const working2 = () => run([brain({ type: "tool", tool: "Read", detail: "Read a.ts" })], working()).state;

  it("an attempt that failed shows the failure, clears the tools and says the retry line", () => {
    const r = reduce(working2(), { type: "attemptFailed", attempt: 2, max: 3 });
    expect(r.state.phase).toBe("travail");
    expect(r.state.tools).toEqual([]);
    expect(r.state.retry).toMatchObject({ attempt: 2, max: 3, stage: "failed" });
    expect(r.effects).toEqual([{ type: "say", id: r.state.retry!.sayId, jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (2/3)" }]);
    expect(toView(r.state, null, true, true).retry).toEqual({ attempt: 2, max: 3, stage: "failed" });
    // ignored at rest
    expect(reduce(INITIAL, { type: "attemptFailed", attempt: 2, max: 3 }).state).toBe(INITIAL);
  });

  it("when the line ends, the new attempt starts", () => {
    const failed = reduce(working2(), { type: "attemptFailed", attempt: 2, max: 3 }).state;
    const r = reduce(failed, { type: "speechEnded", id: failed.retry!.sayId! });
    expect(r.state.retry).toMatchObject({ stage: "retrying", attempt: 2 });
    expect(r.effects).toEqual([{ type: "retryTask", attempt: 2 }]);
  });

  it("the final report counts the attempts and the retry state ends", () => {
    const s = { ...working(), retry: { attempt: 2, max: 3, stage: "retrying" as const, sayId: null, actions: 0 } };
    const r = reduce(s, brain({ type: "done", mode: "execution", estimatedCostUsd: 0,
      summary: { status: "success", jp: "告。成功しました。", fr: "Réparé.", chips: [] } }));
    expect(r.state.retry).toBeNull();
    expect(r.effects[0]).toMatchObject({ type: "say", fr: "Réussi à la 2ᵉ tentative. Réparé." });
  });

  it("a retry does not greet the mode a second time", () => {
    const s = { ...working(), retry: { attempt: 2, max: 3, stage: "retrying" as const, sayId: null, actions: 0 } };
    expect(reduce(s, brain({ type: "mode", mode: "execution" })).effects).toEqual([]);
  });
});

describe("evolution", () => {
  it("the Sage offers the evolution at rest, in his own voice", () => {
    const r = reduce(INITIAL, { type: "evolutionAsk" });
    expect(r.state.phase).toBe("confirmation");
    expect(r.state.confirms[0]).toMatchObject({ id: "evolution", kind: "evolution" });
    expect(r.effects[0]).toMatchObject({ type: "say", jp: "問。進化が可能です。大賢者の進化を申請しますか？" });
    expect(r.effects[0]).not.toHaveProperty("voice");
  });

  it("a step shows its layer and says its line; the last one ends the announcement", () => {
    const r = reduce(INITIAL, { type: "evolutionStep", step: "ok", line: { jp: "了。", fr: "Compris." }, voice: "world", last: false });
    expect(r.state).toMatchObject({ phase: "annonce", celebration: { kind: "evolution", step: "ok" }, announceId: null });
    expect(r.effects[0]).toMatchObject({ type: "say", jp: "了。", voice: "world" });
    const end = reduce(r.state, { type: "evolutionStep", step: "emb", line: { jp: "x", fr: "y" }, voice: "world", last: true });
    expect(end.state.announceId).toBe((end.effects[0] as { id: string }).id);
    const silent = reduce(r.state, { type: "evolutionStep", step: "tiles", line: null, voice: null, last: false });
    expect(silent.effects).toEqual([]);
  });

  it("during the sequence a command is ignored; stop or Escape skip to the end", () => {
    const s = reduce(INITIAL, { type: "evolutionStep", step: "tiles", line: null, voice: null, last: false }).state;
    expect(reduce(s, { type: "heard", heard: { text: "", wake: true, command: "analyse", stop: false, confirm: null } }).state).toBe(s);
    expect(reduce(s, { type: "escape" }).effects).toEqual([{ type: "skipEvolution" }]);
    expect(reduce(s, { type: "heard", heard: { text: "", wake: true, command: "", stop: true, confirm: null } }).effects).toEqual([{ type: "skipEvolution" }]);
  });
});

describe("ring menu", () => {
  const open = () => reduce(INITIAL, { type: "menuOpen" }).state;
  const say = (s: SageState, text: string) => reduce({ ...s, asked: true }, { type: "heard", heard: { text, wake: false, command: "", stop: false, confirm: null } });

  it("opens with a question; Escape closes it", () => {
    const r = reduce(INITIAL, { type: "menuOpen" });
    expect(r.state).toMatchObject({ phase: "menu", menu: { page: "main" } });
    expect(r.effects[0]).toMatchObject({ type: "say", jp: "問。どれを開きますか？" });
    expect(wantsEscape("menu")).toBe(true);
    expect(reduce(r.state, { type: "escape" }).state.phase).toBe("veille");
  });

  it("typed menu words follow the voice menu path instead of starting a task", () => {
    const s = { ...open(), asked: true };
    for (const text of ["mémoire", "confirmations", "quelque chose d'autre", "stop"]) {
      expect(reduce(s, { type: "heard", heard: typedHeard(text, s.phase)! })).toEqual(say(s, text));
    }
    const c = say(s, "confirmations").state;
    expect(reduce(c, { type: "heard", heard: typedHeard("automatique", c.phase)! })).toEqual(say(c, "automatique"));
  });

  it("an option said without the wake word, or clicked, is chosen", () => {
    expect(say(open(), "Croissance").effects).toContainEqual({ type: "growth", command: { kind: "croissance" } });
    expect(say(open(), "la mémoire").effects).toContainEqual({ type: "menuAction", action: "memoire" });
    expect(reduce(open(), { type: "menuPick", key: "amelioration" }).effects).toContainEqual({ type: "menuAction", action: "amelioration" });
    expect(say(open(), "quelque chose d'autre").state.phase).toBe("menu");
  });

  it("« rejouer l'intro » (or just « intro ») asks to replay the onboarding, nothing else", () => {
    for (const text of ["rejouer l'intro", "l'intro", "Rejouer l’intro"]) {
      expect(say(open(), text).effects).toContainEqual({ type: "menuAction", action: "intro" });
    }
    expect(reduce(open(), { type: "menuPick", key: "intro" }).effects).toEqual([{ type: "menuAction", action: "intro" }]);
  });

  it("Confirmations opens its own page; « automatique » sets it and closes; « retour » goes back", () => {
    const c = say(open(), "confirmations").state;
    expect(c.menu).toEqual({ page: "confirmations" });
    const r = say(c, "automatique");
    expect(r.effects).toContainEqual({ type: "menuAction", action: "confirmation", value: "auto" });
    expect(r.state.phase).not.toBe("menu");
    expect(say(c, "retour").state.menu).toEqual({ page: "main" });
  });

  describe("« Agents » page", () => {
    it("agents opens the page; each entry is an action that stays on the page; retour goes back", () => {
      const r = say(open(), "agents");
      expect(r.state.menu).toEqual({ page: "agents" });
      expect(r.effects[0]).toMatchObject({ type: "say", fr: "Quel agent ?" });
      const a = r.state;
      for (const [text, key] of [["claude", "agentClaude"], ["Claude Code", "agentClaude"], ["codex", "agentCodex"], ["générique", "agentGenerique"],
        ["other agent", "agentGenerique"], ["pause", "agentsPause"], ["surveillance", "surveillance"], ["watch", "surveillance"]] as const) {
        const w = say(a, text);
        expect(w.effects, text).toEqual([{ type: "menuAction", action: "agents", key }]);
        expect(w.state.menu).toEqual({ page: "agents" });
      }
      expect(say(a, "retour").state.menu).toEqual({ page: "main" });
    });
  });

  describe("« Voix » page (Voix choisie)", () => {
    const can = { abilities: new Set(["reglages-voix"] as const) };
    const sayCan = (s: SageState, text: string) => reduce({ ...s, asked: true }, { type: "heard", heard: { text, wake: false, command: "", stop: false, confirm: null } }, can);

    it("the words open the page only when the ability is owned; otherwise they parse to nothing", () => {
      for (const text of ["voix", "réglages de la voix", "la vitesse"]) {
        const r = sayCan(open(), text);
        expect(r.state.menu).toEqual({ page: "voix" });
        expect(r.effects[0]).toMatchObject({ type: "say", fr: "Quel réglage de la voix ?" });
        const locked = say(open(), text); // no abilities in the context
        expect(locked.state).toEqual({ ...open(), asked: true });
        expect(locked.effects).toEqual([]);
      }
      expect(reduce(open(), { type: "menuPick", key: "voix" }).effects).toEqual([]); // a click on a hidden entry changes nothing
      expect(reduce(open(), { type: "menuPick", key: "voix" }, can).state.menu).toEqual({ page: "voix" });
    });

    it("vitesse and intonation cycle by word or click and stay on the page; retour goes back", () => {
      const v = sayCan(open(), "voix").state;
      for (const key of ["vitesse", "intonation"] as const) {
        const w = sayCan(v, key);
        expect(w.effects).toEqual([{ type: "menuAction", action: key }]);
        expect(w.state.menu).toEqual({ page: "voix" });
        expect(w.state.phase).toBe("menu");
        expect(reduce(v, { type: "menuPick", key }, can).effects).toEqual([{ type: "menuAction", action: key }]);
        expect(reduce(v, { type: "menuPick", key }).effects).toEqual([]); // not owned: nothing
      }
      expect(sayCan(v, "retour").state.menu).toEqual({ page: "main" });
    });
  });

  describe("« Langue » page", () => {
    it("Langue / Language opens the page in both languages, by word or click", () => {
      for (const text of ["langue", "la langue", "Language", "langues"]) {
        const r = say(open(), text);
        expect(r.state.menu, text).toEqual({ page: "langue" });
        expect(r.effects[0]).toMatchObject({ type: "say", fr: "Quelle langue ?" });
      }
      expect(reduce(open(), { type: "menuPick", key: "langue" }).state.menu).toEqual({ page: "langue" });
    });

    it("auto / français / english are chosen in both languages and stay on the page; retour / back go back", () => {
      const l = say(open(), "langue").state;
      const cases = [["auto", "auto"], ["automatique", "auto"], ["système", "auto"], ["system", "auto"],
        ["français", "fr"], ["french", "fr"], ["anglais", "en"], ["English", "en"]] as const;
      for (const [text, value] of cases) {
        const r = say(l, text);
        expect(r.effects, text).toEqual([{ type: "menuAction", action: "langue", language: value }]);
        expect(r.state.menu).toEqual({ page: "langue" });
        expect(r.state.phase).toBe("menu");
      }
      for (const [key, value] of [["langAuto", "auto"], ["francais", "fr"], ["english", "en"]] as const) {
        expect(reduce(l, { type: "menuPick", key }).effects).toEqual([{ type: "menuAction", action: "langue", language: value }]);
      }
      expect(say(l, "retour").state.menu).toEqual({ page: "main" });
      expect(say(l, "back").state.menu).toEqual({ page: "main" });
    });

    it("the language words mean nothing on the main page, nor « auto » outside the confirmations page", () => {
      expect(menuKey("main", "english")).toBeNull();
      expect(menuKey("main", "français")).toBeNull();
      expect(menuKey("confirmations", "auto")).toBe("auto");
      expect(menuKey("langue", "auto")).toBe("langAuto");
      expect(menuKey("langue", "automatic")).toBe("langAuto");
    });

    it("the question follows the active language", () => {
      setLanguage("en");
      try {
        expect(say(open(), "language").effects[0]).toMatchObject({ type: "say", fr: "Which language?" });
      } finally {
        setLanguage("fr");
      }
    });
  });

  it("Recharger and Mettre à jour ask before acting", () => {
    const r = say(open(), "recharger");
    expect(r.state.phase).toBe("confirmation");
    expect(r.state.confirms[0].id).toBe("menu:recharger");
    const yes = reduce({ ...r.state, asked: true }, { type: "click", id: "menu:recharger", ok: true });
    expect(yes.effects).toContainEqual({ type: "growth", command: { kind: "recharge" } });
    const maj = reduce({ ...say(open(), "mettre à jour").state, asked: true }, { type: "click", id: "menu:majour", ok: true });
    expect(maj.effects).toContainEqual({ type: "menuAction", action: "majour" });
  });

  it("Mettre à jour asks only when the update would restart the Sage", () => {
    const pick = (restarts: boolean, key: "majour" | "recharger" = "majour") =>
      reduce(open(), { type: "menuPick", key }, { updateRestarts: () => restarts });
    expect(pick(true).state.confirms[0].id).toBe("menu:majour");
    expect(pick(false)).toMatchObject({ state: { phase: "veille", menu: null }, effects: [{ type: "menuAction", action: "majour" }] });
    expect(pick(false, "recharger").state.phase).toBe("confirmation");
    const said = reduce(open(), { type: "heard", heard: { text: "mettre à jour", wake: false, command: "", stop: false, confirm: null } }, { updateRestarts: () => false });
    expect(said.effects).toEqual([{ type: "menuAction", action: "majour" }]);
  });

  it("a new request with the wake word closes the menu and starts", () => {
    const r = reduce(open(), { type: "heard", heard: { text: "Grand Sage, analyse", wake: true, command: "analyse", stop: false, confirm: null } });
    expect(r.state.phase).toBe("reflexion");
    expect(r.state.menu).toBeNull();
  });
});

describe("emergent voice shortcuts (spec compétences §5)", () => {
  const heard = (command: string) => ({ type: "heard" as const, heard: { text: `Grand Sage, ${command}`, wake: true, command, stop: false, confirm: null } });
  const phrases = { "nouvelle route": "analyse ce projet" };

  it("an emergent skill's phrase starts its usual request as an ordinary task", () => {
    const r = reduce(INITIAL, heard("Nouvelle route !"), { phrases });
    expect(r.state).toMatchObject({ phase: "reflexion", command: "analyse ce projet" });
    expect(r.effects).toStrictEqual([{ type: "startTask", command: "analyse ce projet" }]); // no workdir, no prompt: the user's own task
  });

  it("commands come first; the phrase is ignored while a task runs; an object key is never a phrase", () => {
    expect(reduce(INITIAL, heard("quelle heure est-il"), { phrases: { "quelle heure est il": "x" } }).effects[0]).toMatchObject({ type: "growth" });
    const working = { ...INITIAL, phase: "travail" as const, command: "autre", mode: "execution" as const };
    expect(reduce(working, heard("nouvelle route"), { phrases })).toEqual({ state: working, effects: [] });
    expect(reduce(INITIAL, heard("constructor"), { phrases }).effects).toEqual([{ type: "startTask", command: "constructor" }]);
  });
});

describe("mode words", () => {
  const confirming = () => {
    const s = run([confirmEvent("c1")], working()).state;
    return reduce(s, { type: "speechEnded", id: s.askedId! }).state;
  };

  it("a mode word at rest gives setMode and starts no task", () => {
    const r = reduce(INITIAL, heard({ text: "Grand Sage, mode muet", wake: true, command: "mode muet", mode: "mute" }));
    expect(r.state).toEqual(INITIAL);
    expect(r.effects).toEqual([{ type: "setMode", mode: "mute" }]);
  });

  it("a mode word while listening returns to rest with setMode", () => {
    const listening = run([heard({ wake: true, command: "" })]).state;
    const r = reduce(listening, heard({ text: "apprends-moi", mode: "learn" }));
    expect(r.state.phase).toBe("veille");
    expect(r.effects).toEqual([{ type: "listenTimer", on: false }, { type: "setMode", mode: "learn" }]);
  });

  it("a mode word during a task never stops it nor answers a confirmation", () => {
    const s = confirming();
    expect(s).toMatchObject({ phase: "confirmation", asked: true });
    for (const mode of ["mute", "unmute", "learn", "direct"] as const) {
      const command = { mute: "tais-toi", unmute: "tu peux parler", learn: "mode apprendre", direct: "mode direct" }[mode];
      const r = reduce(s, heard({ text: command, wake: true, command, confirm: null, mode }));
      expect(r.state).toBe(s);
      expect(r.effects).toEqual([{ type: "setMode", mode }]);
    }
    const w = working();
    const r = reduce(w, heard({ wake: true, command: "tais-toi", mode: "mute" }));
    expect(r).toEqual({ state: w, effects: [{ type: "setMode", mode: "mute" }] });
  });

  it("a mode word without the wake word at rest or in a task is ignored", () => {
    expect(reduce(INITIAL, heard({ text: "tais-toi", mode: "mute" })).effects).toEqual([]);
    expect(reduce(working(), heard({ text: "tais-toi", mode: "mute" })).effects).toEqual([]);
    expect(reduce(confirming(), heard({ text: "mute", mode: "mute" })).effects).toEqual([]);
  });

  it("a mode flag that is not the whole command starts the request as usual", () => {
    const r = reduce(INITIAL, heard({ wake: true, command: "apprends-moi la récursion", mode: "learn" }));
    expect(r.effects).toEqual([{ type: "startTask", command: "apprends-moi la récursion" }]);
    const s = confirming();
    const c = reduce(s, heard({ wake: true, command: "oui mode direct", confirm: "yes", mode: "direct" }));
    expect(c.effects.some((e) => e.type === "setMode")).toBe(false);
  });

  it("typed mode words take the same path, a typed sentence stays a task", () => {
    expect(reduce(INITIAL, { type: "heard", heard: typedHeard("tais-toi")! }).effects).toEqual([{ type: "setMode", mode: "mute" }]);
    expect(reduce(INITIAL, { type: "heard", heard: typedHeard("apprends-moi les closures")! }).effects)
      .toEqual([{ type: "startTask", command: "apprends-moi les closures" }]);
    const s = confirming();
    const r = reduce(s, { type: "heard", heard: typedHeard("tais-toi", "confirmation")! });
    expect(r.effects).toEqual([{ type: "setMode", mode: "mute" }]);
  });

  it("stop still stops a task and tais-toi is no longer a stop word", () => {
    expect(typedHeard("tais-toi")!.stop).toBe(false);
    expect(reduce(working(), heard({ wake: true, command: "stop", stop: true })).effects).toEqual([{ type: "stopTask" }]);
  });

  it("in the menu, a mode word (with or without the wake word) sets the mode and closes the menu, never a task", () => {
    const open = reduce(INITIAL, { type: "menuOpen" }).state;
    for (const h of [{ wake: true, command: "mode muet", text: "Grand Sage, mode muet" }, { wake: false, command: "", text: "mode muet" }]) {
      const r = reduce(open, heard({ ...h, mode: "mute" }));
      expect(r.effects).toEqual([{ type: "setMode", mode: "mute" }]);
      expect(r.state.phase).toBe("veille");
    }
    // « mode voix » is unmute, not the voice settings page
    expect(reduce(open, heard({ text: "mode voix", mode: "unmute" })).effects).toEqual([{ type: "setMode", mode: "unmute" }]);
  });

  it("the menu toggles muet and aide from the current values", () => {
    const open = reduce(INITIAL, { type: "menuOpen" }).state;
    const pick = (key: "muet" | "aide", ctx: { muet?: boolean; aide?: "direct" | "apprendre" }) => reduce(open, { type: "menuPick", key }, ctx);
    expect(pick("muet", { muet: false })).toMatchObject({ state: { phase: "veille" }, effects: [{ type: "setMode", mode: "mute" }] });
    expect(pick("muet", { muet: true }).effects).toEqual([{ type: "setMode", mode: "unmute" }]);
    expect(pick("aide", { aide: "direct" }).effects).toEqual([{ type: "setMode", mode: "learn" }]);
    expect(pick("aide", { aide: "apprendre" }).effects).toEqual([{ type: "setMode", mode: "direct" }]);
    expect(reduce(open, heard({ text: "aide au code" }), { aide: "direct" }).effects).toEqual([{ type: "setMode", mode: "learn" }]);
  });

  it("a mode word during the evolution sequence or on its offer changes only the mode", () => {
    const offered = reduce(INITIAL, { type: "evolutionAsk" }).state;
    const r = reduce(offered, heard({ wake: true, command: "tais-toi", mode: "mute" }));
    expect(r).toEqual({ state: offered, effects: [{ type: "setMode", mode: "mute" }] });
  });
});

describe("mode words in the menu", () => {
  it("a spoken mode word sets that mode outright; the entry words toggle", () => {
    const open = reduce(INITIAL, { type: "menuOpen" }).state;
    // already muted, « mute » keeps it muted (the word is explicit); the 黙 entry ("muet") toggles
    expect(reduce(open, heard({ text: "mute", mode: "mute" }), { muet: true }).effects).toEqual([{ type: "setMode", mode: "mute" }]);
    expect(reduce(open, heard({ text: "muet" }), { muet: true }).effects).toEqual([{ type: "setMode", mode: "unmute" }]);
    expect(reduce(open, heard({ text: "muet" }), { muet: false }).effects).toEqual([{ type: "setMode", mode: "mute" }]);
  });
});

describe("rituals in the reducer", () => {
  it("a habit question is asked from rest like a suggestion; Escape and « stop » close it unanswered", () => {
    const { state, effects } = run([{ type: "habit", question: "meteo" }]);
    expect(state.phase).toBe("confirmation");
    expect(state.confirms[0]).toMatchObject({ id: "habit:meteo", kind: "habitude", detail: "meteo" });
    expect(effects[0]).toMatchObject({ type: "say", fr: "Tu veux la météo le matin ?" });
    const yes = reduce({ ...state, asked: true }, { type: "click", id: "habit:meteo", ok: true });
    expect(yes.effects).toEqual([{ type: "answer", id: "habit:meteo", ok: true }]);
    expect(yes.state.phase).toBe("reflexion");
    const no = reduce({ ...state, asked: true }, heard({ text: "non", confirm: "no" }));
    expect(no.effects).toEqual([{ type: "answer", id: "habit:meteo", ok: false }]);
    expect(reduce(state, { type: "escape" })).toEqual({ state: { ...INITIAL, speakSeq: state.speakSeq }, effects: [] });
    expect(reduce(state, heard({ wake: true, stop: true })).effects).toEqual([]);
    expect(reduce(state, heard({ wake: true, stop: true })).state.phase).toBe("veille");
    expect(run([{ type: "habit", question: "actus" }], working()).state.phase).toBe("travail"); // never during a task
  });

  it("the projects page lists choices; a pick opens one, an unknown key changes nothing", () => {
    const r = reduce(INITIAL, { type: "projectMenu" });
    expect(r.state).toMatchObject({ phase: "menu", menu: { page: "projets" } });
    expect(r.effects[0]).toMatchObject({ type: "say", fr: "Tu veux commencer quel projet ?" });
    const pick = reduce(r.state, { type: "menuPick", key: "projet:1" });
    expect(pick.effects).toEqual([{ type: "menuAction", action: "projet", index: 1 }]);
    expect(pick.state.phase).toBe("veille");
    expect(reduce(r.state, { type: "menuPick", key: "projet:7" as never }).effects).toEqual([]);
    expect(run([{ type: "projectMenu" }], working()).state.phase).toBe("travail");
  });

  it("a project is chosen by voice by its rank or its name", () => {
    const s = { ...reduce(INITIAL, { type: "projectMenu" }).state, asked: true };
    const ctx = { projects: ["great-sage", "blog"] };
    expect(reduce(s, heard({ text: "le deuxième" }), ctx).effects).toEqual([{ type: "menuAction", action: "projet", index: 1 }]);
    expect(reduce(s, heard({ text: "great sage" }), ctx).effects).toEqual([{ type: "menuAction", action: "projet", index: 0 }]);
    expect(reduce(s, heard({ text: "le troisième" }), ctx).effects).toEqual([]);
    expect(menuKey("projets", "blog", new Set(), ["great-sage", "blog"])).toBe("projet:1");
  });

  it("an emergent routine phrase still wins over a broad « X est fait »", () => {
    const r = reduce(INITIAL, heard({ wake: true, command: "le build est fait" }), { phrases: { "le build est fait": "lance les tests" } });
    expect(r.effects).toEqual([{ type: "startTask", command: "lance les tests" }]);
  });

  it("on the projects page a rank counts only as the whole phrase or « le premier … »", () => {
    const names = ["great-sage", "blog"];
    expect(menuKey("projets", "ouvre un projet", new Set(), names)).toBeNull();
    expect(menuKey("projets", "un", new Set(), names)).toBe("projet:0");
    expect(menuKey("projets", "the first one", new Set(), names)).toBe("projet:0");
    expect(menuKey("projets", "la deuxième", new Set(), names)).toBe("projet:1");
    expect(menuKey("projets", "le deuxième projet", new Set(), names)).toBe("projet:1");
  });

  it("a ritual phrase is handled by the app, not sent to Claude", () => {
    const { state, effects } = run([heard({ wake: true, command: "ajoute une tâche : écrire les tests" })]);
    expect(state.phase).toBe("reflexion");
    expect(effects).toEqual([{ type: "ritual", command: { kind: "ajouteTache", texte: "écrire les tests" } }]);
  });
});
