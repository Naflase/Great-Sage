import type { BrainEvent, TaskOutcome } from "../brain/events.js";
import type { Mode } from "../brain/policy.js";

/** A phrase heard by the voice service (voice/README.md). */
export interface Heard {
  text: string;
  wake: boolean;
  command: string;
  stop: boolean;
  confirm: "yes" | "no" | null;
}

export type Phase = "veille" | "ecoute" | "reflexion" | "travail" | "confirmation" | "annonce";

export interface ToolLine {
  detail: string;
  denied: boolean;
}

export interface PendingConfirm {
  id: string;
  kind: "action" | "continue";
  detail: string;
  reason: string;
}

export interface SageState {
  phase: Phase;
  command: string;
  mode: Mode | null;
  tools: ToolLine[];
  /** confirms[0] is the one on screen; the others wait their turn. */
  confirms: PendingConfirm[];
  outcome: TaskOutcome | null;
  announceId: string | null;
  /** Speech id of the confirmation question on screen, and whether it has been fully spoken. */
  askedId: string | null;
  asked: boolean;
  warning: string | null;
  speakSeq: number;
}

export type Input =
  | { type: "heard"; heard: Heard }
  | { type: "hotkey" }
  | { type: "escape" }
  | { type: "click"; id: string; ok: boolean }
  | { type: "brain"; event: BrainEvent }
  | { type: "speechEnded"; id: string }
  | { type: "listenTimeout" };

export type Effect =
  | { type: "startTask"; command: string }
  | { type: "stopTask" }
  | { type: "answer"; id: string; ok: boolean }
  | { type: "say"; id: string; jp: string; fr: string }
  | { type: "listenTimer"; on: boolean }
  | { type: "open"; target: string };

/** Everything the screen needs. */
export interface View {
  phase: Phase;
  mode: Mode | null;
  command: string;
  tools: ToolLine[];
  confirm: PendingConfirm | null;
  outcome: TaskOutcome | null;
  subtitle: { jp: string; fr: string } | null;
  warning: string | null;
  voiceOnline: boolean;
  micOnline: boolean;
}
