import { t } from "./i18n.js";
import type { Effect, Heard, SageState } from "./types.js";

/** One line of the Debug ▸ Log voix window. Shown only while that window is open, never written to disk. */
export interface HeardLogEntry {
  at: number;
  /** Whisper's raw transcription. */
  text: string;
  /** What the voice service made of it. */
  understood: string;
  /** What the Sage did with it. */
  outcome: string;
}

export function understood(h: Heard): string {
  const parts: string[] = [];
  if (h.wake) parts.push(t("voiceLog.wake"));
  if (h.command.trim()) parts.push(t("voiceLog.command", { command: h.command.trim() }));
  if (h.confirm) parts.push(h.confirm === "yes" ? t("voiceLog.yes") : t("voiceLog.no"));
  if (h.stop) parts.push(t("voiceLog.stop"));
  return parts.length ? parts.join(" · ") : "—";
}

const BUSY = new Set(["reflexion", "travail", "confirmation"]);

export function heardOutcome(h: Heard, before: SageState, after: SageState, effects: Effect[]): string {
  const has = <T extends Effect["type"]>(type: T) => effects.find((e): e is Extract<Effect, { type: T }> => e.type === type);
  if (has("startTask")) return t("voiceLog.taskStarted");
  if (has("open")) return t("voiceLog.quickCommand");
  if (has("growth") || has("ritual")) return t("voiceLog.appCommand");
  if (has("stopTask")) return t("voiceLog.stopRequested");
  if (has("setMode")) return t("voiceLog.modeChanged");
  const answer = has("answer");
  if (answer) return answer.ok ? t("voiceLog.confirmed") : t("voiceLog.refused");
  if (after.phase === "ecoute" && before.phase !== "ecoute") return t("voiceLog.listening");
  if (before.phase === "ecoute" && after.phase === "veille") return t("voiceLog.cancelled");
  if (before.phase === "annonce" && after.phase === "veille") return t("voiceLog.closed");
  if (before.phase === "confirmation" && h.confirm && !before.asked) return t("voiceLog.questionUnfinished");
  if (BUSY.has(before.phase)) return t("voiceLog.busy");
  if (before.phase === "ecoute") return t("voiceLog.nothingUnderstood");
  if (!h.wake) return t("voiceLog.noWake", { name: t("app.name") });
  return t("voiceLog.ignored");
}
