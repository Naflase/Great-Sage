import {
  ALREADY_KNOWN, EVOLUTION_LINE, FORGOT_LAST, LEARNED_JP, MEMORY_SAVE_FAILED, NOTHING_RECENT, NOTHING_TO_FORGET, SAVE_FAILED,
  NARRATION_CANCELLED, SITE_NOT_ADDED, knowledgeLine, projectLine,
} from "./growthLines.js";
import { NEW_CONVERSATION, RELOAD, REPEAT, UPDATE_FAILED, ackLine, confirmLine, outcomeLine } from "./lines.js";

/**
 * Japanese phrases that never change: the voice service prepares them at start-up so they play at once.
 * Claude's summaries and phrases with a name or a number are synthesized when needed.
 */
export const PREPARED_PHRASES: string[] = [...new Set([
  ackLine("analyse").jp, ackLine("execution").jp,
  confirmLine({ id: "", kind: "action", detail: "", reason: "" }).jp,
  confirmLine({ id: "", kind: "continue", detail: "", reason: "" }).jp,
  outcomeLine({ type: "failed", reason: "" }, 0).jp, outcomeLine({ type: "stopped" }, 0).jp,
  REPEAT.jp, NEW_CONVERSATION.jp, RELOAD.jp, UPDATE_FAILED.jp,
  ALREADY_KNOWN.jp, NOTHING_TO_FORGET.jp, SITE_NOT_ADDED.jp, EVOLUTION_LINE.jp, SAVE_FAILED.jp, knowledgeLine([]).jp,
  NARRATION_CANCELLED.jp, LEARNED_JP, FORGOT_LAST.jp, NOTHING_RECENT.jp, MEMORY_SAVE_FAILED.jp, projectLine(undefined).jp, projectLine("x").jp,
])];
