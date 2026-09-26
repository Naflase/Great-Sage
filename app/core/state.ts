import type { BrainEvent } from "../brain/events.js";
import { type Line, REPEAT, ackLine, confirmLine, outcomeLine } from "./lines.js";
import type { Effect, Input, SageState, View } from "./types.js";

export const MAX_TOOLS = 12;
export const API_KEY_WARNING = "Attention : Claude Code utilise une clé API (facturée), pas ton abonnement.";

export const INITIAL: SageState = {
  phase: "veille", command: "", mode: null, tools: [], confirms: [], outcome: null, announceId: null, warning: null,
  speakSeq: 0,
};

type Result = { state: SageState; effects: Effect[] };

const ACTIVE = new Set(["reflexion", "travail", "confirmation"]);

function say(s: SageState, line: Line): [SageState, Effect & { type: "say" }] {
  const id = `s${s.speakSeq + 1}`;
  return [{ ...s, speakSeq: s.speakSeq + 1 }, { type: "say", id, jp: line.jp, fr: line.fr }];
}

/** Back to rest, keeping the speech counter and the credential warning. */
const rest = (s: SageState): SageState => ({ ...INITIAL, speakSeq: s.speakSeq, warning: s.warning });

const start = (s: SageState, command: string, before: Effect[] = []): Result => ({
  state: { ...rest(s), phase: "reflexion", command },
  effects: [...before, { type: "startTask", command }],
});

function answer(s: SageState, ok: boolean): Result {
  const [current, ...queued] = s.confirms;
  if (!current) return { state: s, effects: [] };
  const effects: Effect[] = [{ type: "answer", id: current.id, ok }];
  let state: SageState = { ...s, confirms: queued, phase: queued.length ? "confirmation" : "travail" };
  if (queued.length) {
    const [next, e] = say(state, confirmLine(queued[0]));
    state = next;
    effects.push(e);
  }
  return { state, effects };
}

function onBrain(s: SageState, e: BrainEvent): Result {
  const same: Result = { state: s, effects: [] };
  switch (e.type) {
    case "session":
      return { state: { ...s, warning: e.apiKeySource === "none" ? null : API_KEY_WARNING }, effects: [] };
    case "mode": {
      if (s.phase !== "reflexion") return same;
      const [state, eff] = say({ ...s, phase: "travail", mode: e.mode }, ackLine(e.mode));
      return { state, effects: [eff] };
    }
    case "tool":
    case "denied": {
      if (!ACTIVE.has(s.phase)) return same;
      const tools = [...s.tools, { detail: e.detail, denied: e.type === "denied" }].slice(-MAX_TOOLS);
      return { state: { ...s, tools }, effects: [] };
    }
    case "confirm": {
      if (!ACTIVE.has(s.phase)) return same;
      const c = { id: e.id, kind: e.kind, detail: e.detail, reason: e.reason };
      const confirms = [...s.confirms, c];
      if (s.phase === "confirmation") return { state: { ...s, confirms }, effects: [] };
      const [state, eff] = say({ ...s, confirms, phase: "confirmation" }, confirmLine(c));
      return { state, effects: [eff] };
    }
    case "confirmed": {
      const index = s.confirms.findIndex((c) => c.id === e.id);
      if (index < 0) return same; // already answered by the user
      const confirms = s.confirms.filter((c) => c.id !== e.id);
      let state: SageState = { ...s, confirms, phase: confirms.length ? "confirmation" : s.phase === "confirmation" ? "travail" : s.phase };
      const effects: Effect[] = [];
      if (index === 0 && confirms.length) {
        const [next, eff] = say(state, confirmLine(confirms[0]));
        state = next;
        effects.push(eff);
      }
      return { state, effects };
    }
    case "done":
    case "failed":
    case "stopped": {
      const actions = s.tools.filter((t) => !t.denied).length;
      const [state, eff] = say({ ...s, phase: "annonce", confirms: [], outcome: e }, outcomeLine(e, actions));
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
  }
}

export function reduce(s: SageState, input: Input): Result {
  const same: Result = { state: s, effects: [] };
  switch (input.type) {
    case "hotkey":
      if (s.phase === "veille" || s.phase === "annonce") {
        return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
      }
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      return same;
    case "escape":
      if (ACTIVE.has(s.phase)) return { state: s, effects: [{ type: "stopTask" }] };
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      if (s.phase === "annonce") return { state: rest(s), effects: [] };
      return same;
    case "listenTimeout": {
      if (s.phase !== "ecoute") return same;
      const [state, eff] = say(rest(s), REPEAT);
      return { state, effects: [eff] };
    }
    case "click":
      return s.phase === "confirmation" ? answer(s, input.ok) : same;
    case "speechEnded":
      return s.phase === "annonce" && input.id === s.announceId ? { state: rest(s), effects: [] } : same;
    case "brain":
      return onBrain(s, input.event);
    case "heard": {
      const h = input.heard;
      if (ACTIVE.has(s.phase)) {
        if (h.wake && h.stop) return { state: s, effects: [{ type: "stopTask" }] };
        if (s.phase === "confirmation" && h.confirm) return answer(s, h.confirm === "yes");
        return same; // one task at a time; a stray "oui" approves nothing
      }
      if (s.phase === "ecoute") {
        if (h.wake && h.stop) return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
        const command = (h.wake ? h.command : h.text).trim();
        return command ? start(s, command, [{ type: "listenTimer", on: false }]) : same;
      }
      if (!h.wake) return same;
      if (h.stop) return s.phase === "annonce" ? { state: rest(s), effects: [] } : same;
      const command = h.command.trim();
      if (command) return start(s, command);
      return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
    }
  }
}

export const toView = (s: SageState, subtitle: Line | null, voiceOnline: boolean): View => ({
  phase: s.phase, mode: s.mode, command: s.command, tools: s.tools, confirm: s.confirms[0] ?? null, outcome: s.outcome,
  subtitle, warning: s.warning, voiceOnline,
});
