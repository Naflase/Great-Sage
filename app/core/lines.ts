import { t, plural, formatCount, formatDate, getLanguage } from "./i18n.js";
import { EVOLUTION_QUESTION } from "./evolutionSteps.js";
import type { TaskOutcome } from "../brain/events.js";
import type { Mode } from "../brain/policy.js";
import type { PendingConfirm } from "./types.js";
import { askLine } from "./ritualLines.js";
import type { HabitQuestion } from "./rituals.js";

export interface Line {
  jp: string;
  fr: string;
}

const LABELS: Record<string, string> = { get "告"() { return t("lines.labelNotice"); }, get "解"() { return t("lines.labelAnswer"); }, get "問"() { return t("lines.labelQuestion"); } };

/** The French subtitle opens like the Sage speaks: 告。 → « Notice : », 解。 → « Réponse : », 問。 → « Question : ». */
export function labelled(line: Line): Line {
  const label = LABELS[line.jp.charAt(0)];
  if (!label || line.jp.charAt(1) !== "。" || line.fr.startsWith(t("lines.labelPrefix", { label }))) return line;
  return { ...line, fr: t("lines.labelled", { label: label, text: line.fr }) };
}

export const ackLine = (mode: Mode): Line =>
  mode === "analyse"
    ? { jp: "了。解析を開始します。", fr: t("lines.ackAnalysis") }
    : { jp: "了。実行を開始します。", fr: t("lines.ackExecution") };

export const confirmLine = (c: PendingConfirm): Line =>
  c.kind === "continue"
    ? { jp: "問。処理に時間がかかっています。続けますか？", fr: t("lines.confirmContinue") }
    : c.kind === "suggestion"
      ? { jp: "問。提案があります。", fr: t("lines.confirmSuggestion", { detail: c.detail }) }
      : c.kind === "evolution"
      ? EVOLUTION_QUESTION
      : c.kind === "habitude"
      ? askLine(c.detail as HabitQuestion)
      : c.kind === "confiance"
      ? { jp: "問。いつもの作業です。今回はすべて承認しますか？", fr: t("lines.confirmUsualTask") }
      : { jp: "問。この操作を実行してもよろしいですか？", fr: t("lines.confirmAction", { reason: c.reason, detail: c.detail }) };

export const REPEAT: Line = { jp: "問。もう一度お願いします。", get fr() { return t("lines.repeat"); } };
export const NEW_CONVERSATION: Line = { jp: "了。新しい会話を始めます。", get fr() { return t("lines.newConversation"); } };
export function timeLine(d: Date): Line {
  const [h, m] = [d.getHours(), d.getMinutes()];
  return { jp: m ? `告。現在、${h}時${m}分です。` : `告。現在、${h}時ちょうどです。`, fr: t("lines.time", { time: getLanguage() === "fr" ? formatDate(d, { hour: "numeric", minute: "2-digit", hourCycle: "h23" }).replace(/^0/, "").replace(":", "h") : formatDate(d, { hour: "numeric", minute: "2-digit" }) }) };
}

export const RELOAD: Line = { jp: "了。再起動します。", get fr() { return t("lines.reload"); } };
export const UPDATE_FAILED: Line = { jp: "告。更新に失敗しました。", get fr() { return t("lines.updateFailed"); } };
export const UPDATE_CHECK_FAILED: Line = { jp: "告。更新を確認できませんでした。", get fr() { return t("lines.updateCheckFailed"); } };
export const upToDate = (version: string): Line => ({ jp: "告。すでに最新の状態です。", fr: t("lines.upToDate", { version }) });
export const updateAvailable = (version: string): Line => ({ jp: "告。新しいバージョンがあります。", fr: t("lines.updateAvailable", { version }) });

/** `actions` = tool calls actually performed (not denied), announced after a stop (spec §5); `attempts` > 1 after retries. */
export function outcomeLine(o: TaskOutcome, actions: number, attempts = 1): Line {
  const after = attempts > 1 ? t("lines.afterAttempts", { attempts: formatCount(attempts) }) : "";
  if (o.type === "done") {
    if (o.summary.status === "failure") return { jp: o.summary.jp, fr: t("lines.withAttempts", { text: o.summary.fr, attempts: after }) };
    return { jp: o.summary.jp, fr: attempts > 1 ? t("lines.retrySuccess", { attempts: formatCount(attempts), summary: o.summary.fr }) : o.summary.fr };
  }
  if (o.type === "failed") return { jp: "告。失敗しました。", fr: t("lines.withAttempts", { text: o.reason, attempts: after }) };
  return { jp: "了。停止しました。", fr: actions ? plural(actions, { one: t("lines.stoppedActionOne", { n: formatCount(actions) }), other: t("lines.stoppedActionOther", { n: formatCount(actions) }) }) : t("lines.stoppedNone") };
}
