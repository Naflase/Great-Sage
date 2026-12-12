import type { Heard, Phase } from "./types.js";
import { modeOf } from "./modeWords.js";
import { norm } from "./quick.js";

// voice/keywords.py: same normalized vocabulary, restricted to complete answers.
const STOP = /^(?:cancel|stop|arrete(?: toi)?|halte)$/;
const NO = /^(?:no|nope|cancel|non|annule|annuler|refuse|pas|ne|n|jamais|attends|attend|stop|arrete)$/;
const YES = /^(?:yes|yeah|oui|vas y|ok|okay|d accord|confirme|fais le|go|valide)$/;
const ALL = /^(?:all|yes to all|allow all|tout|(?:oui|ok|d accord) (?:pour|a) tout|tout accepter|accepte tout|accepter tout)$/;

/** Control characters and the marks that reorder or split a line: never part of a request. */
export const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

/** Untrusted IPC text becomes a voice-shaped request; the renderer supplies no flags. */
export function typedHeard(payload: unknown, phase: Phase = "veille"): Heard | null {
  if (typeof payload !== "string") return null;
  const text = payload.replace(UNSAFE_CHARS, "").trim().slice(0, 500).trim();
  if (!text) return null;
  const normalized = norm(text);
  const confirm = NO.test(normalized) ? "no" : ALL.test(normalized) ? "all" : YES.test(normalized) ? "yes" : null;
  return { text, wake: phase !== "menu", command: text, stop: STOP.test(normalized), confirm, mode: modeOf(text) };
}
