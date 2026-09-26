import {
  ALREADY_KNOWN, EVOLUTION_LINE, NOTHING_TO_FORGET, SAVE_FAILED, SITE_NOT_ADDED, knowledgeLine,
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
])];
