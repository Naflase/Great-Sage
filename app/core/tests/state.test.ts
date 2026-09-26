import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../../brain/events.js";
import { API_KEY_WARNING, INITIAL, MAX_TOOLS, reduce, toView } from "../state.js";
import type { Effect, Heard, Input, SageState } from "../types.js";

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

  it("listening timeout goes back to veille asking to repeat", () => {
    const { state, effects } = run([{ type: "hotkey" }, { type: "listenTimeout" }]);
    expect(state.phase).toBe("veille");
    expect(effects.at(-1)).toEqual({ type: "say", id: "s1", jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" });
  });

  it("hotkey toggles listening", () => {
    expect(run([{ type: "hotkey" }]).state.phase).toBe("ecoute");
    expect(run([{ type: "hotkey" }, { type: "hotkey" }]).state.phase).toBe("veille");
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
    const b = run([heard({ text: "Oui", confirm: "yes" })], a.state);
    expect(b.effects).toEqual([{ type: "answer", id: "c1", ok: true }]);
    expect(b.state.phase).toBe("travail");
  });

  it("answers from the panel buttons", () => {
    const a = run([confirmEvent("c1"), { type: "click", ok: false }], working());
    expect(a.effects.at(-1)).toEqual({ type: "answer", id: "c1", ok: false });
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
    const b = run([heard({ confirm: "no" })], a.state);
    expect(b.effects[0]).toEqual({ type: "answer", id: "c1", ok: false });
    expect(b.effects[1]).toMatchObject({ type: "say", jp: "問。処理に時間がかかっています。続けますか？" });
    expect(b.state.phase).toBe("confirmation");
    const c = run([heard({ confirm: "yes" })], b.state);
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
    const v = toView(s, { jp: "問。", fr: "?" }, false);
    expect(v.confirm?.id).toBe("c1");
    expect(v.voiceOnline).toBe(false);
    expect(v.subtitle).toEqual({ jp: "問。", fr: "?" });
  });
});
