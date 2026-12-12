import { KNOWLEDGE_PHRASES } from "./skillKnowledge.js";
import {
  ALREADY_KNOWN, CONSEIL_JP, FORGOT_LAST, LEARNED_JP, MEMORY_SAVE_FAILED, NOTHING_RECENT, NOTHING_TO_FORGET, SAVE_FAILED,
  IMPROVE_DONE, IMPROVE_FAILED, IMPROVE_READY, IMPROVE_STARTED, NARRATION_CANCELLED, SITE_NOT_ADDED, SUGGESTION_APPLIED,
  SUGGESTION_FAILED, knowledgeLine, projectLine,
} from "./growthLines.js";
import { NEW_CONVERSATION, RELOAD, REPEAT, UPDATE_CHECK_FAILED, UPDATE_FAILED, ackLine, confirmLine, outcomeLine, upToDate, updateAvailable } from "./lines.js";
import { retryLine } from "./retry.js";
import { SAGE_EVOLUTION_PHRASES } from "./evolutionSteps.js";
import { CONFIRMATION_QUESTION, MENU_QUESTION } from "./menu.js";
import { COACH_PHRASES } from "./coach/lines.js";

/**
 * Japanese phrases that never change: the voice service prepares them at start-up so they play at once.
 * Claude's summaries and phrases with a name or a number are synthesized when needed. The coach's phrases are
 * always in the list (once on disk they cost nothing), so a coach turned on from the menu speaks at once too.
 */
export const PREPARED_PHRASES: string[] = [...new Set([
  ...KNOWLEDGE_PHRASES,
  ackLine("analyse").jp, ackLine("execution").jp,
  confirmLine({ id: "", kind: "action", detail: "", reason: "" }).jp,
  confirmLine({ id: "", kind: "continue", detail: "", reason: "" }).jp,
  outcomeLine({ type: "failed", reason: "" }, 0).jp, outcomeLine({ type: "stopped" }, 0).jp,
  REPEAT.jp, retryLine(2).jp, ...SAGE_EVOLUTION_PHRASES, MENU_QUESTION.jp, CONFIRMATION_QUESTION.jp,
  "解。すでに進化しています。", "了。確認方法を変更しました。", "解。改善する項目はありません。", NEW_CONVERSATION.jp, RELOAD.jp, UPDATE_FAILED.jp, UPDATE_CHECK_FAILED.jp, upToDate("").jp, updateAvailable("").jp,
  ALREADY_KNOWN.jp, NOTHING_TO_FORGET.jp, SITE_NOT_ADDED.jp, SAVE_FAILED.jp, knowledgeLine([]).jp,
  SUGGESTION_APPLIED.jp, SUGGESTION_FAILED("").jp, IMPROVE_STARTED.jp, IMPROVE_READY.jp, IMPROVE_FAILED("").jp, IMPROVE_DONE.jp,
  "問。提案があります。", NARRATION_CANCELLED.jp, LEARNED_JP, CONSEIL_JP, FORGOT_LAST.jp, NOTHING_RECENT.jp, MEMORY_SAVE_FAILED.jp, projectLine(undefined).jp, projectLine("x").jp,
  ...COACH_PHRASES,
])];
