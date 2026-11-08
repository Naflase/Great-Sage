import type { Notion } from "../core/untrusted.js";
import type { Mode } from "./policy.js";

/** What Claude noted as worth remembering at the end of a task (spec mémoire §2). */
export interface Learned {
  faits: string[];
  projet: string | null;
  lecon: string | null;
}

export interface Summary {
  status: "success" | "failure";
  /** Spoken aloud (Japanese, starts with 告。 or 解。). */
  jp: string;
  /** Subtitles (French, more precise). */
  fr: string;
  /** 2–4 short French labels for the announcement ("42 fichiers"). */
  chips: string[];
  /** Filtered by the app before anything is kept (app/core/learning.ts). */
  apprentissages?: Learned;
  /** Notion tags of a learning-mode task, already cleaned by core/untrusted.ts; untrusted, never shown. */
  notions?: Notion[];
  /** Next most useful step, one sentence a user could say; cleaned by core/untrusted.ts. Only with the "suite" aptitude. */
  suite?: string;
  /** Problems found by the Sage's read-only review of its own diff (at most 3); cleaned. Only with the "relecture" aptitude. */
  relecture?: string[];
}

export type BrainEvent =
  | { type: "session"; apiKeySource: string; /** to continue this conversation later */ sessionId?: string }
  | { type: "mode"; mode: Mode }
  | { type: "tool"; tool: string; detail: string; /** absolute path, for Read */ file?: string;
    /** what the scene shows: project-relative path, web host or search query */ target?: string;
    /** TodoWrite: the step in progress, cleaned (core/afterTask.ts stepLine) */ step?: { k: number; n: number; titre: string } }
  | { type: "denied"; tool: string; detail: string; reason: string }
  // auto: « tout accepter » would answer it (an ordinary action, not a dangerous one)
  | { type: "confirm"; id: string; kind: "action" | "continue"; tool: string; detail: string; reason: string; auto?: boolean }
  | { type: "confirmed"; id: string; ok: boolean }
  | { type: "done"; mode: Mode; summary: Summary; estimatedCostUsd: number }
  | { type: "failed"; reason: string; /** another attempt could succeed (spec réessai §2) */ retryable?: boolean }
  | { type: "stopped" };

export type TaskOutcome = Extract<BrainEvent, { type: "done" | "failed" | "stopped" }>;
